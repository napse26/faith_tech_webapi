import Redis, { RedisOptions } from 'ioredis';
import { env } from './env';
import { logger } from '../common/utils/logger';

let primaryClient: Redis | null = null;
let redisAvailable = false;
let initialized = false;
let lastErrorLoggedAt = 0;
const reconnectListeners: Array<() => void | Promise<void>> = [];

function buildRedisOptions(): RedisOptions {
  const options: RedisOptions = {
    lazyConnect: true,
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    connectTimeout: 5000,
    retryStrategy(times: number) {
      // Controlled exponential backoff up to 15s, never crash process
      const delay = Math.min(times * 500, 15000);
      return delay;
    }
  };

  if (env.REDIS_PASSWORD && env.REDIS_PASSWORD.trim().length > 0) {
    options.password = env.REDIS_PASSWORD.trim();
  }

  if (env.REDIS_URL && env.REDIS_URL.startsWith('rediss://')) {
    options.tls = { rejectUnauthorized: false };
  }

  return options;
}

/**
 * Initializes the shared Redis client.
 * Never throws or crashes Node.js if Redis is unavailable — enters controlled degraded mode.
 */
export async function initRedis(): Promise<Redis | null> {
  if (initialized) {
    return primaryClient;
  }
  initialized = true;

  const redisUrl = env.REDIS_URL?.trim();
  if (!redisUrl) {
    logger.warn('REDIS_URL not configured — Presence system running in controlled PostgreSQL degraded mode.');
    redisAvailable = false;
    return null;
  }

  try {
    const client = new Redis(redisUrl, buildRedisOptions());
    primaryClient = client;

    client.on('ready', () => {
      const wasDown = !redisAvailable;
      redisAvailable = true;
      logger.info('Redis connection is READY.');
      if (wasDown) {
        for (const listener of reconnectListeners) {
          Promise.resolve(listener()).catch((err) => {
            logger.error({ err }, 'Error running Redis reconnect reconciliation listener');
          });
        }
      }
    });

    client.on('close', () => {
      if (redisAvailable) {
        logger.warn('Redis connection closed — entering controlled degraded mode.');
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
        logger.warn({ err: err.message }, 'Redis error — presence operating in degraded mode until Redis recovers.');
      }
    });

    await client.connect().catch((err) => {
      redisAvailable = false;
      logger.warn(
        { err: err.message },
        'Initial Redis connect failed — application will continue in controlled degraded mode.'
      );
    });

    return primaryClient;
  } catch (err: any) {
    redisAvailable = false;
    logger.warn({ err: err?.message }, 'Failed to initialize Redis client — operating in degraded mode.');
    return null;
  }
}

/**
 * Returns the primary Redis client if connected and ready; otherwise null.
 */
export function getRedisClient(): Redis | null {
  if (!primaryClient || !redisAvailable) {
    return null;
  }
  return primaryClient;
}

/**
 * Returns true if Redis is currently connected and ready.
 */
export function isRedisAvailable(): boolean {
  return redisAvailable && primaryClient !== null && primaryClient.status === 'ready';
}

/**
 * Creates dedicated Pub/Sub Redis clients for @socket.io/redis-adapter.
 * Returns null if Redis is not configured or cannot connect.
 */
export async function createRedisPubSubClients(): Promise<{ pubClient: Redis; subClient: Redis } | null> {
  const redisUrl = env.REDIS_URL?.trim();
  if (!redisUrl) {
    return null;
  }

  try {
    const options = buildRedisOptions();
    const pubClient = new Redis(redisUrl, options);
    const subClient = pubClient.duplicate();

    pubClient.on('error', (err) => {
      logger.warn({ err: err.message }, 'Socket.IO Redis Pub client error');
    });
    subClient.on('error', (err) => {
      logger.warn({ err: err.message }, 'Socket.IO Redis Sub client error');
    });

    await Promise.all([pubClient.connect(), subClient.connect()]);
    logger.info('Socket.IO Redis Pub/Sub clients connected successfully.');
    return { pubClient, subClient };
  } catch (err: any) {
    logger.warn(
      { err: err?.message },
      'Socket.IO Redis adapter unavailable — falling back to default local Socket.IO adapter.'
    );
    return null;
  }
}

/**
 * Registers a callback invoked whenever Redis recovers from a disconnect.
 */
export function onRedisReconnect(listener: () => void | Promise<void>): void {
  reconnectListeners.push(listener);
}

/**
 * Gracefully disconnects Redis on shutdown.
 */
export async function disconnectRedis(): Promise<void> {
  if (primaryClient) {
    try {
      await primaryClient.quit();
    } catch {
      primaryClient.disconnect();
    }
    primaryClient = null;
    redisAvailable = false;
    initialized = false;
    logger.info('Redis client disconnected.');
  }
}

/**
 * Test helper: resets Redis state (only for automated tests).
 */
export function __setRedisClientForTest(client: Redis | null, available: boolean): void {
  primaryClient = client;
  redisAvailable = available;
  initialized = true;
}
