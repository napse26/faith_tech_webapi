"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDbNow = getDbNow;
const database_1 = require("../../config/database");
/**
 * Returns the authoritative PostgreSQL database UTC timestamp (`SELECT NOW()`).
 * Prevents clock-skew bugs (e.g., premature chat request expiry or presence timeouts)
 * when multiple API instances or developer machines share the same PostgreSQL database.
 * Gracefully falls back to `new Date()` in unit tests where `prisma.$queryRaw` is not mocked.
 */
async function getDbNow() {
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
    return new Date();
}
