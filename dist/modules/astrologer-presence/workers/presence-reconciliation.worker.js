"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runPresenceReconciliation = runPresenceReconciliation;
exports.startPresenceReconciliationWorker = startPresenceReconciliationWorker;
exports.stopPresenceReconciliationWorker = stopPresenceReconciliationWorker;
const logger_1 = require("../../../common/utils/logger");
const presence_constants_1 = require("../constants/presence.constants");
const presence_repository_1 = require("../repositories/presence.repository");
const presence_service_1 = require("../services/presence.service");
const heartbeat_service_1 = require("../services/heartbeat.service");
const redis_presence_service_1 = require("../services/redis-presence.service");
let timer = null;
let isRunning = false;
/**
 * Reconciles live presence state across Redis, PostgreSQL astrologer_presence,
 * astrologer_device_sessions, active consultations, and legacy astrologers flags.
 *
 * Runs periodically (PRESENCE_RECONCILIATION_INTERVAL), after server restart,
 * and automatically whenever Redis reconnects after an outage.
 */
async function runPresenceReconciliation() {
    if (isRunning) {
        return { checked: 0, repaired: 0 };
    }
    isRunning = true;
    let checked = 0;
    let repaired = 0;
    try {
        const nonOfflineRows = await presence_repository_1.presenceRepository.findNonOfflinePresences();
        checked = nonOfflineRows.length;
        for (const row of nonOfflineRows) {
            try {
                const activeDeviceCount = await heartbeat_service_1.heartbeatService.getActiveDeviceCount(row.astrologer_id);
                const activeConsult = await presence_repository_1.presenceRepository.findActiveConsultation(row.astrologer_id);
                const cached = await redis_presence_service_1.redisPresenceService.getPresence(row.astrologer_id);
                const consultationMismatch = (row.current_consultation_id || null) !== (activeConsult?.consultationId || null);
                const deviceConnectionMismatch = (activeDeviceCount === 0 && row.connection_status === 'CONNECTED' && row.last_heartbeat_at !== null) ||
                    (activeDeviceCount > 0 && row.connection_status === 'DISCONNECTED');
                const redisMissingOrStale = redis_presence_service_1.redisPresenceService.isAvailable() &&
                    (!cached || cached.status !== row.status);
                if (consultationMismatch || deviceConnectionMismatch || redisMissingOrStale) {
                    // If the astrologer has a real heartbeat history and 0 active devices, transition cleanly to OFFLINE.
                    // If row was seeded/legacy with last_heartbeat_at === null and no devices ever connected, keep legacy status unless consultation changed.
                    const effectiveDeviceCount = row.last_heartbeat_at === null && activeDeviceCount === 0 && row.connection_status === 'CONNECTED'
                        ? 1
                        : activeDeviceCount;
                    const { statusChanged } = await presence_service_1.presenceService.recalculateAndSync({
                        astrologerId: row.astrologer_id,
                        changedBy: 'SYSTEM:RECONCILIATION_WORKER',
                        reason: 'Periodic Redis/PostgreSQL presence reconciliation',
                        overrideActiveDeviceCount: effectiveDeviceCount,
                        overrideConsultationId: activeConsult?.consultationId ?? null,
                        overrideConsultationType: activeConsult?.consultationType ?? null
                    });
                    if (statusChanged || redisMissingOrStale) {
                        repaired += 1;
                    }
                }
            }
            catch (rowErr) {
                logger_1.logger.error({ err: rowErr?.message, astrologerId: row.astrologer_id.toString() }, 'Failed to reconcile astrologer presence row');
            }
        }
        if (repaired > 0) {
            logger_1.logger.info({ checked, repaired }, 'Presence reconciliation repaired inconsistencies');
        }
    }
    catch (err) {
        logger_1.logger.error({ err: err?.message }, 'Error during presence reconciliation');
    }
    finally {
        isRunning = false;
    }
    return { checked, repaired };
}
function startPresenceReconciliationWorker(intervalMs = presence_constants_1.PRESENCE_CONFIG.RECONCILIATION_INTERVAL_MS) {
    if (timer)
        return;
    logger_1.logger.info(`Starting Presence Reconciliation Worker (interval: ${intervalMs}ms)...`);
    // Run an initial reconciliation pass shortly after startup to recover after server restarts
    setTimeout(() => {
        runPresenceReconciliation().catch((err) => {
            logger_1.logger.error({ err: err?.message }, 'Initial startup presence reconciliation failed');
        });
    }, 5000).unref();
    timer = setInterval(() => {
        runPresenceReconciliation().catch((err) => {
            logger_1.logger.error({ err: err?.message }, 'Presence Reconciliation Worker tick error');
        });
    }, intervalMs);
    timer.unref();
}
function stopPresenceReconciliationWorker() {
    if (timer) {
        clearInterval(timer);
        timer = null;
        logger_1.logger.info('Presence Reconciliation Worker stopped.');
    }
}
