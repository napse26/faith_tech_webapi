"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.initRedis = initRedis;
exports.getRedisClient = getRedisClient;
exports.isRedisAvailable = isRedisAvailable;
exports.createRedisPubSubClients = createRedisPubSubClients;
exports.onRedisReconnect = onRedisReconnect;
exports.disconnectRedis = disconnectRedis;
exports.__setRedisClientForTest = __setRedisClientForTest;
const ioredis_1 = __importDefault(require("ioredis"));
const env_1 = require("./env");
const logger_1 = require("../common/utils/logger");
let primaryClient = null;
let redisAvailable = false;
let initialized = false;
let lastErrorLoggedAt = 0;
const reconnectListeners = [];
function buildRedisOptions() {
    const options = {
        lazyConnect: true,
        maxRetriesPerRequest: 2,
        enableReadyCheck: true,
        connectTimeout: 5000,
        retryStrategy(times) {
            // Controlled exponential backoff up to 15s, never crash process
            const delay = Math.min(times * 500, 15000);
            return delay;
        }
    };
    if (env_1.env.REDIS_PASSWORD && env_1.env.REDIS_PASSWORD.trim().length > 0) {
        options.password = env_1.env.REDIS_PASSWORD.trim();
    }
    if (env_1.env.REDIS_URL && env_1.env.REDIS_URL.startsWith('rediss://')) {
        options.tls = { rejectUnauthorized: false };
    }
    return options;
}
/**
 * Initializes the shared Redis client.
 * Never throws or crashes Node.js if Redis is unavailable — enters controlled degraded mode.
 */
async function initRedis() {
    if (initialized) {
        return primaryClient;
    }
    initialized = true;
    const redisUrl = env_1.env.REDIS_URL?.trim();
    if (!redisUrl) {
        logger_1.logger.warn('REDIS_URL not configured — Presence system running in controlled PostgreSQL degraded mode.');
        redisAvailable = false;
        return null;
    }
    try {
        const client = new ioredis_1.default(redisUrl, buildRedisOptions());
        primaryClient = client;
        client.on('ready', () => {
            const wasDown = !redisAvailable;
            redisAvailable = true;
            logger_1.logger.info('Redis connection is READY.');
            if (wasDown) {
                for (const listener of reconnectListeners) {
                    Promise.resolve(listener()).catch((err) => {
                        logger_1.logger.error({ err }, 'Error running Redis reconnect reconciliation listener');
                    });
                }
            }
        });
        client.on('close', () => {
            if (redisAvailable) {
                logger_1.logger.warn('Redis connection closed — entering controlled degraded mode.');
            }
            redisAvailable = false;
        });
        client.on('end', () => {
            redisAvailable = false;
        });
        client.on('error', (err) => {
            redisAvailable = false;
            const now = Date.now();
            if (now - lastErrorLoggedAt > 15000) {
                lastErrorLoggedAt = now;
                logger_1.logger.warn({ err: err.message }, 'Redis error — presence operating in degraded mode until Redis recovers.');
            }
        });
        await client.connect().catch((err) => {
            redisAvailable = false;
            logger_1.logger.warn({ err: err.message }, 'Initial Redis connect failed — application will continue in controlled degraded mode.');
        });
        return primaryClient;
    }
    catch (err) {
        redisAvailable = false;
        logger_1.logger.warn({ err: err?.message }, 'Failed to initialize Redis client — operating in degraded mode.');
        return null;
    }
}
/**
 * Returns the primary Redis client if connected and ready; otherwise null.
 */
function getRedisClient() {
    if (!primaryClient || !redisAvailable) {
        return null;
    }
    return primaryClient;
}
/**
 * Returns true if Redis is currently connected and ready.
 */
function isRedisAvailable() {
    return redisAvailable && primaryClient !== null && primaryClient.status === 'ready';
}
/**
 * Creates dedicated Pub/Sub Redis clients for @socket.io/redis-adapter.
 * Returns null if Redis is not configured or cannot connect.
 */
async function createRedisPubSubClients() {
    const redisUrl = env_1.env.REDIS_URL?.trim();
    if (!redisUrl) {
        return null;
    }
    try {
        const options = buildRedisOptions();
        const pubClient = new ioredis_1.default(redisUrl, options);
        const subClient = pubClient.duplicate();
        pubClient.on('error', (err) => {
            logger_1.logger.warn({ err: err.message }, 'Socket.IO Redis Pub client error');
        });
        subClient.on('error', (err) => {
            logger_1.logger.warn({ err: err.message }, 'Socket.IO Redis Sub client error');
        });
        await Promise.all([pubClient.connect(), subClient.connect()]);
        logger_1.logger.info('Socket.IO Redis Pub/Sub clients connected successfully.');
        return { pubClient, subClient };
    }
    catch (err) {
        logger_1.logger.warn({ err: err?.message }, 'Socket.IO Redis adapter unavailable — falling back to default local Socket.IO adapter.');
        return null;
    }
}
/**
 * Registers a callback invoked whenever Redis recovers from a disconnect.
 */
function onRedisReconnect(listener) {
    reconnectListeners.push(listener);
}
/**
 * Gracefully disconnects Redis on shutdown.
 */
async function disconnectRedis() {
    if (primaryClient) {
        try {
            await primaryClient.quit();
        }
        catch {
            primaryClient.disconnect();
        }
        primaryClient = null;
        redisAvailable = false;
        initialized = false;
        logger_1.logger.info('Redis client disconnected.');
    }
}
/**
 * Test helper: resets Redis state (only for automated tests).
 */
function __setRedisClientForTest(client, available) {
    primaryClient = client;
    redisAvailable = available;
    initialized = true;
}
