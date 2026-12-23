import { BadRequestError, ForbiddenError } from '../../../common/errors/app-error';
import { PRESENCE_CONFIG } from '../constants/presence.constants';
import { presenceRepository } from '../repositories/presence.repository';
import { redisPresenceService } from './redis-presence.service';
import { logger } from '../../../common/utils/logger';
import { getDbNow } from '../../../common/utils/db-clock';

// In-memory throttle map to avoid writing every 15s heartbeat to PostgreSQL
const lastDbHeartbeatWrite = new Map<string, number>();

export class HeartbeatService {
  /**
   * Registers or refreshes an astrologer device session in both Redis and PostgreSQL.
   */
  async registerSession(params: {
    astrologerId: bigint;
    deviceId: string;
    socketSessionId?: string | null;
    now?: Date;
  }) {
    const now = params.now || (await getDbNow());
    const session = await presenceRepository.upsertConnectedDevice({
      astrologerId: params.astrologerId,
      deviceId: params.deviceId,
      socketSessionId: params.socketSessionId,
      now
    });

    await redisPresenceService.registerDeviceHeartbeat({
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
  async recordHeartbeat(params: {
    astrologerId: bigint;
    deviceId: string;
    socketSessionId?: string | null;
  }): Promise<{
    deviceId: string;
    lastHeartbeatAt: string;
    ttlMs: number;
    storage: 'REDIS' | 'DEGRADED_POSTGRES';
  }> {
    const now = await getDbNow();
    const deviceKey = `${params.astrologerId}:${params.deviceId}`;

    // Verify device session exists and belongs to this astrologer
    const dbSession = await presenceRepository.findDeviceSession(params.astrologerId, params.deviceId);
    if (!dbSession) {
      throw new ForbiddenError(
        'Device session not registered for this astrologer. Please go online first.',
        'INVALID_DEVICE_SESSION'
      );
    }

    if (!dbSession.is_connected) {
      throw new BadRequestError(
        'Device session has expired or been disconnected. Please reconnect or go online.',
        'EXPIRED_DEVICE_SESSION'
      );
    }

    // Check if the session has already exceeded TTL in DB when Redis is down
    const redisAvailable = redisPresenceService.isAvailable();
    if (!redisAvailable && dbSession.last_heartbeat_at) {
      const ageMs = now.getTime() - dbSession.last_heartbeat_at.getTime();
      if (ageMs > PRESENCE_CONFIG.PRESENCE_TTL_MS * 2) {
        await presenceRepository.disconnectDevice(params.astrologerId, params.deviceId, now);
        throw new BadRequestError(
          'Device session expired due to missed heartbeats. Please go online again.',
          'EXPIRED_DEVICE_SESSION'
        );
      }
    }

    let storage: 'REDIS' | 'DEGRADED_POSTGRES' = 'DEGRADED_POSTGRES';
    if (redisAvailable) {
      const ok = await redisPresenceService.registerDeviceHeartbeat({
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
    const shouldWriteDb =
      storage === 'DEGRADED_POSTGRES' ||
      now.getTime() - lastWriteMs >= PRESENCE_CONFIG.DB_HEARTBEAT_SYNC_INTERVAL_MS;

    if (shouldWriteDb) {
      await presenceRepository.touchDeviceHeartbeat(params.astrologerId, params.deviceId, now);
      lastDbHeartbeatWrite.set(deviceKey, now.getTime());
    }

    logger.debug(
      { astrologerId: params.astrologerId.toString(), deviceId: params.deviceId, storage, shouldWriteDb },
      'Heartbeat recorded'
    );

    return {
      deviceId: params.deviceId,
      lastHeartbeatAt: now.toISOString(),
      ttlMs: PRESENCE_CONFIG.PRESENCE_TTL_MS,
      storage
    };
  }

  /**
   * Disconnects a single device session and returns the count of remaining active devices.
   */
  async disconnectDevice(params: {
    astrologerId: bigint;
    deviceId: string;
    socketSessionId?: string | null;
  }): Promise<number> {
    const now = await getDbNow();
    await presenceRepository.disconnectDevice(params.astrologerId, params.deviceId, now);
    await redisPresenceService.removeDevice({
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
  async disconnectAllDevices(astrologerId: bigint, preloadedNow?: Date): Promise<void> {
    const now = preloadedNow || (await getDbNow());
    await presenceRepository.disconnectAllDevices(astrologerId, now);
    await redisPresenceService.clearAllDevices(astrologerId);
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
  async getActiveDeviceCount(astrologerId: bigint): Promise<number> {
    if (redisPresenceService.isAvailable()) {
      const redisDevices = await redisPresenceService.getActiveDeviceIds(astrologerId);
      if (redisDevices !== null) {
        return redisDevices.length;
      }
    }

    // Controlled degraded mode: count DB connected devices whose heartbeat is still fresh
    const dbDevices = await presenceRepository.findConnectedDevices(astrologerId);
    const nowMs = (await getDbNow()).getTime();
    // Allow small grace window (TTL + DB sync interval) in degraded mode so active heartbeats aren't prematurely dropped
    const maxAgeMs = PRESENCE_CONFIG.PRESENCE_TTL_MS + PRESENCE_CONFIG.DB_HEARTBEAT_SYNC_INTERVAL_MS;
    const validDevices = dbDevices.filter((d) => {
      const refTime = d.last_heartbeat_at || d.connected_at;
      return nowMs - refTime.getTime() <= maxAgeMs;
    });
    return validDevices.length;
  }
}

export const heartbeatService = new HeartbeatService();
