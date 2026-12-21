import { logger } from '../../../common/utils/logger';
import { PRESENCE_CONFIG } from '../constants/presence.constants';
import { presenceRepository } from '../repositories/presence.repository';
import { redisPresenceService } from '../services/redis-presence.service';
import { presenceService } from '../services/presence.service';
import { getDbNow } from '../../../common/utils/db-clock';

let timer: NodeJS.Timeout | null = null;
let isRunning = false;

/**
 * Detects expired device heartbeats & expired breaks idempotently.
 * - Marks expired device sessions disconnected.
 * - Recalculates astrologer presence only if affected; never marks OFFLINE if another valid device remains active.
 * - Automatically expires breaks whose break_expires_at has passed.
 */
export async function runPresenceExpirationSweep(): Promise<{
  expiredDevices: number;
  expiredBreaks: number;
}> {
  if (isRunning) {
    return { expiredDevices: 0, expiredBreaks: 0 };
  }
  isRunning = true;

  let expiredDevices = 0;
  let expiredBreaks = 0;

  try {
    const now = await getDbNow();
    const affectedAstrologers = new Set<bigint>();
    const redisUp = redisPresenceService.isAvailable();

    // 1. Detect stale/expired device sessions
    const cutoffMs = redisUp
      ? PRESENCE_CONFIG.PRESENCE_TTL_MS
      : PRESENCE_CONFIG.PRESENCE_TTL_MS + PRESENCE_CONFIG.DB_HEARTBEAT_SYNC_INTERVAL_MS;
    const cutoffDate = new Date(now.getTime() - cutoffMs);

    const candidateSessions = await presenceRepository.findStaleDeviceSessions(cutoffDate, 200);

    for (const session of candidateSessions) {
      let shouldExpire = true;

      if (redisUp) {
        const aliveInRedis = await redisPresenceService.isDeviceAlive(
          session.astrologer_id,
          session.device_id
        );
        if (aliveInRedis === true) {
          // Heartbeat is still alive in Redis — touch DB timestamp so we don't re-scan needlessly
          await presenceRepository.touchDeviceHeartbeat(session.astrologer_id, session.device_id, now);
          shouldExpire = false;
        }
      }

      if (shouldExpire) {
        await presenceRepository.disconnectDevice(session.astrologer_id, session.device_id, now);
        await redisPresenceService.removeDevice({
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
        await presenceService.recalculateAndSync({
          astrologerId,
          changedBy: 'SYSTEM:EXPIRATION_WORKER',
          reason: 'Device session expired due to missed heartbeats'
        });
      } catch (err: any) {
        logger.error(
          { err: err?.message, astrologerId: astrologerId.toString() },
          'Failed to recalculate presence after device expiration'
        );
      }
    }

    // 2. Automatically expire scheduled breaks
    const breaksToExpire = await presenceRepository.findExpiredBreaks(now, 100);
    for (const row of breaksToExpire) {
      try {
        await presenceService.recalculateAndSync({
          astrologerId: row.astrologer_id,
          changedBy: 'SYSTEM:BREAK_EXPIRATION',
          reason: 'Scheduled break expired automatically',
          overrideIsOnBreak: false,
          overrideBreakReason: null,
          overrideBreakStartedAt: null,
          overrideBreakExpiresAt: null
        });
        expiredBreaks += 1;
      } catch (err: any) {
        logger.error(
          { err: err?.message, astrologerId: row.astrologer_id.toString() },
          'Failed to auto-expire break'
        );
      }
    }

    if (expiredDevices > 0 || expiredBreaks > 0) {
      logger.info(
        { expiredDevices, expiredBreaks },
        'Presence expiration sweep completed'
      );
    }
  } catch (err: any) {
    logger.error({ err: err?.message }, 'Error during presence expiration sweep');
  } finally {
    isRunning = false;
  }

  return { expiredDevices, expiredBreaks };
}

export function startPresenceExpirationWorker(intervalMs = 10000): void {
  if (timer) return;
  logger.info(`Starting Presence Expiration Worker (interval: ${intervalMs}ms)...`);
  timer = setInterval(() => {
    runPresenceExpirationSweep().catch((err) => {
      logger.error({ err: err?.message }, 'Presence Expiration Worker tick error');
    });
  }, intervalMs);
  timer.unref();
}

export function stopPresenceExpirationWorker(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
    logger.info('Presence Expiration Worker stopped.');
  }
}
