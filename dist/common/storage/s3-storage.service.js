"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.s3StorageService = exports.S3StorageService = exports.DEFAULT_AWS_REGION = exports.S3_URI_PREFIX = void 0;
exports.buildStructuredObjectKey = buildStructuredObjectKey;
exports.buildS3StorageUri = buildS3StorageUri;
exports.parseS3StorageUri = parseS3StorageUri;
const crypto_1 = __importDefault(require("crypto"));
const client_s3_1 = require("@aws-sdk/client-s3");
const s3_request_presigner_1 = require("@aws-sdk/s3-request-presigner");
const app_error_1 = require("../errors/app-error");
const logger_1 = require("../utils/logger");
exports.S3_URI_PREFIX = 's3://';
exports.DEFAULT_AWS_REGION = 'ap-south-1';
function sanitizeSegment(value, fallback = 'misc') {
    const cleaned = value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return cleaned || fallback;
}
function sanitizeFileName(value) {
    const cleaned = value
        .trim()
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 140);
    return cleaned || 'file';
}
/**
 * Builds a categorized, date-partitioned S3 key:
 *   <YYYY>/<MM>/<category>/<subCategory>/<entityType-entityId>/<timestamp>-<shortId>-<fileName>
 *
 * Example:
 *   2027/01/kyc/cancelled-cheque/astrologer-42/1767360000000-a1b2c3d4-cheque.pdf
 */
function buildStructuredObjectKey(input) {
    const now = input.date ?? new Date();
    const folderYear = String(now.getUTCFullYear());
    const folderMonth = String(now.getUTCMonth() + 1).padStart(2, '0');
    const category = input.category;
    const subCategory = sanitizeSegment(input.subCategory || 'docs', 'docs');
    const segments = [folderYear, folderMonth, category, subCategory];
    if (input.entityType || input.entityId !== undefined) {
        const entityPart = [
            input.entityType ? sanitizeSegment(input.entityType, 'entity') : null,
            input.entityId !== undefined ? sanitizeSegment(String(input.entityId), '0') : null,
        ]
            .filter(Boolean)
            .join('-');
        if (entityPart)
            segments.push(entityPart);
    }
    const shortId = crypto_1.default.randomBytes(4).toString('hex');
    const safeName = sanitizeFileName(input.fileName);
    segments.push(`${Date.now()}-${shortId}-${safeName}`);
    return {
        objectKey: segments.join('/'),
        folderYear,
        folderMonth,
        category,
        subCategory,
    };
}
function buildS3StorageUri(bucket, objectKey) {
    return `${exports.S3_URI_PREFIX}${bucket}/${objectKey.replace(/^\/+/, '')}`;
}
function parseS3StorageUri(uriOrUrl) {
    if (!uriOrUrl.startsWith(exports.S3_URI_PREFIX))
        return null;
    const rest = uriOrUrl.slice(exports.S3_URI_PREFIX.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0)
        return null;
    return {
        bucket: rest.slice(0, slashIdx),
        objectKey: rest.slice(slashIdx + 1),
    };
}
class S3StorageService {
    client = null;
    cachedRegion = null;
    getRegion() {
        return (process.env.AWS_REGION || exports.DEFAULT_AWS_REGION).trim();
    }
    getDefaultBucket() {
        return (process.env.AWS_S3_BUCKET || '').trim();
    }
    isConfigured() {
        return Boolean(this.getDefaultBucket());
    }
    getClient() {
        const region = this.getRegion();
        if (this.client && this.cachedRegion === region) {
            return this.client;
        }
        const accessKeyId = (process.env.AWS_ACCESS_KEY_ID || '').trim();
        const secretAccessKey = (process.env.AWS_SECRET_ACCESS_KEY || '').trim();
        // When running on EC2 with an attached IAM role, omit static credentials so the SDK uses IMDSv2 automatically.
        this.client = new client_s3_1.S3Client({
            region,
            ...(accessKeyId && secretAccessKey
                ? { credentials: { accessKeyId, secretAccessKey } }
                : {}),
        });
        this.cachedRegion = region;
        return this.client;
    }
    async uploadPrivateObject(params) {
        const bucket = (params.bucket || this.getDefaultBucket()).trim();
        if (!bucket) {
            throw new app_error_1.AppError('AWS S3 storage is not configured (AWS_S3_BUCKET missing).', 503, 'STORAGE_NOT_CONFIGURED');
        }
        const cleanKey = params.objectKey.replace(/^\/+/, '');
        try {
            await this.getClient().send(new client_s3_1.PutObjectCommand({
                Bucket: bucket,
                Key: cleanKey,
                Body: params.buffer,
                ContentType: params.contentType,
                ServerSideEncryption: 'AES256',
                ...(params.metadata ? { Metadata: params.metadata } : {}),
            }));
        }
        catch (err) {
            logger_1.logger.error({ err: err?.message, bucket, objectKey: cleanKey }, 'AWS S3 upload failed');
            throw new app_error_1.AppError('Failed to upload document to AWS S3.', 502, 'STORAGE_UPLOAD_FAILED');
        }
        return {
            storageUri: buildS3StorageUri(bucket, cleanKey),
            bucket,
            objectKey: cleanKey,
        };
    }
    async createSignedUrl(params) {
        const bucket = (params.bucket || this.getDefaultBucket()).trim();
        if (!bucket) {
            throw new app_error_1.AppError('AWS S3 storage is not configured (AWS_S3_BUCKET missing).', 503, 'STORAGE_NOT_CONFIGURED');
        }
        const cleanKey = params.objectKey.replace(/^\/+/, '');
        const ttl = Math.min(3600, Math.max(30, params.expiresInSeconds ?? 120));
        try {
            const signedUrl = await (0, s3_request_presigner_1.getSignedUrl)(this.getClient(), new client_s3_1.GetObjectCommand({ Bucket: bucket, Key: cleanKey }), { expiresIn: ttl });
            return { signedUrl, expiresInSeconds: ttl };
        }
        catch (err) {
            logger_1.logger.error({ err: err?.message, bucket, objectKey: cleanKey }, 'AWS S3 signed URL generation failed');
            throw new app_error_1.AppError('Failed to generate signed document URL.', 502, 'STORAGE_SIGN_FAILED');
        }
    }
    async deleteObject(params) {
        const bucket = (params.bucket || this.getDefaultBucket()).trim();
        if (!bucket)
            return;
        const cleanKey = params.objectKey.replace(/^\/+/, '');
        try {
            await this.getClient().send(new client_s3_1.DeleteObjectCommand({ Bucket: bucket, Key: cleanKey }));
        }
        catch (err) {
            logger_1.logger.warn({ err: err?.message, bucket, objectKey: cleanKey }, 'AWS S3 object deletion failed');
        }
    }
}
exports.S3StorageService = S3StorageService;
exports.s3StorageService = new S3StorageService();
