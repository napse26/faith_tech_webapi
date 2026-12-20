import { env } from '../../../config/env';

export const PRESENCE_STATUS = {
  ONLINE: 'ONLINE',
  OFFLINE: 'OFFLINE',
  BUSY: 'BUSY',
  ON_CHAT: 'ON_CHAT',
  ON_CALL: 'ON_CALL',
  ON_BREAK: 'ON_BREAK',
  AWAY: 'AWAY'
} as const;

export const CONNECTION_STATUS = {
  CONNECTED: 'CONNECTED',
  DISCONNECTED: 'DISCONNECTED'
} as const;

export const CONSULTATION_TYPES = {
  CHAT: 'CHAT',
  CALL: 'CALL',
  VOICE: 'VOICE',
  VIDEO: 'VIDEO',
  OTHER: 'OTHER'
} as const;

export const PRESENCE_CONFIG = {
  get HEARTBEAT_INTERVAL_MS(): number {
    return env.HEARTBEAT_INTERVAL || 15000;
  },
  get PRESENCE_TTL_MS(): number {
    return env.PRESENCE_TTL || 45000;
  },
  get PRESENCE_TTL_SECONDS(): number {
    return Math.max(10, Math.ceil((env.PRESENCE_TTL || 45000) / 1000));
  },
  get RECONCILIATION_INTERVAL_MS(): number {
    return env.PRESENCE_RECONCILIATION_INTERVAL || 30000;
  },
  // Throttle DB heartbeat writes so we do not hammer PostgreSQL on every 15s heartbeat
  DB_HEARTBEAT_SYNC_INTERVAL_MS: 60000,
  MAX_BULK_IDS: 100,
  MAX_SUBSCRIBE_IDS: 100
};

export const REDIS_KEYS = {
  presence: (astrologerId: string | bigint | number) => `astrologer:presence:${astrologerId}`,
  devices: (astrologerId: string | bigint | number) => `astrologer:devices:${astrologerId}`,
  deviceHeartbeat: (astrologerId: string | bigint | number, deviceId: string) =>
    `astrologer:device:${astrologerId}:${deviceId}`,
  session: (sessionId: string) => `astrologer:session:${sessionId}`,
  onlineSet: 'astrologer:presence:online_set'
};

export const SOCKET_ROOMS = {
  astrologer: (astrologerId: string | bigint | number) => `astrologer:${astrologerId}`,
  customer: (customerId: string | bigint | number) => `customer:${customerId}`,
  presenceWatch: (astrologerId: string | bigint | number) => `presence:astrologer:${astrologerId}`,
  publicPresence: 'presence:public',
  adminPresence: 'admin:presence'
};

export const PRESENCE_SOCKET_EVENTS = {
  // Client -> Server
  CLIENT_AVAILABILITY_CHANGED: 'astrologer:availability:changed',
  CLIENT_HEARTBEAT: 'astrologer:heartbeat',
  CLIENT_BREAK_START: 'astrologer:break:start',
  CLIENT_BREAK_END: 'astrologer:break:end',
  CLIENT_SUBSCRIBE: 'customer:presence:subscribe',
  CLIENT_UNSUBSCRIBE: 'customer:presence:unsubscribe',

  // Server -> Client
  SERVER_PRESENCE_UPDATED: 'astrologer:presence:updated',
  SERVER_AVAILABILITY_UPDATED: 'astrologer:availability:updated',
  SERVER_CONSULTATION_STARTED: 'astrologer:consultation:started',
  SERVER_CONSULTATION_ENDED: 'astrologer:consultation:ended',
  SERVER_PRESENCE_SNAPSHOT: 'astrologer:presence:snapshot',
  SERVER_PRESENCE_RECONNECTED: 'astrologer:presence:reconnected',
  SERVER_PRESENCE_ERROR: 'astrologer:presence:error'
} as const;
