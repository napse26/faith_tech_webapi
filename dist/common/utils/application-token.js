"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateApplicationToken = generateApplicationToken;
exports.isApplicationTokenUniqueViolation = isApplicationTokenUniqueViolation;
exports.withApplicationTokenRetry = withApplicationTokenRetry;
const crypto_1 = __importDefault(require("crypto"));
// Crockford Base32 alphabet (32 chars -> 256 % 32 === 0, zero modulo bias; avoids I, L, O, U)
const CROCKFORD_BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/**
 * Generates a time-ordered, non-guessable application token that fits VarChar(20).
 * Format: `<prefix>-<YYMMDD>-<5 Crockford Base32 crypto-random chars>` (e.g. `#AP-261226-A9F3C`, 16 chars).
 */
function generateApplicationToken(prefix = '#AP', date = new Date()) {
    const yy = String(date.getUTCFullYear()).slice(-2);
    const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(date.getUTCDate()).padStart(2, '0');
    const bytes = crypto_1.default.randomBytes(5);
    let suffix = '';
    for (let i = 0; i < 5; i++) {
        suffix += CROCKFORD_BASE32[bytes[i] & 31];
    }
    return `${prefix}-${yy}${mm}${dd}-${suffix}`;
}
/**
 * Returns true if the error is a Prisma P2002 unique-constraint violation on `application_token`.
 */
function isApplicationTokenUniqueViolation(err) {
    if (!err || typeof err !== 'object')
        return false;
    const e = err;
    if (e.code !== 'P2002')
        return false;
    const target = e.meta?.target;
    if (Array.isArray(target)) {
        return target.some((t) => String(t).includes('application_token'));
    }
    if (typeof target === 'string') {
        return target.includes('application_token');
    }
    return false;
}
/**
 * Executes an async DB write (or full $transaction) with a freshly generated token,
 * retrying automatically if a rare P2002 collision occurs on `application_token`.
 */
async function withApplicationTokenRetry(operation, options) {
    if (options?.existingToken) {
        return operation(options.existingToken);
    }
    const prefix = options?.prefix ?? '#AP';
    const maxAttempts = Math.max(1, options?.maxAttempts ?? 5);
    let lastError;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const token = generateApplicationToken(prefix);
        try {
            return await operation(token);
        }
        catch (err) {
            if (isApplicationTokenUniqueViolation(err) && attempt < maxAttempts - 1) {
                lastError = err;
                continue;
            }
            throw err;
        }
    }
    throw lastError;
}
