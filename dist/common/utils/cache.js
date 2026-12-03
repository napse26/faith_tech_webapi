"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.appCache = void 0;
const redis_1 = require("../../config/redis");
const MAX_MEMORY_ENTRIES = 1000;
const memoryCache = new Map();
function serialize(data) {
    return JSON.stringify(data, (_key, val) => (typeof val === 'bigint' ? Number(val) : val));
}
function setMemory(key, serialized, ttlSeconds) {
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
function getMemory(key) {
    const entry = memoryCache.get(key);
    if (!entry)
        return null;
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
exports.appCache = {
    async get(key) {
        try {
            if ((0, redis_1.isRedisAvailable)()) {
                const redis = (0, redis_1.getRedisClient)();
                if (redis) {
                    const raw = await redis.get(key);
                    if (raw)
                        return JSON.parse(raw);
                }
            }
        }
        catch {
            // fallback to memory
        }
        const mem = getMemory(key);
        if (!mem)
            return null;
        try {
            return JSON.parse(mem);
        }
        catch {
            return null;
        }
    },
    async set(key, value, ttlSeconds) {
        const serialized = serialize(value);
        setMemory(key, serialized, ttlSeconds);
        try {
            if ((0, redis_1.isRedisAvailable)()) {
                const redis = (0, redis_1.getRedisClient)();
                if (redis) {
                    await redis.set(key, serialized, 'EX', ttlSeconds);
                }
            }
        }
        catch {
            // ignore redis write errors
        }
    },
    async getOrSet(key, ttlSeconds, loader) {
        const cached = await this.get(key);
        if (cached !== null) {
            return cached;
        }
        const fresh = await loader();
        await this.set(key, fresh, ttlSeconds);
        return fresh;
    },
    async del(key) {
        memoryCache.delete(key);
        try {
            if ((0, redis_1.isRedisAvailable)()) {
                const redis = (0, redis_1.getRedisClient)();
                if (redis) {
                    await redis.del(key);
                }
            }
        }
        catch {
            // ignore
        }
    },
    async invalidatePrefix(prefix) {
        for (const k of Array.from(memoryCache.keys())) {
            if (k.startsWith(prefix)) {
                memoryCache.delete(k);
            }
        }
        try {
            if ((0, redis_1.isRedisAvailable)()) {
                const redis = (0, redis_1.getRedisClient)();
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
        }
        catch {
            // ignore
        }
    }
};
