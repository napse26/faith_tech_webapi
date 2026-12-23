"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.presenceRepository = exports.PresenceRepository = void 0;
const client_1 = require("@prisma/client");
const database_1 = require("../../../config/database");
const db_clock_1 = require("../../../common/utils/db-clock");
class PresenceRepository {
    /**
     * Resolves an astrologer record from user_id.
     */
    async findAstrologerByUserId(userId) {
        return database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
            include: {
                astrologer_presence: true,
                users_astrologers_user_idTousers: {
                    select: { user_id: true, status: true, is_active: true }
                }
            }
        });
    }
    /**
     * Resolves an astrologer record by astrologer_id.
     */
    async findAstrologerById(astrologerId) {
        return database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId },
            include: {
                astrologer_presence: true
            }
        });
    }
    /**
     * Retrieves or lazily initializes an astrologer_presence row.
     */
    async getOrCreatePresence(astrologerId, tx) {
        const db = tx || database_1.prisma;
        let presence = await db.astrologer_presence.findUnique({
            where: { astrologer_id: astrologerId }
        });
        if (!presence) {
            presence = await db.astrologer_presence.create({
                data: {
                    astrologer_id: astrologerId,
                    status: 'OFFLINE',
                    connection_status: 'DISCONNECTED',
                    is_available: false,
                    is_on_break: false
                }
            });
        }
        return presence;
    }
    /**
     * Upserts a device session as connected and refreshes heartbeat timestamp.
     */
    async upsertConnectedDevice(params) {
        const now = params.now || new Date();
        return database_1.prisma.astrologer_device_sessions.upsert({
            where: {
                astrologer_id_device_id: {
                    astrologer_id: params.astrologerId,
                    device_id: params.deviceId
                }
            },
            create: {
                astrologer_id: params.astrologerId,
                device_id: params.deviceId,
                socket_session_id: params.socketSessionId || null,
                is_connected: true,
                last_heartbeat_at: now,
                connected_at: now,
                disconnected_at: null,
                updated_at: now
            },
            update: {
                socket_session_id: params.socketSessionId !== undefined ? params.socketSessionId : undefined,
                is_connected: true,
                last_heartbeat_at: now,
                disconnected_at: null,
                updated_at: now
            }
        });
    }
    /**
     * Finds a specific device session belonging to an astrologer.
     */
    async findDeviceSession(astrologerId, deviceId) {
        return database_1.prisma.astrologer_device_sessions.findUnique({
            where: {
                astrologer_id_device_id: {
                    astrologer_id: astrologerId,
                    device_id: deviceId
                }
            }
        });
    }
    /**
     * Updates heartbeat timestamp for a device session (called only when DB sync is required).
     */
    async touchDeviceHeartbeat(astrologerId, deviceId, now = new Date()) {
        return database_1.prisma.astrologer_device_sessions.updateMany({
            where: {
                astrologer_id: astrologerId,
                device_id: deviceId,
                is_connected: true
            },
            data: {
                last_heartbeat_at: now,
                updated_at: now
            }
        });
    }
    /**
     * Marks a specific device session disconnected.
     */
    async disconnectDevice(astrologerId, deviceId, now = new Date()) {
        return database_1.prisma.astrologer_device_sessions.updateMany({
            where: {
                astrologer_id: astrologerId,
                device_id: deviceId,
                is_connected: true
            },
            data: {
                is_connected: false,
                disconnected_at: now,
                updated_at: now
            }
        });
    }
    /**
     * Marks a device disconnected by its socket session ID.
     */
    async disconnectDeviceBySocketId(socketSessionId, now = new Date()) {
        const session = await database_1.prisma.astrologer_device_sessions.findFirst({
            where: { socket_session_id: socketSessionId, is_connected: true }
        });
        if (!session)
            return null;
        await database_1.prisma.astrologer_device_sessions.update({
            where: { id: session.id },
            data: {
                is_connected: false,
                disconnected_at: now,
                updated_at: now
            }
        });
        return session;
    }
    /**
     * Marks all connected devices for an astrologer disconnected.
     */
    async disconnectAllDevices(astrologerId, now = new Date()) {
        return database_1.prisma.astrologer_device_sessions.updateMany({
            where: {
                astrologer_id: astrologerId,
                is_connected: true
            },
            data: {
                is_connected: false,
                disconnected_at: now,
                updated_at: now
            }
        });
    }
    /**
     * Lists active connected device sessions for an astrologer.
     */
    async findConnectedDevices(astrologerId, tx) {
        const db = tx || database_1.prisma;
        return db.astrologer_device_sessions.findMany({
            where: {
                astrologer_id: astrologerId,
                is_connected: true
            },
            orderBy: { last_heartbeat_at: 'desc' }
        });
    }
    /**
     * Finds connected device sessions whose last_heartbeat_at is older than the given cutoff.
     */
    async findStaleDeviceSessions(cutoff, limit = 100) {
        return database_1.prisma.astrologer_device_sessions.findMany({
            where: {
                is_connected: true,
                OR: [
                    { last_heartbeat_at: { lte: cutoff } },
                    { last_heartbeat_at: null, connected_at: { lte: cutoff } }
                ]
            },
            take: limit
        });
    }
    /**
     * Finds astrologers whose scheduled break has expired.
     */
    async findExpiredBreaks(now = new Date(), limit = 100) {
        return database_1.prisma.astrologer_presence.findMany({
            where: {
                is_on_break: true,
                break_expires_at: { lte: now }
            },
            take: limit
        });
    }
    /**
     * Checks authoritative active consultations (chat_sessions or consultation_billing_sessions) in PostgreSQL.
     * Executes both lookups in parallel to cut cross-region DB RTT in half.
     */
    async findActiveConsultation(astrologerId, tx) {
        const db = tx || database_1.prisma;
        const [activeChat, activeBilling] = await Promise.all([
            db.chat_sessions.findFirst({
                where: {
                    astrologer_id: astrologerId,
                    status: 'ACTIVE'
                },
                select: { chat_session_id: true }
            }),
            db.consultation_billing_sessions.findFirst({
                where: {
                    astrologer_id: astrologerId,
                    status: { in: ['ACTIVE', 'PAUSED'] }
                },
                select: { session_id: true, consultation_type: true }
            })
        ]);
        if (activeChat) {
            return {
                consultationId: activeChat.chat_session_id,
                consultationType: 'CHAT'
            };
        }
        if (activeBilling) {
            return {
                consultationId: activeBilling.session_id,
                consultationType: (activeBilling.consultation_type || 'OTHER').toUpperCase()
            };
        }
        return null;
    }
    /**
     * Atomically updates astrologer_presence, syncs legacy astrologers.is_online/is_busy,
     * and writes an audit entry to astrologer_presence_logs ONLY when status changed or forceLog is true.
     */
    async persistPresenceTransition(params) {
        const now = params.now || (await (0, db_clock_1.getDbNow)());
        const isBusy = params.newStatus === 'BUSY' ||
            params.newStatus === 'ON_CHAT' ||
            params.newStatus === 'ON_CALL';
        const isOnline = params.newStatus === 'ONLINE' || isBusy;
        const statusChanged = params.previousStatus !== params.newStatus;
        const upsertData = {
            where: { astrologer_id: params.astrologerId },
            create: {
                astrologer_id: params.astrologerId,
                status: params.newStatus,
                connection_status: params.connectionStatus,
                is_available: params.isAvailable,
                is_on_break: params.isOnBreak,
                break_reason: params.breakReason ?? null,
                break_started_at: params.breakStartedAt ?? null,
                break_expires_at: params.breakExpiresAt ?? null,
                last_heartbeat_at: params.lastHeartbeatAt ?? null,
                last_online_at: params.lastOnlineAt ?? (isOnline ? now : null),
                last_offline_at: params.lastOfflineAt ?? (!isOnline ? now : null),
                current_consultation_id: params.currentConsultationId ?? null,
                current_consultation_type: params.currentConsultationType ?? null,
                updated_at: now
            },
            update: {
                status: params.newStatus,
                connection_status: params.connectionStatus,
                is_available: params.isAvailable,
                is_on_break: params.isOnBreak,
                break_reason: params.breakReason !== undefined ? params.breakReason : undefined,
                break_started_at: params.breakStartedAt !== undefined ? params.breakStartedAt : undefined,
                break_expires_at: params.breakExpiresAt !== undefined ? params.breakExpiresAt : undefined,
                last_heartbeat_at: params.lastHeartbeatAt !== undefined ? params.lastHeartbeatAt : undefined,
                last_online_at: params.lastOnlineAt !== undefined ? params.lastOnlineAt : undefined,
                last_offline_at: params.lastOfflineAt !== undefined ? params.lastOfflineAt : undefined,
                current_consultation_id: params.currentConsultationId !== undefined ? params.currentConsultationId : undefined,
                current_consultation_type: params.currentConsultationType !== undefined ? params.currentConsultationType : undefined,
                updated_at: now
            }
        };
        const runInTx = async (db) => {
            const [updated] = await Promise.all([
                db.astrologer_presence.upsert(upsertData),
                params.skipAstrologersUpdate
                    ? Promise.resolve(null)
                    : db.astrologers.update({
                        where: { astrologer_id: params.astrologerId },
                        data: {
                            is_online: isOnline,
                            is_busy: isBusy,
                            updated_on: now
                        }
                    })
            ]);
            // Only write presence log when status actually transitioned (or explicit audit override)
            if (statusChanged || params.forceLog) {
                await db.astrologer_presence_logs.create({
                    data: {
                        astrologer_id: params.astrologerId,
                        previous_status: params.previousStatus,
                        new_status: params.newStatus,
                        changed_by: params.changedBy,
                        reason: params.reason ?? null,
                        metadata: params.metadata ?? client_1.Prisma.JsonNull
                    }
                });
            }
            return { updated, statusChanged };
        };
        if (params.tx) {
            return runInTx(params.tx);
        }
        // Standalone presence transitions (e.g., Go Online / Go Offline): execute presence upsert and
        // legacy mirror update in parallel (1 RTT instead of 5 interactive tx RTTs), and write the
        // audit log asynchronously so Socket.IO broadcasts reach customers immediately.
        const [updated] = await Promise.all([
            database_1.prisma.astrologer_presence.upsert(upsertData),
            params.skipAstrologersUpdate
                ? Promise.resolve(null)
                : database_1.prisma.astrologers.update({
                    where: { astrologer_id: params.astrologerId },
                    data: {
                        is_online: isOnline,
                        is_busy: isBusy,
                        updated_on: now
                    }
                })
        ]);
        if (statusChanged || params.forceLog) {
            database_1.prisma.astrologer_presence_logs
                .create({
                data: {
                    astrologer_id: params.astrologerId,
                    previous_status: params.previousStatus,
                    new_status: params.newStatus,
                    changed_by: params.changedBy,
                    reason: params.reason ?? null,
                    metadata: params.metadata ?? client_1.Prisma.JsonNull
                }
            })
                .catch(() => { });
        }
        return { updated, statusChanged };
    }
    /**
     * Batch fetches presence rows for a list of astrologer IDs (zero N+1 queries).
     */
    async findPresencesByAstrologerIds(astrologerIds) {
        if (astrologerIds.length === 0)
            return [];
        return database_1.prisma.astrologer_presence.findMany({
            where: {
                astrologer_id: { in: astrologerIds }
            }
        });
    }
    /**
     * Batch fetches approved astrologers + their presence for bulk customer queries.
     */
    async findApprovedAstrologersWithPresence(astrologerIds) {
        if (astrologerIds.length === 0)
            return [];
        return database_1.prisma.astrologers.findMany({
            where: {
                astrologer_id: { in: astrologerIds },
                onboarding_status: { in: ['APPROVED', 'SELECTED'] }
            },
            select: {
                astrologer_id: true,
                is_online: true,
                is_busy: true,
                updated_on: true,
                astrologer_presence: true
            }
        });
    }
    /**
     * Lists ONLINE astrologers with full pagination, sorting, and filters (zero N+1).
     */
    async findOnlineAstrologers(filter) {
        const page = Math.max(1, filter.page || 1);
        const limit = Math.min(50, Math.max(1, filter.limit || 20));
        const skip = (page - 1) * limit;
        const where = {
            onboarding_status: { in: ['APPROVED', 'SELECTED'] },
            astrologer_presence: {
                is: {
                    status: 'ONLINE'
                }
            }
        };
        if (filter.minRating !== undefined) {
            where.avg_rating = { gte: filter.minRating };
        }
        if (filter.specializationId) {
            where.astrologer_specializations = {
                some: { specialization_id: filter.specializationId }
            };
        }
        if (filter.languageId) {
            where.astrologer_languages = {
                some: { language_id: filter.languageId }
            };
        }
        if (filter.consultationType === 'CHAT') {
            where.chat_rate = { gt: 0 };
        }
        else if (filter.consultationType === 'CALL') {
            where.call_rate = { gt: 0 };
        }
        else if (filter.consultationType === 'VIDEO') {
            where.video_rate = { gt: 0 };
        }
        if (filter.search) {
            where.OR = [
                { display_name: { contains: filter.search, mode: 'insensitive' } },
                { astrology_tradition: { contains: filter.search, mode: 'insensitive' } },
                { city: { contains: filter.search, mode: 'insensitive' } }
            ];
        }
        let orderBy = [
            { is_featured: 'desc' },
            { avg_rating: 'desc' }
        ];
        if (filter.sortBy === 'experience')
            orderBy = [{ experience_years: 'desc' }, { avg_rating: 'desc' }];
        if (filter.sortBy === 'price_asc')
            orderBy = [{ chat_rate: 'asc' }, { avg_rating: 'desc' }];
        if (filter.sortBy === 'price_desc')
            orderBy = [{ chat_rate: 'desc' }, { avg_rating: 'desc' }];
        if (filter.sortBy === 'rating')
            orderBy = [{ avg_rating: 'desc' }, { total_reviews: 'desc' }];
        const [total, list] = await Promise.all([
            database_1.prisma.astrologers.count({ where }),
            database_1.prisma.astrologers.findMany({
                where,
                skip,
                take: limit,
                orderBy,
                select: {
                    astrologer_id: true,
                    display_name: true,
                    gender: true,
                    experience_years: true,
                    qualification: true,
                    about_me: true,
                    profile_image: true,
                    cover_image: true,
                    chat_rate: true,
                    call_rate: true,
                    video_rate: true,
                    avg_rating: true,
                    total_reviews: true,
                    total_consultations: true,
                    is_verified: true,
                    is_recommended: true,
                    is_featured: true,
                    response_time_minutes: true,
                    waiting_list_count: true,
                    profile_badges: true,
                    is_online: true,
                    is_busy: true,
                    astrology_tradition: true,
                    city: true,
                    state: true,
                    astrologer_presence: true,
                    astrologer_specializations: {
                        select: { specializations: true }
                    },
                    astrologer_languages: {
                        select: { languages: true }
                    }
                }
            })
        ]);
        return { total, list, page, limit };
    }
    /**
     * Lists all astrologers with live presence for Admin dashboard.
     */
    async findAdminPresenceList(filter) {
        const page = Math.max(1, filter.page || 1);
        const limit = Math.min(100, Math.max(1, filter.limit || 20));
        const skip = (page - 1) * limit;
        const where = {};
        if (filter.status) {
            where.astrologer_presence = { is: { status: filter.status } };
        }
        if (filter.search) {
            where.OR = [
                { display_name: { contains: filter.search, mode: 'insensitive' } },
                { city: { contains: filter.search, mode: 'insensitive' } }
            ];
        }
        const [total, items] = await Promise.all([
            database_1.prisma.astrologers.count({ where }),
            database_1.prisma.astrologers.findMany({
                where,
                skip,
                take: limit,
                orderBy: [{ is_online: 'desc' }, { updated_on: 'desc' }],
                select: {
                    astrologer_id: true,
                    display_name: true,
                    profile_image: true,
                    onboarding_status: true,
                    is_online: true,
                    is_busy: true,
                    avg_rating: true,
                    total_consultations: true,
                    astrologer_presence: true,
                    _count: {
                        select: {
                            astrologer_device_sessions: {
                                where: { is_connected: true }
                            }
                        }
                    }
                }
            })
        ]);
        return { total, items, page, limit };
    }
    /**
     * Fetches paginated presence audit logs for a single astrologer.
     */
    async findPresenceHistory(astrologerId, params) {
        const page = Math.max(1, params.page || 1);
        const limit = Math.min(100, Math.max(1, params.limit || 20));
        const skip = (page - 1) * limit;
        const where = {
            astrologer_id: astrologerId
        };
        if (params.from || params.to) {
            where.created_at = {};
            if (params.from)
                where.created_at.gte = params.from;
            if (params.to)
                where.created_at.lte = params.to;
        }
        const [total, logs] = await Promise.all([
            database_1.prisma.astrologer_presence_logs.count({ where }),
            database_1.prisma.astrologer_presence_logs.findMany({
                where,
                skip,
                take: limit,
                orderBy: { created_at: 'desc' }
            })
        ]);
        return { total, logs, page, limit };
    }
    /**
     * Computes admin analytics across all astrologers: status counts, active consultations, daily online duration.
     */
    async getPresenceAnalytics() {
        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);
        const [statusGroups, activeChatCount, activeBillingCount, todayLogs, connectedDeviceCount] = await Promise.all([
            database_1.prisma.astrologer_presence.groupBy({
                by: ['status'],
                _count: { _all: true }
            }),
            database_1.prisma.chat_sessions.count({ where: { status: 'ACTIVE' } }),
            database_1.prisma.consultation_billing_sessions.count({ where: { status: { in: ['ACTIVE', 'PAUSED'] } } }),
            database_1.prisma.astrologer_presence_logs.findMany({
                where: { created_at: { gte: startOfDay } },
                orderBy: [{ astrologer_id: 'asc' }, { created_at: 'asc' }],
                select: {
                    astrologer_id: true,
                    previous_status: true,
                    new_status: true,
                    created_at: true
                }
            }),
            database_1.prisma.astrologer_device_sessions.count({ where: { is_connected: true } })
        ]);
        const statusCounts = {
            ONLINE: 0,
            OFFLINE: 0,
            BUSY: 0,
            ON_CHAT: 0,
            ON_CALL: 0,
            ON_BREAK: 0,
            AWAY: 0
        };
        for (const group of statusGroups) {
            statusCounts[group.status] = group._count._all;
        }
        // Calculate approximate total online minutes today from state transition intervals
        const now = new Date();
        const onlineDurationsByAstro = new Map();
        const lastOnlineStart = new Map();
        for (const log of todayLogs) {
            const id = log.astrologer_id.toString();
            const enteredOnline = log.new_status !== 'OFFLINE';
            if (enteredOnline && !lastOnlineStart.has(id)) {
                lastOnlineStart.set(id, log.created_at);
            }
            else if (!enteredOnline && lastOnlineStart.has(id)) {
                const start = lastOnlineStart.get(id);
                const diffSec = Math.max(0, (log.created_at.getTime() - start.getTime()) / 1000);
                onlineDurationsByAstro.set(id, (onlineDurationsByAstro.get(id) || 0) + diffSec);
                lastOnlineStart.delete(id);
            }
        }
        // Close open online intervals up to now
        for (const [id, start] of lastOnlineStart.entries()) {
            const diffSec = Math.max(0, (now.getTime() - start.getTime()) / 1000);
            onlineDurationsByAstro.set(id, (onlineDurationsByAstro.get(id) || 0) + diffSec);
        }
        let totalOnlineSecondsToday = 0;
        for (const sec of onlineDurationsByAstro.values()) {
            totalOnlineSecondsToday += sec;
        }
        return {
            statusCounts,
            totalTrackedAstrologers: Object.values(statusCounts).reduce((a, b) => a + b, 0),
            activeConsultationsCount: activeChatCount + activeBillingCount,
            activeConnectedDevices: connectedDeviceCount,
            dailyOnlineDurationMinutes: Math.round(totalOnlineSecondsToday / 60),
            activeAstrologersToday: onlineDurationsByAstro.size,
            generatedAt: now.toISOString()
        };
    }
    /**
     * Returns all astrologer_presence rows that are currently non-OFFLINE for reconciliation.
     */
    async findNonOfflinePresences() {
        return database_1.prisma.astrologer_presence.findMany({
            where: {
                status: { not: 'OFFLINE' }
            }
        });
    }
}
exports.PresenceRepository = PresenceRepository;
exports.presenceRepository = new PresenceRepository();
