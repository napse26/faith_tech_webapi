"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runPresenceExpirationSweep = runPresenceExpirationSweep;
exports.startPresenceExpirationWorker = startPresenceExpirationWorker;
exports.stopPresenceExpirationWorker = stopPresenceExpirationWorker;
const logger_1 = require("../../../common/utils/logger");
const presence_constants_1 = require("../constants/presence.constants");
const presence_repository_1 = require("../repositories/presence.repository");
const redis_presence_service_1 = require("../services/redis-presence.service");
const presence_service_1 = require("../services/presence.service");
const db_clock_1 = require("../../../common/utils/db-clock");
let timer = null;
let isRunning = false;
/**
 * Detects expired device heartbeats & expired breaks idempotently.
 * - Marks expired device sessions disconnected.
 * - Recalculates astrologer presence only if affected; never marks OFFLINE if another valid device remains active.
 * - Automatically expires breaks whose break_expires_at has passed.
 */
async function runPresenceExpirationSweep() {
    if (isRunning) {
        return { expiredDevices: 0, expiredBreaks: 0 };
    }
    isRunning = true;
    let expiredDevices = 0;
    let expiredBreaks = 0;
    try {
        const now = await (0, db_clock_1.getDbNow)();
        const affectedAstrologers = new Set();
        const redisUp = redis_presence_service_1.redisPresenceService.isAvailable();
        // 1. Detect stale/expired device sessions
        const cutoffMs = redisUp
            ? presence_constants_1.PRESENCE_CONFIG.PRESENCE_TTL_MS
            : presence_constants_1.PRESENCE_CONFIG.PRESENCE_TTL_MS + presence_constants_1.PRESENCE_CONFIG.DB_HEARTBEAT_SYNC_INTERVAL_MS;
        const cutoffDate = new Date(now.getTime() - cutoffMs);
        const candidateSessions = await presence_repository_1.presenceRepository.findStaleDeviceSessions(cutoffDate, 200);
        for (const session of candidateSessions) {
            let shouldExpire = true;
            if (redisUp) {
                const aliveInRedis = await redis_presence_service_1.redisPresenceService.isDeviceAlive(session.astrologer_id, session.device_id);
                if (aliveInRedis === true) {
                    // Heartbeat is still alive in Redis — touch DB timestamp so we don't re-scan needlessly
                    await presence_repository_1.presenceRepository.touchDeviceHeartbeat(session.astrologer_id, session.device_id, now);
                    shouldExpire = false;
                }
            }
            if (shouldExpire) {
                await presence_repository_1.presenceRepository.disconnectDevice(session.astrologer_id, session.device_id, now);
                await redis_presence_service_1.redisPresenceService.removeDevice({
                    astrologerId: session.astrologer_id,
                    deviceId: session.device_id,
                    socketSessionId: session.socket_session_id
                });
                affectedAstrologers.add(session.astrologer_id);
                expiredDevices += 1;
            }
        }
        // Recalculate each affected astrologer once (idempotent; skips duplicate logs/broadcasts if unchanged)
        for (const astrologerId of affectedAstrologers) {
            try {
                await presence_service_1.presenceService.recalculateAndSync({
                    astrologerId,
                    changedBy: 'SYSTEM:EXPIRATION_WORKER',
                    reason: 'Device session expired due to missed heartbeats'
                });
            }
            catch (err) {
                logger_1.logger.error({ err: err?.message, astrologerId: astrologerId.toString() }, 'Failed to recalculate presence after device expiration');
            }
        }
        // 2. Automatically expire scheduled breaks
        const breaksToExpire = await presence_repository_1.presenceRepository.findExpiredBreaks(now, 100);
        for (const row of breaksToExpire) {
            try {
                await presence_service_1.presenceService.recalculateAndSync({
                    astrologerId: row.astrologer_id,
                    changedBy: 'SYSTEM:BREAK_EXPIRATION',
                    reason: 'Scheduled break expired automatically',
                    overrideIsOnBreak: false,
                    overrideBreakReason: null,
                    overrideBreakStartedAt: null,
                    overrideBreakExpiresAt: null
                });
                expiredBreaks += 1;
            }
            catch (err) {
                logger_1.logger.error({ err: err?.message, astrologerId: row.astrologer_id.toString() }, 'Failed to auto-expire break');
            }
        }
        if (expiredDevices > 0 || expiredBreaks > 0) {
            logger_1.logger.info({ expiredDevices, expiredBreaks }, 'Presence expiration sweep completed');
        }
    }
    catch (err) {
        logger_1.logger.error({ err: err?.message }, 'Error during presence expiration sweep');
    }
    finally {
        isRunning = false;
    }
    return { expiredDevices, expiredBreaks };
}
function startPresenceExpirationWorker(intervalMs = 10000) {
    if (timer)
        return;
    logger_1.logger.info(`Starting Presence Expiration Worker (interval: ${intervalMs}ms)...`);
    timer = setInterval(() => {
        runPresenceExpirationSweep().catch((err) => {
            logger_1.logger.error({ err: err?.message }, 'Presence Expiration Worker tick error');
        });
    }, intervalMs);
    timer.unref();
}
function stopPresenceExpirationWorker() {
    if (timer) {
        clearInterval(timer);
        timer = null;
        logger_1.logger.info('Presence Expiration Worker stopped.');
    }
}
