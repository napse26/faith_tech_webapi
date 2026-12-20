"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PRESENCE_SOCKET_EVENTS = exports.SOCKET_ROOMS = exports.REDIS_KEYS = exports.PRESENCE_CONFIG = exports.CONSULTATION_TYPES = exports.CONNECTION_STATUS = exports.PRESENCE_STATUS = void 0;
const env_1 = require("../../../config/env");
exports.PRESENCE_STATUS = {
    ONLINE: 'ONLINE',
    OFFLINE: 'OFFLINE',
    BUSY: 'BUSY',
    ON_CHAT: 'ON_CHAT',
    ON_CALL: 'ON_CALL',
    ON_BREAK: 'ON_BREAK',
    AWAY: 'AWAY'
};
exports.CONNECTION_STATUS = {
    CONNECTED: 'CONNECTED',
    DISCONNECTED: 'DISCONNECTED'
};
exports.CONSULTATION_TYPES = {
    CHAT: 'CHAT',
    CALL: 'CALL',
    VOICE: 'VOICE',
    VIDEO: 'VIDEO',
    OTHER: 'OTHER'
};
exports.PRESENCE_CONFIG = {
    get HEARTBEAT_INTERVAL_MS() {
        return env_1.env.HEARTBEAT_INTERVAL || 15000;
    },
    get PRESENCE_TTL_MS() {
        return env_1.env.PRESENCE_TTL || 45000;
    },
    get PRESENCE_TTL_SECONDS() {
        return Math.max(10, Math.ceil((env_1.env.PRESENCE_TTL || 45000) / 1000));
    },
    get RECONCILIATION_INTERVAL_MS() {
        return env_1.env.PRESENCE_RECONCILIATION_INTERVAL || 30000;
    },
    // Throttle DB heartbeat writes so we do not hammer PostgreSQL on every 15s heartbeat
    DB_HEARTBEAT_SYNC_INTERVAL_MS: 60000,
    MAX_BULK_IDS: 100,
    MAX_SUBSCRIBE_IDS: 100
};
exports.REDIS_KEYS = {
    presence: (astrologerId) => `astrologer:presence:${astrologerId}`,
    devices: (astrologerId) => `astrologer:devices:${astrologerId}`,
    deviceHeartbeat: (astrologerId, deviceId) => `astrologer:device:${astrologerId}:${deviceId}`,
    session: (sessionId) => `astrologer:session:${sessionId}`,
    onlineSet: 'astrologer:presence:online_set'
};
exports.SOCKET_ROOMS = {
    astrologer: (astrologerId) => `astrologer:${astrologerId}`,
    customer: (customerId) => `customer:${customerId}`,
    presenceWatch: (astrologerId) => `presence:astrologer:${astrologerId}`,
    publicPresence: 'presence:public',
    adminPresence: 'admin:presence'
};
exports.PRESENCE_SOCKET_EVENTS = {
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
};
