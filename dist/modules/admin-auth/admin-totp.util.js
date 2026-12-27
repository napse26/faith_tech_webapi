"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateBase32Secret = generateBase32Secret;
exports.buildOtpAuthUri = buildOtpAuthUri;
exports.generateTotpCode = generateTotpCode;
exports.verifyTotpCode = verifyTotpCode;
exports.encryptTotpSecret = encryptTotpSecret;
exports.decryptTotpSecret = decryptTotpSecret;
exports.hashRecoveryCode = hashRecoveryCode;
exports.generateRecoveryCodes = generateRecoveryCodes;
exports.signTwoFactorChallengeToken = signTwoFactorChallengeToken;
exports.verifyTwoFactorChallengeToken = verifyTwoFactorChallengeToken;
const crypto_1 = __importDefault(require("crypto"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const env_1 = require("../../config/env");
const app_error_1 = require("../../common/errors/app-error");
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buffer) {
    let bits = 0;
    let value = 0;
    let output = '';
    for (let i = 0; i < buffer.length; i++) {
        value = (value << 8) | buffer[i];
        bits += 8;
        while (bits >= 5) {
            output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    if (bits > 0) {
        output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }
    return output;
}
function base32Decode(input) {
    const cleaned = input.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
    let bits = 0;
    let value = 0;
    const bytes = [];
    for (const char of cleaned) {
        const idx = BASE32_ALPHABET.indexOf(char);
        if (idx === -1) {
            throw new Error('Invalid Base32 TOTP secret');
        }
        value = (value << 5) | idx;
        bits += 5;
        if (bits >= 8) {
            bytes.push((value >>> (bits - 8)) & 0xff);
            bits -= 8;
        }
    }
    return Buffer.from(bytes);
}
function generateBase32Secret(byteLength = 20) {
    return base32Encode(crypto_1.default.randomBytes(byteLength));
}
function buildOtpAuthUri(params) {
    const issuer = params.issuer || 'DharmaDarshan Admin';
    const label = encodeURIComponent(`${issuer}:${params.accountName}`);
    const qIssuer = encodeURIComponent(issuer);
    return `otpauth://totp/${label}?secret=${params.secret}&issuer=${qIssuer}&algorithm=SHA1&digits=6&period=30`;
}
function generateTotpCode(secretBase32, timestampMs = Date.now(), stepSeconds = 30, digits = 6) {
    const key = base32Decode(secretBase32);
    const counter = Math.floor(timestampMs / 1000 / stepSeconds);
    const counterBuf = Buffer.alloc(8);
    counterBuf.writeBigUInt64BE(BigInt(counter));
    const hmac = crypto_1.default.createHmac('sha1', key).update(counterBuf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binary = ((hmac[offset] & 0x7f) << 24) |
        ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) |
        (hmac[offset + 3] & 0xff);
    const otp = binary % Math.pow(10, digits);
    return otp.toString().padStart(digits, '0');
}
function verifyTotpCode(secretBase32, code, window = 1, timestampMs = Date.now()) {
    const normalized = code.trim();
    if (!/^\d{6}$/.test(normalized)) {
        return { valid: false, matchedStep: null };
    }
    const currentStep = Math.floor(timestampMs / 1000 / 30);
    const submittedBuf = Buffer.from(normalized, 'utf8');
    for (let delta = -window; delta <= window; delta++) {
        const stepMs = (currentStep + delta) * 30 * 1000;
        const expected = generateTotpCode(secretBase32, stepMs);
        const expectedBuf = Buffer.from(expected, 'utf8');
        if (expectedBuf.length === submittedBuf.length &&
            crypto_1.default.timingSafeEqual(expectedBuf, submittedBuf)) {
            return { valid: true, matchedStep: currentStep + delta };
        }
    }
    return { valid: false, matchedStep: null };
}
function getEncryptionKey() {
    const raw = process.env.ADMIN_TOTP_ENCRYPTION_KEY || env_1.env.JWT_ACCESS_SECRET;
    return crypto_1.default.createHash('sha256').update(raw).digest();
}
function encryptTotpSecret(secretBase32) {
    const key = getEncryptionKey();
    const iv = crypto_1.default.randomBytes(12);
    const cipher = crypto_1.default.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}
function decryptTotpSecret(payload) {
    const [ivHex, tagHex, dataHex] = payload.split(':');
    if (!ivHex || !tagHex || !dataHex) {
        throw new Error('Malformed encrypted TOTP secret');
    }
    const key = getEncryptionKey();
    const decipher = crypto_1.default.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
        decipher.update(Buffer.from(dataHex, 'hex')),
        decipher.final(),
    ]);
    return decrypted.toString('utf8');
}
function hashRecoveryCode(code) {
    const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return crypto_1.default.createHash('sha256').update(normalized).digest('hex');
}
function generateRecoveryCodes(count = 8) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const plaintextCodes = [];
    const hashedCodes = [];
    for (let i = 0; i < count; i++) {
        const bytes = crypto_1.default.randomBytes(8);
        let raw = '';
        for (let j = 0; j < 8; j++) {
            raw += chars[bytes[j] % chars.length];
        }
        const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
        plaintextCodes.push(formatted);
        hashedCodes.push(hashRecoveryCode(formatted));
    }
    return { plaintextCodes, hashedCodes };
}
function signTwoFactorChallengeToken(userId, deviceId, deviceType) {
    return jsonwebtoken_1.default.sign({
        sub: userId.toString(),
        typ: 'ADMIN_2FA_CHALLENGE',
        deviceId,
        deviceType,
    }, env_1.env.JWT_ACCESS_SECRET, {
        algorithm: 'HS256',
        expiresIn: '5m',
        issuer: env_1.env.JWT_ISSUER,
        audience: env_1.env.JWT_AUDIENCE,
    });
}
function verifyTwoFactorChallengeToken(token) {
    try {
        const decoded = jsonwebtoken_1.default.verify(token, env_1.env.JWT_ACCESS_SECRET, {
            algorithms: ['HS256'],
            issuer: env_1.env.JWT_ISSUER,
            audience: env_1.env.JWT_AUDIENCE,
        });
        if (decoded.typ !== 'ADMIN_2FA_CHALLENGE' || !decoded.sub) {
            throw new app_error_1.UnauthorizedError('Invalid two-factor challenge token.', 'INVALID_2FA_CHALLENGE');
        }
        return decoded;
    }
    catch (err) {
        if (err instanceof app_error_1.UnauthorizedError)
            throw err;
        throw new app_error_1.UnauthorizedError('Two-factor challenge token has expired or is invalid.', 'INVALID_2FA_CHALLENGE');
    }
}
