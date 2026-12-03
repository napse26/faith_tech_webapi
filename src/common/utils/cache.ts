import { getRedisClient, isRedisAvailable } from '../../config/redis';

interface MemoryEntry {
  value: string;
  expiresAt: number;
}

const MAX_MEMORY_ENTRIES = 1000;
const memoryCache = new Map<string, MemoryEntry>();

function serialize(data: unknown): string {
  return JSON.stringify(data, (_key, val) => (typeof val === 'bigint' ? Number(val) : val));
}

function setMemory(key: string, serialized: string, ttlSeconds: number): void {
  if (memoryCache.size >= MAX_MEMORY_ENTRIES) {
    // Evict oldest entry (Map preserves insertion order)
    const firstKey = memoryCache.keys().next().value;
    if (firstKey !== undefined) {
      memoryCache.delete(firstKey);
    }
  }
  memoryCache.set(key, {
    value: serialized,
    expiresAt: Date.now() + ttlSeconds * 1000
  });
}

function getMemory(key: string): string | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  return entry.value;
}

/**
 * Dual-tier cache: uses Redis when connected, with an automatic bounded in-memory LRU fallback.
 * Never throws on Redis failure so API requests remain resilient.
 */
export const appCache = {
  async get<T>(key: string): Promise<T | null> {
    try {
      if (isRedisAvailable()) {
        const redis = getRedisClient();
        if (redis) {
          const raw = await redis.get(key);
          if (raw) return JSON.parse(raw) as T;
        }
      }
    } catch {
      // fallback to memory
    }

    const mem = getMemory(key);
    if (!mem) return null;
    try {
      return JSON.parse(mem) as T;
    } catch {
      return null;
    }
  },

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    const serialized = serialize(value);
    setMemory(key, serialized, ttlSeconds);

    try {
      if (isRedisAvailable()) {
        const redis = getRedisClient();
        if (redis) {
          await redis.set(key, serialized, 'EX', ttlSeconds);
        }
      }
    } catch {
      // ignore redis write errors
    }
  },

  async getOrSet<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== null) {
      return cached;
    }
    const fresh = await loader();
    await this.set(key, fresh, ttlSeconds);
    return fresh;
  },

  async del(key: string): Promise<void> {
    memoryCache.delete(key);
    try {
      if (isRedisAvailable()) {
        const redis = getRedisClient();
        if (redis) {
          await redis.del(key);
        }
      }
    } catch {
      // ignore
    }
  },

  async invalidatePrefix(prefix: string): Promise<void> {
    for (const k of Array.from(memoryCache.keys())) {
      if (k.startsWith(prefix)) {
        memoryCache.delete(k);
      }
    }

    try {
      if (isRedisAvailable()) {
        const redis = getRedisClient();
        if (redis) {
          let cursor = '0';
          do {
            const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
            cursor = nextCursor;
            if (keys.length > 0) {
              await redis.del(...keys);
            }
          } while (cursor !== '0');
        }
      }
    } catch {
      // ignore
    }
  }
};
