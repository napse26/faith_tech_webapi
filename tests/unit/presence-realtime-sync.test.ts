import { presenceService } from '../../src/modules/astrologer-presence/services/presence.service';
import { presenceEventsEmitter } from '../../src/modules/astrologer-presence/sockets/presence.events';
import { SOCKET_ROOMS, PRESENCE_SOCKET_EVENTS } from '../../src/modules/astrologer-presence/constants/presence.constants';
import { presenceRepository } from '../../src/modules/astrologer-presence/repositories/presence.repository';
import { redisPresenceService } from '../../src/modules/astrologer-presence/services/redis-presence.service';
import { heartbeatService } from '../../src/modules/astrologer-presence/services/heartbeat.service';
import { appCache } from '../../src/common/utils/cache';
import { getSocketIO } from '../../src/realtime/socket';

jest.mock('../../src/config/database', () => ({
  prisma: {
    astrologers: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    $queryRaw: jest.fn(async () => [{ now: new Date() }]),
  },
}));

jest.mock('../../src/realtime/socket', () => ({
  getSocketIO: jest.fn(),
}));

describe('Centralized Real-Time Astrologer Presence Sync', () => {
  const emitted: Array<{ room: string; event: string; payload: any }> = [];
  const mockIo = {
    to: jest.fn((room: string) => ({
      emit: jest.fn((event: string, payload: any) => {
        emitted.push({ room, event, payload });
      }),
    })),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    emitted.length = 0;
    (getSocketIO as jest.Mock).mockReturnValue(mockIo);
    presenceEventsEmitter.resetBroadcastCache();
  });

  it('never falsely reports astrologer ONLINE when Redis cache says ONLINE but 0 active devices exist', async () => {
    jest.spyOn(redisPresenceService, 'getPresenceBulk').mockResolvedValueOnce(
      new Map([
        [
          '10',
          {
            astrologerId: '10',
            status: 'ONLINE',
            connectionStatus: 'CONNECTED',
            isAvailable: true,
            isOnBreak: false,
            breakReason: null,
            breakExpiresAt: null,
            currentConsultationId: null,
            currentConsultationType: null,
            lastHeartbeatAt: new Date(Date.now() - 120_000).toISOString(),
            lastOnlineAt: new Date(Date.now() - 300_000).toISOString(),
            lastOfflineAt: null,
            activeDeviceCount: 1,
            updatedAt: new Date().toISOString(),
          },
        ],
      ])
    );
    jest.spyOn(redisPresenceService, 'getActiveDeviceIds').mockResolvedValueOnce([]);
    jest.spyOn(presenceRepository, 'findApprovedAstrologersWithPresence').mockResolvedValueOnce([]);

    const res = await presenceService.getBulkAstrologerPresence([BigInt(10)]);
    expect(res).toHaveLength(1);
    expect(res[0].status).toBe('OFFLINE');
    expect(res[0].isAvailable).toBe(false);
    expect(res[0].canAcceptChat).toBe(false);
  });

  it('never falsely reports astrologer ONLINE from DB when astrologer_presence is missing or heartbeat is stale', async () => {
    jest.spyOn(redisPresenceService, 'isAvailable').mockReturnValue(false);
    jest.spyOn(redisPresenceService, 'getPresenceBulk').mockResolvedValueOnce(new Map());
    jest.spyOn(presenceRepository, 'findApprovedAstrologersWithPresence').mockResolvedValueOnce([
      {
        astrologer_id: BigInt(1),
        is_online: true, // stale legacy column
        is_busy: false,
        updated_on: new Date(),
        astrologer_presence: null,
      },
      {
        astrologer_id: BigInt(2),
        is_online: true,
        is_busy: false,
        updated_on: new Date(),
        astrologer_presence: {
          astrologer_id: BigInt(2),
          status: 'ONLINE',
          connection_status: 'CONNECTED',
          is_available: true,
          is_on_break: false,
          break_reason: null,
          break_started_at: null,
          break_expires_at: null,
          last_heartbeat_at: new Date(Date.now() - 10 * 60 * 1000), // 10 mins stale
          last_online_at: new Date(Date.now() - 20 * 60 * 1000),
          last_offline_at: null,
          current_consultation_id: null,
          current_consultation_type: null,
          updated_at: new Date(),
        },
      },
      {
        astrologer_id: BigInt(334),
        is_online: true,
        is_busy: false,
        updated_on: new Date(),
        astrologer_presence: {
          astrologer_id: BigInt(334),
          status: 'ONLINE',
          connection_status: 'CONNECTED',
          is_available: true,
          is_on_break: false,
          break_reason: null,
          break_started_at: null,
          break_expires_at: null,
          last_heartbeat_at: new Date(Date.now() - 5_000), // 5s fresh
          last_online_at: new Date(Date.now() - 60_000),
          last_offline_at: null,
          current_consultation_id: null,
          current_consultation_type: null,
          updated_at: new Date(),
        },
      },
    ] as any);

    const res = await presenceService.getBulkAstrologerPresence([BigInt(1), BigInt(2), BigInt(334)]);
    const byId = new Map(res.map((r) => [r.astrologerId, r]));

    expect(byId.get(1)?.status).toBe('OFFLINE');
    expect(byId.get(2)?.status).toBe('OFFLINE');
    expect(byId.get(334)?.status).toBe('ONLINE');
    expect(byId.get(334)?.isAvailable).toBe(true);
  });

  it('recalculateAndSync broadcasts to presence:public and invalidates astrologers:public:* cache immediately on change', async () => {
    const invalidateSpy = jest.spyOn(appCache, 'invalidatePrefix').mockResolvedValue(undefined);
    jest.spyOn(presenceRepository, 'getOrCreatePresence').mockResolvedValueOnce({
      astrologer_id: BigInt(334),
      status: 'OFFLINE',
      connection_status: 'DISCONNECTED',
      is_available: false,
      is_on_break: false,
      break_reason: null,
      break_started_at: null,
      break_expires_at: null,
      last_heartbeat_at: null,
      last_online_at: null,
      last_offline_at: null,
      current_consultation_id: null,
      current_consultation_type: null,
      updated_at: new Date(),
    } as any);
    jest.spyOn(presenceRepository, 'findActiveConsultation').mockResolvedValueOnce(null);
    jest.spyOn(heartbeatService, 'getActiveDeviceCount').mockResolvedValueOnce(1);
    jest.spyOn(presenceRepository, 'persistPresenceTransition').mockResolvedValueOnce({
      updated: {
        astrologer_id: BigInt(334),
        status: 'ONLINE',
        connection_status: 'CONNECTED',
        is_available: true,
        is_on_break: false,
        break_reason: null,
        break_started_at: null,
        break_expires_at: null,
        last_heartbeat_at: new Date(),
        last_online_at: new Date(),
        last_offline_at: null,
        current_consultation_id: null,
        current_consultation_type: null,
        updated_at: new Date(),
      } as any,
      statusChanged: true,
    });
    jest.spyOn(redisPresenceService, 'setPresence').mockResolvedValueOnce(true);

    const { presence, statusChanged } = await presenceService.recalculateAndSync({
      astrologerId: BigInt(334),
      changedBy: 'ASTROLOGER:999',
      reason: 'Astrologer went online',
      overrideIsAvailable: true,
      overrideActiveDeviceCount: 1,
      touchHeartbeat: true,
    });

    expect(statusChanged).toBe(true);
    expect(presence.status).toBe('ONLINE');
    expect(invalidateSpy).toHaveBeenCalledWith('astrologers:public:');
    expect(
      emitted.some(
        (e) =>
          e.room === SOCKET_ROOMS.publicPresence &&
          e.event === PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_UPDATED &&
          e.payload.astrologerId === 334 &&
          e.payload.status === 'ONLINE' &&
          e.payload.isOnline === true &&
          e.payload.isBusy === false
      )
    ).toBe(true);
  });
});
