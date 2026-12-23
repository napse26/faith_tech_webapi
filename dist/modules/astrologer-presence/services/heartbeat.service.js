"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.heartbeatService = exports.HeartbeatService = void 0;
const app_error_1 = require("../../../common/errors/app-error");
const presence_constants_1 = require("../constants/presence.constants");
const presence_repository_1 = require("../repositories/presence.repository");
const redis_presence_service_1 = require("./redis-presence.service");
const logger_1 = require("../../../common/utils/logger");
const db_clock_1 = require("../../../common/utils/db-clock");
// In-memory throttle map to avoid writing every 15s heartbeat to PostgreSQL
const lastDbHeartbeatWrite = new Map();
class HeartbeatService {
    /**
     * Registers or refreshes an astrologer device session in both Redis and PostgreSQL.
     */
    async registerSession(params) {
        const now = params.now || (await (0, db_clock_1.getDbNow)());
        const session = await presence_repository_1.presenceRepository.upsertConnectedDevice({
            astrologerId: params.astrologerId,
            deviceId: params.deviceId,
            socketSessionId: params.socketSessionId,
            now
        });
        await redis_presence_service_1.redisPresenceService.registerDeviceHeartbeat({
            astrologerId: params.astrologerId,
            deviceId: params.deviceId,
            socketSessionId: params.socketSessionId,
            timestamp: now
        });
        lastDbHeartbeatWrite.set(`${params.astrologerId}:${params.deviceId}`, now.getTime());
        return session;
    }
    /**
     * Processes an incoming heartbeat for an authenticated astrologer's device.
     * - Validates device session ownership and active state.
     * - Always refreshes Redis TTL (when Redis is available).
     * - Updates PostgreSQL only when throttle window has elapsed or when in degraded mode (Redis unavailable).
     */
    async recordHeartbeat(params) {
        const now = await (0, db_clock_1.getDbNow)();
        const deviceKey = `${params.astrologerId}:${params.deviceId}`;
        // Verify device session exists and belongs to this astrologer
        const dbSession = await presence_repository_1.presenceRepository.findDeviceSession(params.astrologerId, params.deviceId);
        if (!dbSession) {
            throw new app_error_1.ForbiddenError('Device session not registered for this astrologer. Please go online first.', 'INVALID_DEVICE_SESSION');
        }
        if (!dbSession.is_connected) {
            throw new app_error_1.BadRequestError('Device session has expired or been disconnected. Please reconnect or go online.', 'EXPIRED_DEVICE_SESSION');
        }
        // Check if the session has already exceeded TTL in DB when Redis is down
        const redisAvailable = redis_presence_service_1.redisPresenceService.isAvailable();
        if (!redisAvailable && dbSession.last_heartbeat_at) {
            const ageMs = now.getTime() - dbSession.last_heartbeat_at.getTime();
            if (ageMs > presence_constants_1.PRESENCE_CONFIG.PRESENCE_TTL_MS * 2) {
                await presence_repository_1.presenceRepository.disconnectDevice(params.astrologerId, params.deviceId, now);
                throw new app_error_1.BadRequestError('Device session expired due to missed heartbeats. Please go online again.', 'EXPIRED_DEVICE_SESSION');
            }
        }
        let storage = 'DEGRADED_POSTGRES';
        if (redisAvailable) {
            const ok = await redis_presence_service_1.redisPresenceService.registerDeviceHeartbeat({
                astrologerId: params.astrologerId,
                deviceId: params.deviceId,
                socketSessionId: params.socketSessionId ?? dbSession.socket_session_id,
                timestamp: now
            });
            if (ok) {
                storage = 'REDIS';
            }
        }
        // Write to PostgreSQL only when required (degraded mode OR throttle interval elapsed)
        const lastWriteMs = lastDbHeartbeatWrite.get(deviceKey) || 0;
        const shouldWriteDb = storage === 'DEGRADED_POSTGRES' ||
            now.getTime() - lastWriteMs >= presence_constants_1.PRESENCE_CONFIG.DB_HEARTBEAT_SYNC_INTERVAL_MS;
        if (shouldWriteDb) {
            await presence_repository_1.presenceRepository.touchDeviceHeartbeat(params.astrologerId, params.deviceId, now);
            lastDbHeartbeatWrite.set(deviceKey, now.getTime());
        }
        logger_1.logger.debug({ astrologerId: params.astrologerId.toString(), deviceId: params.deviceId, storage, shouldWriteDb }, 'Heartbeat recorded');
        return {
            deviceId: params.deviceId,
            lastHeartbeatAt: now.toISOString(),
            ttlMs: presence_constants_1.PRESENCE_CONFIG.PRESENCE_TTL_MS,
            storage
        };
    }
    /**
     * Disconnects a single device session and returns the count of remaining active devices.
     */
    async disconnectDevice(params) {
        const now = await (0, db_clock_1.getDbNow)();
        await presence_repository_1.presenceRepository.disconnectDevice(params.astrologerId, params.deviceId, now);
        await redis_presence_service_1.redisPresenceService.removeDevice({
            astrologerId: params.astrologerId,
            deviceId: params.deviceId,
            socketSessionId: params.socketSessionId
        });
        lastDbHeartbeatWrite.delete(`${params.astrologerId}:${params.deviceId}`);
        return this.getActiveDeviceCount(params.astrologerId);
    }
    /**
     * Disconnects all devices for an astrologer.
     */
    async disconnectAllDevices(astrologerId, preloadedNow) {
        const now = preloadedNow || (await (0, db_clock_1.getDbNow)());
        await presence_repository_1.presenceRepository.disconnectAllDevices(astrologerId, now);
        await redis_presence_service_1.redisPresenceService.clearAllDevices(astrologerId);
        const prefix = `${astrologerId}:`;
        for (const key of lastDbHeartbeatWrite.keys()) {
            if (key.startsWith(prefix)) {
                lastDbHeartbeatWrite.delete(key);
            }
        }
    }
    /**
     * Returns accurate count of currently connected, non-expired device sessions.
     * Uses Redis when healthy; falls back to PostgreSQL heartbeat freshness window in degraded mode.
     */
    async getActiveDeviceCount(astrologerId) {
        if (redis_presence_service_1.redisPresenceService.isAvailable()) {
            const redisDevices = await redis_presence_service_1.redisPresenceService.getActiveDeviceIds(astrologerId);
            if (redisDevices !== null) {
                return redisDevices.length;
            }
        }
        // Controlled degraded mode: count DB connected devices whose heartbeat is still fresh
        const dbDevices = await presence_repository_1.presenceRepository.findConnectedDevices(astrologerId);
        const nowMs = (await (0, db_clock_1.getDbNow)()).getTime();
        // Allow small grace window (TTL + DB sync interval) in degraded mode so active heartbeats aren't prematurely dropped
        const maxAgeMs = presence_constants_1.PRESENCE_CONFIG.PRESENCE_TTL_MS + presence_constants_1.PRESENCE_CONFIG.DB_HEARTBEAT_SYNC_INTERVAL_MS;
        const validDevices = dbDevices.filter((d) => {
            const refTime = d.last_heartbeat_at || d.connected_at;
            return nowMs - refTime.getTime() <= maxAgeMs;
        });
        return validDevices.length;
    }
}
exports.HeartbeatService = HeartbeatService;
exports.heartbeatService = new HeartbeatService();
