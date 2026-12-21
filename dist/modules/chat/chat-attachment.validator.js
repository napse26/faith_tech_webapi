"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateAttachmentUpload = validateAttachmentUpload;
const app_error_1 = require("../../common/errors/app-error");
const ATTACHMENT_POLICIES = {
    IMAGE: {
        allowedMimes: {
            'image/jpeg': ['.jpg', '.jpeg'],
            'image/png': ['.png'],
            'image/webp': ['.webp']
        },
        maxBytes: 10 * 1024 * 1024 // 10 MB
    },
    FILE: {
        allowedMimes: {
            'application/pdf': ['.pdf']
        },
        maxBytes: 15 * 1024 * 1024 // 15 MB
    },
    VOICE: {
        allowedMimes: {
            'audio/mpeg': ['.mp3'],
            'audio/mp4': ['.m4a', '.mp4'],
            'audio/aac': ['.aac'],
            'audio/ogg': ['.ogg'],
            'audio/webm': ['.webm']
        },
        maxBytes: 10 * 1024 * 1024 // 10 MB
    }
};
// Standard EICAR antivirus test string (ATT-005)
const EICAR_SIGNATURE = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
function startsWithBytes(buf, prefix) {
    if (buf.length < prefix.length)
        return false;
    for (let i = 0; i < prefix.length; i++) {
        if (buf[i] !== prefix[i])
            return false;
    }
    return true;
}
function decodeHeaderBuffer(dto) {
    if (dto.headerBase64 && dto.headerBase64.trim().length > 0) {
        return Buffer.from(dto.headerBase64.trim(), 'base64');
    }
    if (dto.magicBytesHex && dto.magicBytesHex.trim().length > 0) {
        const cleanHex = dto.magicBytesHex.replace(/\s+/g, '');
        if (!/^[0-9a-fA-F]+$/.test(cleanHex) || cleanHex.length % 2 !== 0) {
            throw new app_error_1.BadRequestError('Malformed file header signature', 'INVALID_FILE_SIGNATURE');
        }
        return Buffer.from(cleanHex, 'hex');
    }
    return null;
}
function matchesMimeSignature(mimeType, buf) {
    switch (mimeType) {
        case 'image/jpeg':
            return startsWithBytes(buf, [0xff, 0xd8, 0xff]);
        case 'image/png':
            return startsWithBytes(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        case 'image/webp':
            return (buf.length >= 12 &&
                buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
                buf.subarray(8, 12).toString('ascii') === 'WEBP');
        case 'application/pdf':
            return buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === '%PDF';
        case 'audio/mpeg':
            return ((buf.length >= 3 && buf.subarray(0, 3).toString('ascii') === 'ID3') ||
                startsWithBytes(buf, [0xff, 0xfb]) ||
                startsWithBytes(buf, [0xff, 0xf3]) ||
                startsWithBytes(buf, [0xff, 0xf2]));
        case 'audio/ogg':
            return buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS';
        case 'audio/mp4':
            return buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
        case 'audio/aac':
            return startsWithBytes(buf, [0xff, 0xf1]) || startsWithBytes(buf, [0xff, 0xf9]);
        case 'audio/webm':
            return startsWithBytes(buf, [0x1a, 0x45, 0xdf, 0xa3]);
        default:
            return false;
    }
}
/**
 * Validates chat attachment uploads against:
 * - ATT-002: Strict MIME allowlist per mediaType
 * - ATT-003: Per-type size limit enforcement
 * - ATT-004: Filename extension & binary magic-byte signature verification
 * - ATT-005: Malware / EICAR & executable/script header rejection
 */
function validateAttachmentUpload(dto) {
    const policy = ATTACHMENT_POLICIES[dto.mediaType];
    if (!policy) {
        throw new app_error_1.BadRequestError(`Unsupported mediaType: ${dto.mediaType}`, 'UNSUPPORTED_MEDIA_TYPE');
    }
    const normalizedMime = (dto.mimeType || '').trim().toLowerCase();
    const allowedExtensions = policy.allowedMimes[normalizedMime];
    if (!allowedExtensions) {
        throw new app_error_1.BadRequestError(`Unsupported MIME type '${dto.mimeType}' for ${dto.mediaType} attachments.`, 'UNSUPPORTED_MIME_TYPE');
    }
    if (!Number.isFinite(dto.sizeBytes) || dto.sizeBytes <= 0 || dto.sizeBytes > policy.maxBytes) {
        throw new app_error_1.BadRequestError(`Attachment size exceeds maximum allowed limit (${Math.round(policy.maxBytes / (1024 * 1024))}MB) for ${dto.mediaType}.`, 'FILE_TOO_LARGE');
    }
    // Sanitize filename (strip directory traversal & dangerous chars)
    const rawName = (dto.filename || '').trim();
    const baseName = rawName.replace(/^.*[\\/]/, '').replace(/[^a-zA-Z0-9._-]/g, '_');
    const dotIdx = baseName.lastIndexOf('.');
    const ext = dotIdx >= 0 ? baseName.slice(dotIdx).toLowerCase() : '';
    if (!ext || !allowedExtensions.includes(ext)) {
        throw new app_error_1.BadRequestError(`File extension '${ext || '(none)'}' does not match allowed extensions (${allowedExtensions.join(', ')}) for MIME type '${normalizedMime}'.`, 'FILE_EXTENSION_MISMATCH');
    }
    // Binary signature & malware inspection when header bytes are provided
    const headerBuf = decodeHeaderBuffer(dto);
    if (headerBuf) {
        const asciiPreview = headerBuf.toString('utf8');
        if (asciiPreview.includes(EICAR_SIGNATURE) || asciiPreview.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE')) {
            throw new app_error_1.BadRequestError('Upload rejected: malware signature detected in attachment.', 'MALWARE_DETECTED');
        }
        // Block Windows PE (MZ), Linux ELF, shell scripts, and HTML/SVG script payloads
        const isExecutableOrScript = startsWithBytes(headerBuf, [0x4d, 0x5a]) ||
            startsWithBytes(headerBuf, [0x7f, 0x45, 0x4c, 0x46]) ||
            asciiPreview.startsWith('#!') ||
            /<script\b|<svg\b|<!doctype\s+html/i.test(asciiPreview);
        if (isExecutableOrScript) {
            throw new app_error_1.BadRequestError('Upload rejected: executable or script content is not permitted.', 'FILE_SIGNATURE_MISMATCH');
        }
        if (!matchesMimeSignature(normalizedMime, headerBuf)) {
            throw new app_error_1.BadRequestError(`File content signature does not match declared MIME type '${normalizedMime}'.`, 'FILE_SIGNATURE_MISMATCH');
        }
    }
    return { sanitizedFilename: baseName };
}
