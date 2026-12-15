"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.hashAdminPassword = hashAdminPassword;
exports.verifyAdminPassword = verifyAdminPassword;
const crypto_1 = __importDefault(require("crypto"));
const util_1 = require("util");
const scryptAsync = (0, util_1.promisify)(crypto_1.default.scrypt);
const KEY_LENGTH = 64;
const SCRYPT_PREFIX = 'scrypt';
/**
 * Hashes a plain-text password using Node's built-in memory-hard scrypt KDF with a 16-byte random salt.
 * Stored format: "scrypt$<saltHex>$<derivedKeyHex>"
 */
async function hashAdminPassword(plainPassword) {
    const salt = crypto_1.default.randomBytes(16).toString('hex');
    const derivedKey = (await scryptAsync(plainPassword, salt, KEY_LENGTH));
    return `${SCRYPT_PREFIX}$${salt}$${derivedKey.toString('hex')}`;
}
/**
 * Verifies a candidate password against a stored scrypt hash using constant-time comparison.
 */
async function verifyAdminPassword(plainPassword, storedHash) {
    if (!storedHash || !plainPassword) {
        return false;
    }
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== SCRYPT_PREFIX) {
        return false;
    }
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) {
        return false;
    }
    try {
        const derivedKey = (await scryptAsync(plainPassword, salt, KEY_LENGTH));
        const expectedBuf = Buffer.from(expectedHex, 'hex');
        if (derivedKey.length !== expectedBuf.length) {
            return false;
        }
        return crypto_1.default.timingSafeEqual(derivedKey, expectedBuf);
    }
    catch {
        return false;
    }
}
