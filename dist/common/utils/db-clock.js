"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.syncDbClockOffset = syncDbClockOffset;
exports.resetDbClockCache = resetDbClockCache;
exports.getDbNow = getDbNow;
const database_1 = require("../../config/database");
const CLOCK_SYNC_TTL_MS = 5 * 60 * 1000; // Re-sync PostgreSQL clock offset every 5 minutes
let cachedOffsetMs = null;
let lastSyncedAtMs = 0;
let syncInFlight = null;
function isTestEnv() {
    return Boolean(process.env.JEST_WORKER_ID || process.env.NODE_ENV === 'test');
}
async function queryDbClock() {
    try {
        const queryRaw = database_1.prisma?.$queryRaw;
        if (typeof queryRaw === 'function') {
            const rows = await database_1.prisma.$queryRaw `SELECT NOW() AS now`;
            const raw = Array.isArray(rows) ? rows[0]?.now : undefined;
            if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
                return raw;
            }
            if (typeof raw === 'string') {
                const parsed = new Date(raw);
                if (!Number.isNaN(parsed.getTime())) {
                    return parsed;
                }
            }
        }
    }
    catch {
        // Fallback to local Node clock if queryRaw fails or is unmocked in unit tests
    }
    return null;
}
/**
 * Synchronizes and caches the clock skew offset between PostgreSQL (`SELECT NOW()`)
 * and the local Node.js process clock. Uses midpoint sampling to compensate for RTT.
 */
async function syncDbClockOffset() {
    if (syncInFlight)
        return syncInFlight;
    syncInFlight = (async () => {
        const t0 = Date.now();
        const dbNow = await queryDbClock();
        const t1 = Date.now();
        if (!dbNow)
            return cachedOffsetMs;
        const localMidpoint = Math.round((t0 + t1) / 2);
        cachedOffsetMs = dbNow.getTime() - localMidpoint;
        lastSyncedAtMs = t1;
        return cachedOffsetMs;
    })().finally(() => {
        syncInFlight = null;
    });
    return syncInFlight;
}
/**
 * Resets cached DB clock offset (intended for tests).
 */
function resetDbClockCache() {
    cachedOffsetMs = null;
    lastSyncedAtMs = 0;
    syncInFlight = null;
}
/**
 * Returns the authoritative PostgreSQL database UTC timestamp (`SELECT NOW()`).
 * Uses a cached clock-skew offset (refreshed every 5 minutes) in dev/prod so repeated calls
 * resolve in 0ms instead of burning a network round-trip per call, while still preventing
 * clock-skew bugs across API instances and developer machines.
 * In Jest tests, queries `$queryRaw` directly so mocked DB timestamps stay exact.
 */
async function getDbNow() {
    if (isTestEnv()) {
        const dbNow = await queryDbClock();
        return dbNow ?? new Date();
    }
    const nowMs = Date.now();
    if (cachedOffsetMs !== null) {
        if (nowMs - lastSyncedAtMs >= CLOCK_SYNC_TTL_MS && !syncInFlight) {
            // Refresh offset lazily in the background without blocking the hot path
            syncDbClockOffset().catch(() => { });
        }
        return new Date(nowMs + cachedOffsetMs);
    }
    const offset = await syncDbClockOffset();
    if (offset !== null) {
        return new Date(Date.now() + offset);
    }
    return new Date();
}
