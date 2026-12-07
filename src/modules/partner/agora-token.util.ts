import crypto from 'crypto';
import { env } from '../../config/env';

/**
 * Lightweight Agora RTC Token Generator (AccessToken v006 format).
 * Uses Node's built-in crypto module — zero external dependency required.
 * When AGORA_APP_CERTIFICATE is unset (e.g. certificate-disabled dev project),
 * returns an empty token string along with appId so tokenless dev joins work seamlessly.
 */
function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function packUint16(v: number): Buffer {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(v & 0xffff, 0);
  return b;
}

function packUint32(v: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v >>> 0, 0);
  return b;
}

function packString(s: string): Buffer {
  const strBuf = Buffer.from(s, 'utf8');
  return Buffer.concat([packUint16(strBuf.length), strBuf]);
}

function packMapUint32(map: Record<number, number>): Buffer {
  const entries = Object.entries(map);
  const parts: Buffer[] = [packUint16(entries.length)];
  for (const [k, v] of entries) {
    parts.push(packUint16(Number(k)), packUint32(v));
  }
  return Buffer.concat(parts);
}

export interface GeneratedRtcToken {
  appId: string;
  channelName: string;
  uid: number;
  role: 'publisher' | 'subscriber';
  token: string;
  expiresAt: number;
  mode: 'SIGNED' | 'TOKENLESS_DEV';
}

export function generateAgoraRtcToken(params: {
  channelName: string;
  uid: number;
  role?: 'publisher' | 'subscriber';
  ttlSeconds?: number;
}): GeneratedRtcToken {
  const appId = env.AGORA_APP_ID;
  const appCertificate = env.AGORA_APP_CERTIFICATE;
  const role = params.role ?? 'publisher';
  const ttl = params.ttlSeconds ?? env.AGORA_TOKEN_TTL_SECONDS;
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

  const salt = crypto.randomInt(1, 0x7fffffff);
  const ts = nowSec + 24 * 3600;
  const uidStr = params.uid === 0 ? '' : String(params.uid);

  // Agora Privilege IDs: 1 = kJoinChannel, 2 = kPublishAudioStream, 3 = kPublishVideoStream, 4 = kPublishDataStream
  const privileges: Record<number, number> =
    role === 'publisher'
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

  const signature = crypto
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
