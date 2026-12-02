import { logger } from '../../../common/utils/logger';
import { PRESENCE_CONFIG } from '../constants/presence.constants';
import { presenceRepository } from '../repositories/presence.repository';
import { presenceService } from '../services/presence.service';
import { heartbeatService } from '../services/heartbeat.service';
import { redisPresenceService } from '../services/redis-presence.service';

let timer: NodeJS.Timeout | null = null;
let isRunning = false;

/**
 * Reconciles live presence state across Redis, PostgreSQL astrologer_presence,
 * astrologer_device_sessions, active consultations, and legacy astrologers flags.
 *
 * Runs periodically (PRESENCE_RECONCILIATION_INTERVAL), after server restart,
 * and automatically whenever Redis reconnects after an outage.
 */
export async function runPresenceReconciliation(): Promise<{
  checked: number;
  repaired: number;
}> {
  if (isRunning) {
    return { checked: 0, repaired: 0 };
  }
  isRunning = true;

  let checked = 0;
  let repaired = 0;

  try {
    const nonOfflineRows = await presenceRepository.findNonOfflinePresences();
    checked = nonOfflineRows.length;

    for (const row of nonOfflineRows) {
      try {
        const activeDeviceCount = await heartbeatService.getActiveDeviceCount(row.astrologer_id);
        const activeConsult = await presenceRepository.findActiveConsultation(row.astrologer_id);
        const cached = await redisPresenceService.getPresence(row.astrologer_id);

        const consultationMismatch =
          (row.current_consultation_id || null) !== (activeConsult?.consultationId || null);

        const deviceConnectionMismatch =
          (activeDeviceCount === 0 && row.connection_status === 'CONNECTED' && row.last_heartbeat_at !== null) ||
          (activeDeviceCount > 0 && row.connection_status === 'DISCONNECTED');

        const redisMissingOrStale =
          redisPresenceService.isAvailable() &&
          (!cached || cached.status !== row.status);

        if (consultationMismatch || deviceConnectionMismatch || redisMissingOrStale) {
          // If the astrologer has a real heartbeat history and 0 active devices, transition cleanly to OFFLINE.
          // If row was seeded/legacy with last_heartbeat_at === null and no devices ever connected, keep legacy status unless consultation changed.
          const effectiveDeviceCount =
            row.last_heartbeat_at === null && activeDeviceCount === 0 && row.connection_status === 'CONNECTED'
              ? 1
              : activeDeviceCount;

          const { statusChanged } = await presenceService.recalculateAndSync({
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
      } catch (rowErr: any) {
        logger.error(
          { err: rowErr?.message, astrologerId: row.astrologer_id.toString() },
          'Failed to reconcile astrologer presence row'
        );
      }
    }

    if (repaired > 0) {
      logger.info({ checked, repaired }, 'Presence reconciliation repaired inconsistencies');
    }
  } catch (err: any) {
    logger.error({ err: err?.message }, 'Error during presence reconciliation');
  } finally {
    isRunning = false;
  }

  return { checked, repaired };
}

export function startPresenceReconciliationWorker(
  intervalMs = PRESENCE_CONFIG.RECONCILIATION_INTERVAL_MS
): void {
  if (timer) return;
  logger.info(`Starting Presence Reconciliation Worker (interval: ${intervalMs}ms)...`);

  // Run an initial reconciliation pass shortly after startup to recover after server restarts
  setTimeout(() => {
    runPresenceReconciliation().catch((err) => {
      logger.error({ err: err?.message }, 'Initial startup presence reconciliation failed');
    });
  }, 5000).unref();

  timer = setInterval(() => {
    runPresenceReconciliation().catch((err) => {
      logger.error({ err: err?.message }, 'Presence Reconciliation Worker tick error');
    });
  }, intervalMs);
  timer.unref();
}

export function stopPresenceReconciliationWorker(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
    logger.info('Presence Reconciliation Worker stopped.');
  }
}
