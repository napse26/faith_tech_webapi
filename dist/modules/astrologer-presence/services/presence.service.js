"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.presenceService = exports.PresenceService = void 0;
const database_1 = require("../../../config/database");
const app_error_1 = require("../../../common/errors/app-error");
const cache_1 = require("../../../common/utils/cache");
const db_clock_1 = require("../../../common/utils/db-clock");
const presence_constants_1 = require("../constants/presence.constants");
const presence_repository_1 = require("../repositories/presence.repository");
const presence_calculator_service_1 = require("./presence-calculator.service");
const redis_presence_service_1 = require("./redis-presence.service");
const heartbeat_service_1 = require("./heartbeat.service");
const presence_events_1 = require("../sockets/presence.events");
const pricing_service_1 = require("../../astrologer-pricing/services/pricing.service");
class PresenceService {
    /**
     * Resolves and validates an active, approved astrologer from JWT userId.
     */
    async resolveAuthenticatedAstrologer(userId) {
        const astro = await presence_repository_1.presenceRepository.findAstrologerByUserId(userId);
        if (!astro) {
            throw new app_error_1.ForbiddenError('Authenticated user does not have an astrologer profile', 'NOT_AN_ASTROLOGER');
        }
        const userStatus = astro.users_astrologers_user_idTousers?.status;
        const userActive = astro.users_astrologers_user_idTousers?.is_active;
        if (userStatus === 'BLOCKED' || userStatus === 'SUSPENDED' || userActive === false) {
            throw new app_error_1.ForbiddenError('Astrologer user account is not active', 'ACCOUNT_INACTIVE');
        }
        if (astro.onboarding_status !== 'APPROVED' && astro.onboarding_status !== 'SELECTED') {
            throw new app_error_1.ForbiddenError('Only approved astrologers can manage live presence', 'ASTROLOGER_NOT_APPROVED');
        }
        return astro;
    }
    /**
     * Core state recalculation & persistence pipeline.
     * Ensures PostgreSQL, Redis, legacy astrologer flags, audit logs, and Socket.IO broadcasts stay 100% consistent.
     */
    async recalculateAndSync(params) {
        const now = params.now || (await (0, db_clock_1.getDbNow)());
        // Fetch only missing inputs in parallel (0 RTTs when caller preloads/overrides them)
        const [existing, activeDeviceCount, dbConsult] = await Promise.all([
            params.existingPresence
                ? Promise.resolve(params.existingPresence)
                : presence_repository_1.presenceRepository.getOrCreatePresence(params.astrologerId, params.tx),
            params.overrideActiveDeviceCount !== undefined
                ? Promise.resolve(params.overrideActiveDeviceCount)
                : heartbeat_service_1.heartbeatService.getActiveDeviceCount(params.astrologerId),
            params.overrideConsultationId !== undefined
                ? Promise.resolve(undefined)
                : presence_repository_1.presenceRepository.findActiveConsultation(params.astrologerId, params.tx)
        ]);
        const previousStatus = existing.status;
        // Check authoritative active consultation if not explicitly passed
        let activeConsultationId = params.overrideConsultationId !== undefined
            ? params.overrideConsultationId
            : existing.current_consultation_id;
        let activeConsultationType = params.overrideConsultationType !== undefined
            ? params.overrideConsultationType
            : existing.current_consultation_type;
        if (params.overrideConsultationId === undefined) {
            activeConsultationId = dbConsult?.consultationId ?? null;
            activeConsultationType = dbConsult?.consultationType ?? null;
        }
        const isAvailablePref = params.overrideIsAvailable !== undefined ? params.overrideIsAvailable : existing.is_available;
        // Check if an existing break has expired
        let isOnBreak = params.overrideIsOnBreak !== undefined ? params.overrideIsOnBreak : existing.is_on_break;
        let breakReason = params.overrideBreakReason !== undefined ? params.overrideBreakReason : existing.break_reason;
        let breakStartedAt = params.overrideBreakStartedAt !== undefined
            ? params.overrideBreakStartedAt
            : existing.break_started_at;
        let breakExpiresAt = params.overrideBreakExpiresAt !== undefined
            ? params.overrideBreakExpiresAt
            : existing.break_expires_at;
        if (isOnBreak && breakExpiresAt && breakExpiresAt.getTime() <= now.getTime()) {
            isOnBreak = false;
            breakReason = null;
            breakStartedAt = null;
            breakExpiresAt = null;
        }
        const calculated = presence_calculator_service_1.presenceCalculatorService.calculate({
            hasActiveDevice: activeDeviceCount > 0,
            isAvailable: isAvailablePref,
            isOnBreak,
            breakExpiresAt,
            activeConsultationId,
            activeConsultationType,
            now
        });
        const lastHeartbeatAt = params.touchHeartbeat ? now : existing.last_heartbeat_at;
        const lastOnlineAt = calculated.isOnline && previousStatus === 'OFFLINE'
            ? now
            : calculated.isOnline && !existing.last_online_at
                ? now
                : existing.last_online_at;
        const lastOfflineAt = !calculated.isOnline && previousStatus !== 'OFFLINE' ? now : existing.last_offline_at;
        const { updated, statusChanged } = await presence_repository_1.presenceRepository.persistPresenceTransition({
            astrologerId: params.astrologerId,
            previousStatus,
            newStatus: calculated.status,
            connectionStatus: calculated.connectionStatus,
            isAvailable: isAvailablePref,
            isOnBreak,
            breakReason,
            breakStartedAt,
            breakExpiresAt,
            lastHeartbeatAt,
            lastOnlineAt,
            lastOfflineAt,
            currentConsultationId: activeConsultationId,
            currentConsultationType: activeConsultationType,
            changedBy: params.changedBy,
            reason: params.reason ?? null,
            metadata: params.metadata ?? null,
            forceLog: params.forceLog,
            now,
            skipAstrologersUpdate: params.skipAstrologersUpdate,
            tx: params.tx
        });
        const lastSeenAt = updated.status === 'OFFLINE'
            ? (updated.last_offline_at || updated.last_heartbeat_at || updated.updated_at).toISOString()
            : null;
        // Broadcast live presence immediately after DB state persists so customers see updates with zero extra delay
        if (statusChanged || params.forceLog) {
            presence_events_1.presenceEventsEmitter.emitPresenceUpdated({
                astrologerId: Number(params.astrologerId),
                status: updated.status,
                previousStatus,
                isAvailable: calculated.isAvailable,
                canAcceptChat: calculated.canAcceptChat,
                canAcceptCall: calculated.canAcceptCall,
                lastSeenAt,
                timestamp: now.toISOString()
            }, true);
            // Immediately evict any cached public astrologer list/profile snapshots
            cache_1.appCache.invalidatePrefix('astrologers:public:').catch(() => { });
        }
        // Update Redis live cache (best-effort; never throws)
        const redisRecord = {
            astrologerId: params.astrologerId.toString(),
            status: updated.status,
            connectionStatus: updated.connection_status,
            isAvailable: updated.is_available,
            isOnBreak: updated.is_on_break,
            breakReason: updated.break_reason,
            breakExpiresAt: updated.break_expires_at ? updated.break_expires_at.toISOString() : null,
            currentConsultationId: updated.current_consultation_id,
            currentConsultationType: updated.current_consultation_type,
            lastHeartbeatAt: updated.last_heartbeat_at ? updated.last_heartbeat_at.toISOString() : null,
            lastOnlineAt: updated.last_online_at ? updated.last_online_at.toISOString() : null,
            lastOfflineAt: updated.last_offline_at ? updated.last_offline_at.toISOString() : null,
            activeDeviceCount,
            updatedAt: now.toISOString()
        };
        await redis_presence_service_1.redisPresenceService.setPresence(redisRecord);
        const ownPresence = {
            astrologerId: Number(params.astrologerId),
            status: updated.status,
            connectionStatus: updated.connection_status,
            isAvailable: updated.is_available,
            isOnBreak: updated.is_on_break,
            breakReason: updated.break_reason,
            breakStartedAt: updated.break_started_at ? updated.break_started_at.toISOString() : null,
            breakExpiresAt: updated.break_expires_at ? updated.break_expires_at.toISOString() : null,
            canAcceptChat: calculated.canAcceptChat,
            canAcceptCall: calculated.canAcceptCall,
            lastHeartbeatAt: updated.last_heartbeat_at ? updated.last_heartbeat_at.toISOString() : null,
            lastOnlineAt: updated.last_online_at ? updated.last_online_at.toISOString() : null,
            lastOfflineAt: updated.last_offline_at ? updated.last_offline_at.toISOString() : null,
            currentConsultation: updated.current_consultation_id
                ? {
                    consultationId: updated.current_consultation_id,
                    consultationType: updated.current_consultation_type || 'OTHER'
                }
                : null,
            connectedDeviceCount: activeDeviceCount
        };
        return { presence: ownPresence, previousStatus, statusChanged };
    }
    // =========================================================================
    // A. ASTROLOGER SELF-PRESENCE OPERATIONS
    // =========================================================================
    /**
     * 1. POST /api/v1/astrologer/presence/online
     */
    async goOnline(userId, params) {
        const astro = params.preloadedAstro ?? (await this.resolveAuthenticatedAstrologer(userId));
        if (params.preloadedAstro) {
            const userStatus = astro.users_astrologers_user_idTousers?.status;
            const userActive = astro.users_astrologers_user_idTousers?.is_active;
            if (userStatus === 'BLOCKED' || userStatus === 'SUSPENDED' || userActive === false) {
                throw new app_error_1.ForbiddenError('Astrologer user account is not active', 'ACCOUNT_INACTIVE');
            }
            if (astro.onboarding_status !== 'APPROVED' && astro.onboarding_status !== 'SELECTED') {
                throw new app_error_1.ForbiddenError('Only approved astrologers can manage live presence', 'ASTROLOGER_NOT_APPROVED');
            }
        }
        const activeConsult = params.precheckedActiveConsult !== undefined
            ? params.precheckedActiveConsult
            : await presence_repository_1.presenceRepository.findActiveConsultation(astro.astrologer_id);
        if (activeConsult) {
            throw new app_error_1.ConflictError('Cannot manually switch to ONLINE while an active consultation is in progress', 'ACTIVE_CONSULTATION_IN_PROGRESS');
        }
        const now = await (0, db_clock_1.getDbNow)();
        const deviceId = params.deviceId || `session:${params.fallbackSessionId || userId.toString()}`;
        // Register device session and persist/broadcast ONLINE presence in parallel (disjoint tables)
        const [, { presence }] = await Promise.all([
            heartbeat_service_1.heartbeatService.registerSession({
                astrologerId: astro.astrologer_id,
                deviceId,
                socketSessionId: params.socketSessionId,
                now
            }),
            this.recalculateAndSync({
                astrologerId: astro.astrologer_id,
                changedBy: `ASTROLOGER:${userId.toString()}`,
                reason: 'Astrologer went online',
                metadata: { deviceId },
                overrideIsAvailable: true,
                overrideIsOnBreak: false,
                overrideBreakReason: null,
                overrideBreakStartedAt: null,
                overrideBreakExpiresAt: null,
                overrideConsultationId: null,
                overrideConsultationType: null,
                overrideActiveDeviceCount: 1,
                touchHeartbeat: true,
                now,
                existingPresence: astro.astrologer_presence ?? undefined,
                skipAstrologersUpdate: params.skipAstrologersUpdate
            })
        ]);
        presence_events_1.presenceEventsEmitter.emitAvailabilityUpdated({
            astrologerId: Number(astro.astrologer_id),
            isAvailable: true,
            status: presence.status,
            canAcceptChat: presence.canAcceptChat,
            canAcceptCall: presence.canAcceptCall,
            changedBy: `ASTROLOGER:${userId.toString()}`
        });
        return presence;
    }
    /**
     * 2. POST /api/v1/astrologer/presence/offline
     */
    async goOffline(userId, params) {
        const astro = params.preloadedAstro ?? (await this.resolveAuthenticatedAstrologer(userId));
        const deviceId = params.deviceId || `session:${params.fallbackSessionId || userId.toString()}`;
        const now = await (0, db_clock_1.getDbNow)();
        if (params.allDevices) {
            const [, { presence }] = await Promise.all([
                heartbeat_service_1.heartbeatService.disconnectAllDevices(astro.astrologer_id, now),
                this.recalculateAndSync({
                    astrologerId: astro.astrologer_id,
                    changedBy: `ASTROLOGER:${userId.toString()}`,
                    reason: 'Astrologer went offline',
                    metadata: { deviceId, allDevices: true, remainingCount: 0 },
                    overrideActiveDeviceCount: 0,
                    overrideIsAvailable: false,
                    overrideConsultationId: astro.astrologer_presence?.current_consultation_id ?? null,
                    overrideConsultationType: astro.astrologer_presence?.current_consultation_type ?? null,
                    now,
                    existingPresence: astro.astrologer_presence ?? undefined,
                    skipAstrologersUpdate: params.skipAstrologersUpdate
                })
            ]);
            return presence;
        }
        const remainingCount = await heartbeat_service_1.heartbeatService.disconnectDevice({
            astrologerId: astro.astrologer_id,
            deviceId
        });
        const { presence } = await this.recalculateAndSync({
            astrologerId: astro.astrologer_id,
            changedBy: `ASTROLOGER:${userId.toString()}`,
            reason: remainingCount > 0
                ? 'Device disconnected; another device remains active'
                : 'Astrologer went offline',
            metadata: { deviceId, allDevices: false, remainingCount },
            overrideActiveDeviceCount: remainingCount,
            overrideIsAvailable: remainingCount === 0 ? false : undefined,
            now,
            existingPresence: astro.astrologer_presence ?? undefined,
            skipAstrologersUpdate: params.skipAstrologersUpdate
        });
        return presence;
    }
    /**
     * 3. POST /api/v1/astrologer/presence/heartbeat
     */
    async heartbeat(userId, deviceId, socketSessionId) {
        const astro = await this.resolveAuthenticatedAstrologer(userId);
        const result = await heartbeat_service_1.heartbeatService.recordHeartbeat({
            astrologerId: astro.astrologer_id,
            deviceId,
            socketSessionId
        });
        // If presence was somehow stale/OFFLINE in DB while device is connected, self-heal
        if (astro.astrologer_presence?.status === 'OFFLINE') {
            await this.recalculateAndSync({
                astrologerId: astro.astrologer_id,
                changedBy: `ASTROLOGER:${userId.toString()}`,
                reason: 'Presence restored via active device heartbeat',
                touchHeartbeat: true
            });
        }
        return {
            astrologerId: Number(astro.astrologer_id),
            ...result
        };
    }
    /**
     * 4. PUT /api/v1/astrologer/presence/availability
     */
    async updateAvailability(userId, params) {
        const astro = await this.resolveAuthenticatedAstrologer(userId);
        let activeCount = await heartbeat_service_1.heartbeatService.getActiveDeviceCount(astro.astrologer_id);
        if (activeCount === 0 && params.deviceId) {
            await heartbeat_service_1.heartbeatService.registerSession({
                astrologerId: astro.astrologer_id,
                deviceId: params.deviceId
            });
            activeCount = 1;
        }
        else if (activeCount === 0 && params.isAvailable && params.fallbackSessionId) {
            await heartbeat_service_1.heartbeatService.registerSession({
                astrologerId: astro.astrologer_id,
                deviceId: `session:${params.fallbackSessionId}`
            });
            activeCount = 1;
        }
        const { presence } = await this.recalculateAndSync({
            astrologerId: astro.astrologer_id,
            changedBy: `ASTROLOGER:${userId.toString()}`,
            reason: params.isAvailable
                ? 'Astrologer enabled consultation availability'
                : 'Astrologer disabled consultation availability',
            overrideIsAvailable: params.isAvailable,
            overrideActiveDeviceCount: activeCount,
            touchHeartbeat: activeCount > 0
        });
        presence_events_1.presenceEventsEmitter.emitAvailabilityUpdated({
            astrologerId: Number(astro.astrologer_id),
            isAvailable: presence.isAvailable,
            status: presence.status,
            canAcceptChat: presence.canAcceptChat,
            canAcceptCall: presence.canAcceptCall,
            changedBy: `ASTROLOGER:${userId.toString()}`
        });
        return presence;
    }
    /**
     * 5. PUT /api/v1/astrologer/presence/break
     */
    async startBreak(userId, params) {
        const astro = await this.resolveAuthenticatedAstrologer(userId);
        // Do not interrupt an already active consultation
        const activeConsult = await presence_repository_1.presenceRepository.findActiveConsultation(astro.astrologer_id);
        if (activeConsult) {
            throw new app_error_1.ConflictError('Cannot start a break while an active consultation is in progress', 'ACTIVE_CONSULTATION_IN_PROGRESS');
        }
        let activeCount = await heartbeat_service_1.heartbeatService.getActiveDeviceCount(astro.astrologer_id);
        if (activeCount === 0) {
            const deviceId = params.deviceId || `session:${params.fallbackSessionId || userId.toString()}`;
            await heartbeat_service_1.heartbeatService.registerSession({
                astrologerId: astro.astrologer_id,
                deviceId
            });
            activeCount = 1;
        }
        const now = await (0, db_clock_1.getDbNow)();
        const breakExpiresAt = params.durationMinutes
            ? new Date(now.getTime() + params.durationMinutes * 60 * 1000)
            : null;
        const { presence } = await this.recalculateAndSync({
            astrologerId: astro.astrologer_id,
            changedBy: `ASTROLOGER:${userId.toString()}`,
            reason: params.reason || 'Personal break',
            metadata: { durationMinutes: params.durationMinutes ?? null },
            overrideIsOnBreak: true,
            overrideBreakReason: params.reason || 'Personal break',
            overrideBreakStartedAt: now,
            overrideBreakExpiresAt: breakExpiresAt,
            overrideActiveDeviceCount: activeCount,
            touchHeartbeat: true
        });
        return presence;
    }
    /**
     * 6. PUT /api/v1/astrologer/presence/resume
     */
    async resumeAfterBreak(userId, params) {
        const astro = await this.resolveAuthenticatedAstrologer(userId);
        if (params?.deviceId) {
            await heartbeat_service_1.heartbeatService.registerSession({
                astrologerId: astro.astrologer_id,
                deviceId: params.deviceId
            });
        }
        const { presence } = await this.recalculateAndSync({
            astrologerId: astro.astrologer_id,
            changedBy: `ASTROLOGER:${userId.toString()}`,
            reason: 'Astrologer resumed after break',
            overrideIsOnBreak: false,
            overrideBreakReason: null,
            overrideBreakStartedAt: null,
            overrideBreakExpiresAt: null,
            touchHeartbeat: true
        });
        return presence;
    }
    /**
     * 7. GET /api/v1/astrologer/presence/me
     */
    async getOwnPresence(userId) {
        const astro = await this.resolveAuthenticatedAstrologer(userId);
        const presence = await presence_repository_1.presenceRepository.getOrCreatePresence(astro.astrologer_id);
        const activeCount = await heartbeat_service_1.heartbeatService.getActiveDeviceCount(astro.astrologer_id);
        const activeConsult = await presence_repository_1.presenceRepository.findActiveConsultation(astro.astrologer_id);
        const calculated = presence_calculator_service_1.presenceCalculatorService.calculate({
            hasActiveDevice: activeCount > 0,
            isAvailable: presence.is_available,
            isOnBreak: presence.is_on_break,
            breakExpiresAt: presence.break_expires_at,
            activeConsultationId: activeConsult?.consultationId ?? presence.current_consultation_id,
            activeConsultationType: activeConsult?.consultationType ?? presence.current_consultation_type
        });
        return {
            astrologerId: Number(astro.astrologer_id),
            status: calculated.status,
            connectionStatus: calculated.connectionStatus,
            isAvailable: presence.is_available,
            isOnBreak: calculated.isOnBreak,
            breakReason: calculated.isOnBreak ? presence.break_reason : null,
            breakStartedAt: calculated.isOnBreak && presence.break_started_at
                ? presence.break_started_at.toISOString()
                : null,
            breakExpiresAt: calculated.isOnBreak && presence.break_expires_at
                ? presence.break_expires_at.toISOString()
                : null,
            canAcceptChat: calculated.canAcceptChat,
            canAcceptCall: calculated.canAcceptCall,
            lastHeartbeatAt: presence.last_heartbeat_at ? presence.last_heartbeat_at.toISOString() : null,
            lastOnlineAt: presence.last_online_at ? presence.last_online_at.toISOString() : null,
            lastOfflineAt: presence.last_offline_at ? presence.last_offline_at.toISOString() : null,
            currentConsultation: activeConsult
                ? activeConsult
                : presence.current_consultation_id
                    ? {
                        consultationId: presence.current_consultation_id,
                        consultationType: presence.current_consultation_type || 'OTHER'
                    }
                    : null,
            connectedDeviceCount: activeCount
        };
    }
    // =========================================================================
    // B. CUSTOMER PUBLIC PRESENCE OPERATIONS
    // =========================================================================
    /**
     * Formats a safe public presence response (never leaks Redis keys, device IDs, or private consultation info).
     */
    toPublicPresence(astrologerId, status, lastOfflineAt, lastHeartbeatAt) {
        const flags = presence_calculator_service_1.presenceCalculatorService.getBookabilityFromStatus(status);
        let lastSeenAt = null;
        if (status === 'OFFLINE') {
            const ref = lastOfflineAt || lastHeartbeatAt || null;
            if (ref) {
                lastSeenAt = ref instanceof Date ? ref.toISOString() : ref;
            }
        }
        return {
            astrologerId: Number(astrologerId),
            status,
            isAvailable: flags.isAvailable,
            canAcceptChat: flags.canAcceptChat,
            canAcceptCall: flags.canAcceptCall,
            lastSeenAt
        };
    }
    /**
     * GET /api/v1/astrologers/:id/presence
     */
    async getSingleAstrologerPresence(astrologerId) {
        // Try Redis first for ultra-fast live response, verifying active devices for non-OFFLINE states
        const cached = await redis_presence_service_1.redisPresenceService.getPresence(astrologerId);
        if (cached) {
            let effectiveStatus = cached.status;
            if (effectiveStatus !== 'OFFLINE') {
                const activeDevices = await redis_presence_service_1.redisPresenceService.getActiveDeviceIds(astrologerId);
                if (activeDevices !== null && activeDevices.length === 0) {
                    effectiveStatus = 'OFFLINE';
                }
            }
            return this.toPublicPresence(astrologerId, effectiveStatus, cached.lastOfflineAt, cached.lastHeartbeatAt);
        }
        const [now, astro] = await Promise.all([
            (0, db_clock_1.getDbNow)(),
            database_1.prisma.astrologers.findFirst({
                where: {
                    astrologer_id: astrologerId,
                    onboarding_status: { in: ['APPROVED', 'SELECTED'] }
                },
                select: {
                    astrologer_id: true,
                    is_online: true,
                    is_busy: true,
                    updated_on: true,
                    astrologer_presence: true
                }
            })
        ]);
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found or not approved', 'ASTROLOGER_NOT_FOUND');
        }
        const effectiveStatus = this.resolveStatusFromDbRow(astro, now);
        return this.toPublicPresence(astro.astrologer_id, effectiveStatus, astro.astrologer_presence?.last_offline_at || astro.updated_on, astro.astrologer_presence?.last_heartbeat_at);
    }
    /**
     * GET /api/v1/astrologers/presence/bulk (zero N+1 queries via batched Redis MGET + single SQL IN)
     */
    async getBulkAstrologerPresence(astrologerIds) {
        const uniqueIds = Array.from(new Set(astrologerIds.map((id) => id.toString()))).slice(0, presence_constants_1.PRESENCE_CONFIG.MAX_BULK_IDS);
        if (uniqueIds.length === 0)
            return [];
        // 1. Batch fetch from Redis
        const redisMap = await redis_presence_service_1.redisPresenceService.getPresenceBulk(uniqueIds);
        const missingBigInts = [];
        for (const idStr of uniqueIds) {
            if (!redisMap.has(idStr)) {
                missingBigInts.push(BigInt(idStr));
            }
        }
        // 2. Single batched PostgreSQL query for cache misses (anchored to DB clock)
        const [now, dbRows] = await Promise.all([
            missingBigInts.length > 0 ? (0, db_clock_1.getDbNow)() : Promise.resolve(new Date()),
            presence_repository_1.presenceRepository.findApprovedAstrologersWithPresence(missingBigInts)
        ]);
        const dbMap = new Map(dbRows.map((row) => [row.astrologer_id.toString(), row]));
        const results = [];
        for (const idStr of uniqueIds) {
            const cached = redisMap.get(idStr);
            if (cached) {
                let effectiveStatus = cached.status;
                if (effectiveStatus !== 'OFFLINE') {
                    const activeDevices = await redis_presence_service_1.redisPresenceService.getActiveDeviceIds(idStr);
                    if (activeDevices !== null && activeDevices.length === 0) {
                        effectiveStatus = 'OFFLINE';
                    }
                }
                results.push(this.toPublicPresence(Number(idStr), effectiveStatus, cached.lastOfflineAt, cached.lastHeartbeatAt));
                continue;
            }
            const row = dbMap.get(idStr);
            if (row) {
                const status = this.resolveStatusFromDbRow(row, now);
                results.push(this.toPublicPresence(row.astrologer_id, status, row.astrologer_presence?.last_offline_at || row.updated_on, row.astrologer_presence?.last_heartbeat_at));
            }
        }
        return results;
    }
    /**
     * GET /api/v1/astrologers/online
     */
    async getOnlineAstrologers(filter) {
        const { total, list, page, limit } = await presence_repository_1.presenceRepository.findOnlineAstrologers(filter);
        const ids = list.map((a) => a.astrologer_id);
        const [now, redisMap, pricingMap] = await Promise.all([
            (0, db_clock_1.getDbNow)(),
            redis_presence_service_1.redisPresenceService.getPresenceBulk(ids),
            pricing_service_1.astrologerPricingService.getApprovedPricingMapForAstrologers(ids)
        ]);
        const astrologers = list
            .map((astro) => {
            const cached = redisMap.get(astro.astrologer_id.toString());
            const effectiveStatus = cached?.status || this.resolveStatusFromDbRow(astro, now);
            if (effectiveStatus !== 'ONLINE') {
                return null;
            }
            const flags = presence_calculator_service_1.presenceCalculatorService.getBookabilityFromStatus(effectiveStatus);
            const approvedServices = pricingMap.get(astro.astrologer_id.toString()) || [];
            const pricingByType = new Map(approvedServices.map((s) => [s.serviceType, s]));
            const chatP = pricingByType.get('CHAT');
            const callP = pricingByType.get('VOICE_CALL');
            const videoP = pricingByType.get('VIDEO_CALL');
            const chatPrice = chatP?.displayPrice ??
                (astro.chat_rate !== null && astro.chat_rate !== undefined && Number(astro.chat_rate) > 0
                    ? Number(astro.chat_rate)
                    : 20);
            const callPrice = callP?.displayPrice ??
                (astro.call_rate !== null && astro.call_rate !== undefined && Number(astro.call_rate) > 0
                    ? Number(astro.call_rate)
                    : 25);
            const videoPrice = videoP?.displayPrice ??
                (astro.video_rate !== null && astro.video_rate !== undefined && Number(astro.video_rate) > 0
                    ? Number(astro.video_rate)
                    : 40);
            return {
                astrologer_id: Number(astro.astrologer_id),
                display_name: astro.display_name,
                gender: astro.gender ?? null,
                experience_years: Number(astro.experience_years ?? 0),
                qualification: astro.qualification ?? null,
                about_me: astro.about_me ?? null,
                profile_image: astro.profile_image ?? null,
                cover_image: astro.cover_image ?? null,
                avg_rating: Number(Number(astro.avg_rating ?? 0).toFixed(2)),
                total_reviews: Number(astro.total_reviews ?? 0),
                total_consultations: astro.total_consultations !== null ? Number(astro.total_consultations) : null,
                is_verified: Boolean(astro.is_verified),
                is_featured: Boolean(astro.is_featured),
                chat_price: chatPrice,
                call_price: callPrice,
                video_price: videoPrice,
                services: approvedServices,
                availability: {
                    status: effectiveStatus,
                    is_available: flags.isAvailable,
                    can_accept_chat: flags.canAcceptChat,
                    can_accept_call: flags.canAcceptCall,
                    waiting_list_count: astro.waiting_list_count !== null ? Number(astro.waiting_list_count) : null,
                    next_available_at: null
                },
                specializations: (astro.astrologer_specializations || []).map((item) => ({
                    specialization_id: Number(item.specializations.specialization_id),
                    specialization_name: item.specializations.specialization_name
                })),
                languages: (astro.astrologer_languages || []).map((item) => ({
                    language_id: Number(item.languages.language_id),
                    language_name: item.languages.language_name
                }))
            };
        })
            .filter((item) => item !== null);
        return {
            astrologers,
            pagination: {
                total,
                page,
                limit,
                total_pages: Math.ceil(total / limit)
            }
        };
    }
    /**
     * Helper for astrologer.service.ts: enriches a list of astrologer IDs with live presence in 1 batch call.
     */
    async getEffectivePresenceMap(astrologerIds) {
        const list = await this.getBulkAstrologerPresence(astrologerIds);
        return new Map(list.map((p) => [p.astrologerId.toString(), p]));
    }
    // =========================================================================
    // C. ADMIN PRESENCE OPERATIONS
    // =========================================================================
    /**
     * GET /api/v1/admin/astrologers/presence
     */
    async getAdminPresenceList(filter) {
        const { total, items, page, limit } = await presence_repository_1.presenceRepository.findAdminPresenceList(filter);
        const redisMap = await redis_presence_service_1.redisPresenceService.getPresenceBulk(items.map((i) => i.astrologer_id));
        const astrologers = items.map((astro) => {
            const cached = redisMap.get(astro.astrologer_id.toString());
            const p = astro.astrologer_presence;
            const status = cached?.status || p?.status || (astro.is_online ? 'ONLINE' : 'OFFLINE');
            const flags = presence_calculator_service_1.presenceCalculatorService.getBookabilityFromStatus(status);
            return {
                astrologerId: Number(astro.astrologer_id),
                displayName: astro.display_name,
                profileImage: astro.profile_image,
                onboardingStatus: astro.onboarding_status,
                status,
                connectionStatus: cached?.connectionStatus || p?.connection_status || 'DISCONNECTED',
                isAvailable: flags.isAvailable,
                availabilityPreference: p?.is_available ?? false,
                isOnBreak: p?.is_on_break ?? false,
                breakReason: p?.break_reason ?? null,
                breakExpiresAt: p?.break_expires_at ? p.break_expires_at.toISOString() : null,
                currentConsultationId: p?.current_consultation_id ?? null,
                currentConsultationType: p?.current_consultation_type ?? null,
                connectedDeviceCount: cached?.activeDeviceCount ?? astro._count.astrologer_device_sessions,
                lastHeartbeatAt: p?.last_heartbeat_at ? p.last_heartbeat_at.toISOString() : null,
                lastOnlineAt: p?.last_online_at ? p.last_online_at.toISOString() : null,
                lastOfflineAt: p?.last_offline_at ? p.last_offline_at.toISOString() : null,
                avgRating: Number(astro.avg_rating ?? 0),
                totalConsultations: astro.total_consultations ?? 0
            };
        });
        return {
            astrologers,
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit)
            }
        };
    }
    /**
     * GET /api/v1/admin/astrologers/presence/analytics
     */
    async getAdminAnalytics() {
        const analytics = await presence_repository_1.presenceRepository.getPresenceAnalytics();
        return {
            ...analytics,
            redisConnected: redis_presence_service_1.redisPresenceService.isAvailable()
        };
    }
    /**
     * GET /api/v1/admin/astrologers/:id/presence/history
     */
    async getAdminPresenceHistory(astrologerId, params) {
        const astro = await presence_repository_1.presenceRepository.findAstrologerById(astrologerId);
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
        }
        const { total, logs, page, limit } = await presence_repository_1.presenceRepository.findPresenceHistory(astrologerId, {
            page: params.page,
            limit: params.limit,
            from: params.from ? new Date(params.from) : undefined,
            to: params.to ? new Date(params.to) : undefined
        });
        return {
            astrologerId: Number(astrologerId),
            displayName: astro.display_name,
            logs: logs.map((l) => ({
                id: l.id,
                previousStatus: l.previous_status,
                newStatus: l.new_status,
                changedBy: l.changed_by,
                reason: l.reason,
                metadata: l.metadata,
                createdAt: l.created_at.toISOString()
            })),
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit)
            }
        };
    }
    /**
     * PUT /api/v1/admin/astrologers/:id/presence/availability
     * Admin override with mandatory reason & audit trail.
     * Never makes an astrologer bookable during an active consultation.
     */
    async adminOverrideAvailability(params) {
        const astro = await presence_repository_1.presenceRepository.findAstrologerById(params.astrologerId);
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
        }
        const activeConsult = await presence_repository_1.presenceRepository.findActiveConsultation(params.astrologerId);
        if (params.isAvailable && activeConsult) {
            throw new app_error_1.ConflictError('Admin override cannot make an astrologer bookable while an active consultation is in progress', 'ACTIVE_CONSULTATION_OVERRIDE_BLOCKED');
        }
        let overrideDeviceCount;
        if (params.forceOffline) {
            await heartbeat_service_1.heartbeatService.disconnectAllDevices(params.astrologerId);
            overrideDeviceCount = 0;
        }
        const { presence } = await this.recalculateAndSync({
            astrologerId: params.astrologerId,
            changedBy: `ADMIN:${params.adminUserId.toString()}`,
            reason: params.reason,
            metadata: {
                adminUserId: Number(params.adminUserId),
                overrideIsAvailable: params.isAvailable,
                forceOffline: Boolean(params.forceOffline)
            },
            overrideIsAvailable: params.isAvailable,
            overrideIsOnBreak: params.isAvailable ? false : undefined,
            overrideActiveDeviceCount: overrideDeviceCount,
            forceLog: true
        });
        presence_events_1.presenceEventsEmitter.emitAvailabilityUpdated({
            astrologerId: Number(params.astrologerId),
            isAvailable: presence.isAvailable,
            status: presence.status,
            canAcceptChat: presence.canAcceptChat,
            canAcceptCall: presence.canAcceptCall,
            changedBy: `ADMIN:${params.adminUserId.toString()}`
        });
        return presence;
    }
    // =========================================================================
    // D. CONSULTATION LIFECYCLE INTEGRATION & CONCURRENCY PROTECTION
    // =========================================================================
    /**
     * Atomically validates that an astrologer is bookable inside a locked PostgreSQL transaction.
     * Must be called inside prisma.$transaction AFTER locking the astrologer row (`SELECT ... FOR UPDATE`).
     * Never trusts Redis alone for booking authorization.
     */
    async assertAstrologerBookableInTransaction(astrologerId, tx, options) {
        // Acquire row-level exclusive lock on the astrologer record to prevent concurrent double bookings
        await tx.$queryRaw `SELECT astrologer_id FROM astrologers WHERE astrologer_id = ${astrologerId} FOR UPDATE`;
        const astro = await tx.astrologers.findUnique({
            where: { astrologer_id: astrologerId },
            include: { astrologer_presence: true }
        });
        if (!astro || (astro.onboarding_status !== 'APPROVED' && astro.onboarding_status !== 'SELECTED')) {
            throw new app_error_1.NotFoundError('Astrologer not found or not approved', 'ASTROLOGER_NOT_FOUND');
        }
        // 1. Authoritative check: no active chat or billing session already exists
        const activeConsult = await presence_repository_1.presenceRepository.findActiveConsultation(astrologerId, tx);
        if (activeConsult || astro.is_busy) {
            throw new app_error_1.ConflictError('Astrologer is currently busy in another active consultation', 'ASTROLOGER_BUSY');
        }
        // 2. Check break / away / offline presence state
        const presence = astro.astrologer_presence;
        if (presence) {
            const now = await (0, db_clock_1.getDbNow)();
            const breakActive = presence.is_on_break &&
                (!presence.break_expires_at || presence.break_expires_at.getTime() > now.getTime());
            if (breakActive || presence.status === 'ON_BREAK') {
                throw new app_error_1.ConflictError('Astrologer is currently on a break and not accepting bookings', 'ASTROLOGER_ON_BREAK');
            }
            if (presence.status === 'AWAY') {
                throw new app_error_1.ConflictError('Astrologer is currently away and not accepting consultations', 'ASTROLOGER_AWAY');
            }
            if (!options?.allowWhenNoDeviceInLegacy &&
                (presence.status === 'OFFLINE' || presence.connection_status === 'DISCONNECTED')) {
                throw new app_error_1.ConflictError('Astrologer is currently offline', 'ASTROLOGER_OFFLINE');
            }
        }
    }
    /**
     * Called when a chat, call, video, or other consultation officially starts.
     * Transitions astrologer to ON_CHAT, ON_CALL, or BUSY and broadcasts live events.
     */
    async onConsultationStarted(params) {
        const existing = await presence_repository_1.presenceRepository.getOrCreatePresence(params.astrologerId, params.tx);
        const activeCount = Math.max(1, await heartbeat_service_1.heartbeatService.getActiveDeviceCount(params.astrologerId));
        const { presence } = await this.recalculateAndSync({
            astrologerId: params.astrologerId,
            changedBy: `CONSULTATION:${params.consultationType}`,
            reason: `Consultation ${params.consultationId} started`,
            metadata: {
                consultationId: params.consultationId,
                consultationType: params.consultationType
            },
            overrideIsAvailable: existing.is_available,
            overrideIsOnBreak: false,
            overrideConsultationId: params.consultationId,
            overrideConsultationType: params.consultationType,
            overrideActiveDeviceCount: activeCount,
            tx: params.tx
        });
        presence_events_1.presenceEventsEmitter.emitConsultationStarted({
            astrologerId: Number(params.astrologerId),
            status: presence.status,
            consultationType: params.consultationType
        });
        return presence;
    }
    /**
     * Called when a consultation ends, fails, or is cancelled.
     * Clears consultation reference, recalculates effective status (ONLINE/AWAY/OFFLINE), and broadcasts.
     */
    async onConsultationEnded(params) {
        // Verify no other active consultation still exists
        const otherConsult = await presence_repository_1.presenceRepository.findActiveConsultation(params.astrologerId, params.tx);
        const remainingConsultId = otherConsult && otherConsult.consultationId !== params.consultationId
            ? otherConsult.consultationId
            : null;
        const remainingConsultType = otherConsult && otherConsult.consultationId !== params.consultationId
            ? otherConsult.consultationType
            : null;
        const { presence } = await this.recalculateAndSync({
            astrologerId: params.astrologerId,
            changedBy: 'CONSULTATION:END',
            reason: params.reason || `Consultation ${params.consultationId} ended`,
            metadata: { consultationId: params.consultationId },
            overrideConsultationId: remainingConsultId,
            overrideConsultationType: remainingConsultType,
            tx: params.tx
        });
        presence_events_1.presenceEventsEmitter.emitConsultationEnded({
            astrologerId: Number(params.astrologerId),
            status: presence.status,
            isAvailable: presence.isAvailable,
            canAcceptChat: presence.canAcceptChat,
            canAcceptCall: presence.canAcceptCall
        });
        return presence;
    }
    // =========================================================================
    // E. SOCKET CONNECTION / DISCONNECTION & RECONCILIATION HELPERS
    // =========================================================================
    /**
     * Handles a Socket.IO connection for an authenticated astrologer device.
     */
    async handleSocketConnected(params) {
        const existing = await presence_repository_1.presenceRepository.getOrCreatePresence(params.astrologerId);
        const wasOffline = existing.status === 'OFFLINE';
        await heartbeat_service_1.heartbeatService.registerSession({
            astrologerId: params.astrologerId,
            deviceId: params.deviceId,
            socketSessionId: params.socketSessionId
        });
        const activeCount = Math.max(1, await heartbeat_service_1.heartbeatService.getActiveDeviceCount(params.astrologerId));
        const { presence } = await this.recalculateAndSync({
            astrologerId: params.astrologerId,
            changedBy: `SOCKET:${params.userId.toString()}`,
            reason: wasOffline ? 'Astrologer socket connected' : 'Additional astrologer device connected',
            metadata: { deviceId: params.deviceId, socketSessionId: params.socketSessionId },
            overrideActiveDeviceCount: activeCount,
            touchHeartbeat: true
        });
        presence_events_1.presenceEventsEmitter.emitReconnected({
            astrologerId: Number(params.astrologerId),
            status: presence.status,
            connectedDeviceCount: presence.connectedDeviceCount
        });
        return presence;
    }
    /**
     * Handles a Socket.IO disconnection for an astrologer socket.
     * Only marks OFFLINE if NO other valid device remains connected.
     */
    async handleSocketDisconnected(params) {
        let deviceId = params.deviceId;
        const disconnectedRow = await presence_repository_1.presenceRepository.disconnectDeviceBySocketId(params.socketSessionId);
        if (!deviceId && disconnectedRow) {
            deviceId = disconnectedRow.device_id;
        }
        if (deviceId) {
            await redis_presence_service_1.redisPresenceService.removeDevice({
                astrologerId: params.astrologerId,
                deviceId,
                socketSessionId: params.socketSessionId
            });
        }
        const remainingCount = await heartbeat_service_1.heartbeatService.getActiveDeviceCount(params.astrologerId);
        const { presence } = await this.recalculateAndSync({
            astrologerId: params.astrologerId,
            changedBy: 'SYSTEM:SOCKET_DISCONNECT',
            reason: remainingCount > 0
                ? `Socket disconnected (${params.reason || 'closed'}); ${remainingCount} device(s) still connected`
                : `Last device disconnected (${params.reason || 'closed'})`,
            metadata: {
                deviceId: deviceId || null,
                socketSessionId: params.socketSessionId,
                remainingCount
            },
            overrideActiveDeviceCount: remainingCount
        });
        return presence;
    }
    /**
     * Resolves effective status safely from a PostgreSQL row when Redis is unavailable.
     * Never falsely reports a stale disconnected astrologer as ONLINE in degraded mode.
     */
    resolveStatusFromDbRow(row, referenceNow) {
        const p = row.astrologer_presence;
        if (!p) {
            // Never falsely report an astrologer without a live presence record as ONLINE
            return 'OFFLINE';
        }
        const now = referenceNow ?? new Date();
        // Require CONNECTED state AND a fresh heartbeat (within TTL + sync grace) to be non-OFFLINE
        let hasActiveDevice = p.connection_status === 'CONNECTED';
        if (hasActiveDevice) {
            if (!p.last_heartbeat_at) {
                hasActiveDevice = false;
            }
            else {
                const ageMs = now.getTime() - p.last_heartbeat_at.getTime();
                const maxDegradedAgeMs = presence_constants_1.PRESENCE_CONFIG.PRESENCE_TTL_MS + presence_constants_1.PRESENCE_CONFIG.DB_HEARTBEAT_SYNC_INTERVAL_MS;
                if (!redis_presence_service_1.redisPresenceService.isAvailable() && ageMs > maxDegradedAgeMs) {
                    hasActiveDevice = false;
                }
            }
        }
        const calculated = presence_calculator_service_1.presenceCalculatorService.calculate({
            hasActiveDevice,
            isAvailable: p.is_available,
            isOnBreak: p.is_on_break,
            breakExpiresAt: p.break_expires_at,
            activeConsultationId: p.current_consultation_id,
            activeConsultationType: p.current_consultation_type,
            now
        });
        return calculated.status;
    }
}
exports.PresenceService = PresenceService;
exports.presenceService = new PresenceService();
