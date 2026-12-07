"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateAgoraRtcToken = generateAgoraRtcToken;
const crypto_1 = __importDefault(require("crypto"));
const env_1 = require("../../config/env");
/**
 * Lightweight Agora RTC Token Generator (AccessToken v006 format).
 * Uses Node's built-in crypto module — zero external dependency required.
 * When AGORA_APP_CERTIFICATE is unset (e.g. certificate-disabled dev project),
 * returns an empty token string along with appId so tokenless dev joins work seamlessly.
 */
function crc32(buf) {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
        crc ^= buf[i];
        for (let j = 0; j < 8; j++) {
            crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
        }
    }
    return (crc ^ 0xffffffff) >>> 0;
}
function packUint16(v) {
    const b = Buffer.alloc(2);
    b.writeUInt16LE(v & 0xffff, 0);
    return b;
}
function packUint32(v) {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(v >>> 0, 0);
    return b;
}
function packString(s) {
    const strBuf = Buffer.from(s, 'utf8');
    return Buffer.concat([packUint16(strBuf.length), strBuf]);
}
function packMapUint32(map) {
    const entries = Object.entries(map);
    const parts = [packUint16(entries.length)];
    for (const [k, v] of entries) {
        parts.push(packUint16(Number(k)), packUint32(v));
    }
    return Buffer.concat(parts);
}
function generateAgoraRtcToken(params) {
    const appId = env_1.env.AGORA_APP_ID;
    const appCertificate = env_1.env.AGORA_APP_CERTIFICATE;
    const role = params.role ?? 'publisher';
    const ttl = params.ttlSeconds ?? env_1.env.AGORA_TOKEN_TTL_SECONDS;
    const nowSec = Math.floor(Date.now() / 1000);
    const expiresAt = nowSec + ttl;
    if (!appId || !appCertificate) {
        return {
            appId,
            channelName: params.channelName,
            uid: params.uid,
            role,
            token: '',
            expiresAt,
            mode: 'TOKENLESS_DEV',
        };
    }
    const salt = crypto_1.default.randomInt(1, 0x7fffffff);
    const ts = nowSec + 24 * 3600;
    const uidStr = params.uid === 0 ? '' : String(params.uid);
    // Agora Privilege IDs: 1 = kJoinChannel, 2 = kPublishAudioStream, 3 = kPublishVideoStream, 4 = kPublishDataStream
    const privileges = role === 'publisher'
        ? { 1: expiresAt, 2: expiresAt, 3: expiresAt, 4: expiresAt }
        : { 1: expiresAt };
    const message = Buffer.concat([
        packUint32(salt),
        packUint32(ts),
        packMapUint32(privileges),
    ]);
    const toSign = Buffer.concat([
        Buffer.from(appId, 'utf8'),
        Buffer.from(params.channelName, 'utf8'),
        Buffer.from(uidStr, 'utf8'),
        message,
    ]);
    const signature = crypto_1.default
        .createHmac('sha256', appCertificate)
        .update(toSign)
        .digest();
    const crcChannel = crc32(Buffer.from(params.channelName, 'utf8'));
    const crcUid = crc32(Buffer.from(uidStr, 'utf8'));
    const content = Buffer.concat([
        packString(signature.toString('binary')),
        packUint32(crcChannel),
        packUint32(crcUid),
        packUint16(message.length),
        message,
    ]);
    // Re-pack signature as raw bytes (exact v006 spec)
    const rawContent = Buffer.concat([
        packUint16(signature.length),
        signature,
        packUint32(crcChannel),
        packUint32(crcUid),
        packUint16(message.length),
        message,
    ]);
    void content;
    const token = `006${appId}${rawContent.toString('base64')}`;
    return {
        appId,
        channelName: params.channelName,
        uid: params.uid,
        role,
        token,
        expiresAt,
        mode: 'SIGNED',
    };
}
