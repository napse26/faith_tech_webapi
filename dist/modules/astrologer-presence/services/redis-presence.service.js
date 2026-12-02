"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.redisPresenceService = exports.RedisPresenceService = void 0;
const redis_1 = require("../../../config/redis");
const presence_constants_1 = require("../constants/presence.constants");
const logger_1 = require("../../../common/utils/logger");
/**
 * Manages ephemeral live presence state, device heartbeats, and session mappings in Redis.
 *
 * Design guarantees:
 * - Atomic multi/exec pipelines for multi-key mutations.
 * - Per-device TTL keys (`astrologer:device:{astrologerId}:{deviceId}`) so each device expires independently.
 * - Batched MGET / pipeline lookups for bulk presence queries (zero N+1 Redis round trips).
 * - Controlled degraded mode: if Redis is unavailable, every method safely returns null/fallback
 *   without crashing Node.js, and callers fall back to PostgreSQL + heartbeat staleness checks.
 */
class RedisPresenceService {
    isAvailable() {
        return (0, redis_1.isRedisAvailable)();
    }
    /**
     * Atomically registers/refreshes a device heartbeat and updates the astrologer's device set & session mapping.
     */
    async registerDeviceHeartbeat(params) {
        const client = (0, redis_1.getRedisClient)();
        if (!client)
            return false;
        const astroId = params.astrologerId.toString();
        const ttlSeconds = presence_constants_1.PRESENCE_CONFIG.PRESENCE_TTL_SECONDS;
        const nowIso = (params.timestamp || new Date()).toISOString();
        const deviceKey = presence_constants_1.REDIS_KEYS.deviceHeartbeat(astroId, params.deviceId);
        const devicesSetKey = presence_constants_1.REDIS_KEYS.devices(astroId);
        try {
            const multi = client.multi();
            multi.set(deviceKey, JSON.stringify({
                astrologerId: astroId,
                deviceId: params.deviceId,
                socketSessionId: params.socketSessionId || null,
                lastHeartbeatAt: nowIso
            }), 'EX', ttlSeconds);
            multi.sadd(devicesSetKey, params.deviceId);
            multi.expire(devicesSetKey, ttlSeconds * 2);
            if (params.socketSessionId) {
                const sessionKey = presence_constants_1.REDIS_KEYS.session(params.socketSessionId);
                multi.set(sessionKey, JSON.stringify({
                    astrologerId: astroId,
                    deviceId: params.deviceId,
                    connectedAt: nowIso
                }), 'EX', ttlSeconds * 2);
            }
            await multi.exec();
            return true;
        }
        catch (err) {
            logger_1.logger.warn({ err: err?.message, astrologerId: astroId }, 'Redis registerDeviceHeartbeat failed');
            return false;
        }
    }
    /**
     * Removes a single device session from Redis and returns remaining active device IDs.
     */
    async removeDevice(params) {
        const client = (0, redis_1.getRedisClient)();
        if (!client)
            return null;
        const astroId = params.astrologerId.toString();
        const deviceKey = presence_constants_1.REDIS_KEYS.deviceHeartbeat(astroId, params.deviceId);
        const devicesSetKey = presence_constants_1.REDIS_KEYS.devices(astroId);
        try {
            const multi = client.multi();
            multi.del(deviceKey);
            multi.srem(devicesSetKey, params.deviceId);
            if (params.socketSessionId) {
                multi.del(presence_constants_1.REDIS_KEYS.session(params.socketSessionId));
            }
            await multi.exec();
            return await this.getActiveDeviceIds(astroId);
        }
        catch (err) {
            logger_1.logger.warn({ err: err?.message, astrologerId: astroId }, 'Redis removeDevice failed');
            return null;
        }
    }
    /**
     * Removes all devices for an astrologer (e.g., explicit logout / admin force offline).
     */
    async clearAllDevices(astrologerId) {
        const client = (0, redis_1.getRedisClient)();
        if (!client)
            return;
        const astroId = astrologerId.toString();
        const devicesSetKey = presence_constants_1.REDIS_KEYS.devices(astroId);
        try {
            const deviceIds = await client.smembers(devicesSetKey);
            const multi = client.multi();
            for (const devId of deviceIds) {
                multi.del(presence_constants_1.REDIS_KEYS.deviceHeartbeat(astroId, devId));
            }
            multi.del(devicesSetKey);
            await multi.exec();
        }
        catch (err) {
            logger_1.logger.warn({ err: err?.message, astrologerId: astroId }, 'Redis clearAllDevices failed');
        }
    }
    /**
     * Returns only currently non-expired device IDs for an astrologer, pruning stale members from the set.
     */
    async getActiveDeviceIds(astrologerId) {
        const client = (0, redis_1.getRedisClient)();
        if (!client)
            return null;
        const astroId = astrologerId.toString();
        const devicesSetKey = presence_constants_1.REDIS_KEYS.devices(astroId);
        try {
            const members = await client.smembers(devicesSetKey);
            if (members.length === 0) {
                return [];
            }
            const keys = members.map((d) => presence_constants_1.REDIS_KEYS.deviceHeartbeat(astroId, d));
            const values = await client.mget(...keys);
            const active = [];
            const expired = [];
            members.forEach((devId, idx) => {
                if (values[idx]) {
                    active.push(devId);
                }
                else {
                    expired.push(devId);
                }
            });
            if (expired.length > 0) {
                await client.srem(devicesSetKey, ...expired);
            }
            return active;
        }
        catch (err) {
            logger_1.logger.warn({ err: err?.message, astrologerId: astroId }, 'Redis getActiveDeviceIds failed');
            return null;
        }
    }
    /**
     * Checks if a specific device has a live, unexpired heartbeat key in Redis.
     */
    async isDeviceAlive(astrologerId, deviceId) {
        const client = (0, redis_1.getRedisClient)();
        if (!client)
            return null;
        try {
            const exists = await client.exists(presence_constants_1.REDIS_KEYS.deviceHeartbeat(astrologerId, deviceId));
            return exists === 1;
        }
        catch {
            return null;
        }
    }
    /**
     * Stores the calculated presence snapshot for fast customer reads.
     */
    async setPresence(record) {
        const client = (0, redis_1.getRedisClient)();
        if (!client)
            return false;
        const presenceKey = presence_constants_1.REDIS_KEYS.presence(record.astrologerId);
        const ttlSeconds = record.status === 'OFFLINE'
            ? presence_constants_1.PRESENCE_CONFIG.PRESENCE_TTL_SECONDS * 4
            : presence_constants_1.PRESENCE_CONFIG.PRESENCE_TTL_SECONDS * 2;
        try {
            const multi = client.multi();
            multi.set(presenceKey, JSON.stringify(record), 'EX', ttlSeconds);
            if (record.status === 'ONLINE') {
                multi.sadd(presence_constants_1.REDIS_KEYS.onlineSet, record.astrologerId);
            }
            else {
                multi.srem(presence_constants_1.REDIS_KEYS.onlineSet, record.astrologerId);
            }
            await multi.exec();
            return true;
        }
        catch (err) {
            logger_1.logger.warn({ err: err?.message, astrologerId: record.astrologerId }, 'Redis setPresence failed');
            return false;
        }
    }
    /**
     * Fetches a single astrologer's live presence record from Redis.
     */
    async getPresence(astrologerId) {
        const client = (0, redis_1.getRedisClient)();
        if (!client)
            return null;
        try {
            const raw = await client.get(presence_constants_1.REDIS_KEYS.presence(astrologerId));
            if (!raw)
                return null;
            return JSON.parse(raw);
        }
        catch (err) {
            logger_1.logger.warn({ err: err?.message, astrologerId: astrologerId.toString() }, 'Redis getPresence failed');
            return null;
        }
    }
    /**
     * Batched bulk presence lookup using a single Redis MGET (avoids N+1 queries).
     */
    async getPresenceBulk(astrologerIds) {
        const result = new Map();
        const client = (0, redis_1.getRedisClient)();
        if (!client || astrologerIds.length === 0)
            return result;
        try {
            const strIds = astrologerIds.map((id) => id.toString());
            const keys = strIds.map((id) => presence_constants_1.REDIS_KEYS.presence(id));
            const values = await client.mget(...keys);
            values.forEach((raw, idx) => {
                if (raw) {
                    try {
                        result.set(strIds[idx], JSON.parse(raw));
                    }
                    catch {
                        // ignore corrupted json
                    }
                }
            });
        }
        catch (err) {
            logger_1.logger.warn({ err: err?.message }, 'Redis getPresenceBulk failed');
        }
        return result;
    }
    /**
     * Looks up session metadata by Socket.IO session ID.
     */
    async getSessionBySocketId(socketSessionId) {
        const client = (0, redis_1.getRedisClient)();
        if (!client)
            return null;
        try {
            const raw = await client.get(presence_constants_1.REDIS_KEYS.session(socketSessionId));
            if (!raw)
                return null;
            return JSON.parse(raw);
        }
        catch {
            return null;
        }
    }
}
exports.RedisPresenceService = RedisPresenceService;
exports.redisPresenceService = new RedisPresenceService();
