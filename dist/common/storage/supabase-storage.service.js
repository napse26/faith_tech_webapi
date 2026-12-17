"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.supabaseStorageService = exports.SupabaseStorageService = exports.StorageNotConfiguredError = exports.SUPABASE_URI_PREFIX = exports.DEFAULT_KYC_BUCKET = void 0;
exports.buildSupabaseStorageUri = buildSupabaseStorageUri;
exports.parseSupabaseStorageUri = parseSupabaseStorageUri;
const app_error_1 = require("../errors/app-error");
const logger_1 = require("../utils/logger");
exports.DEFAULT_KYC_BUCKET = process.env.SUPABASE_KYC_BUCKET || 'kyc-documents';
exports.SUPABASE_URI_PREFIX = 'supabase://';
class StorageNotConfiguredError extends app_error_1.AppError {
    constructor(message = 'Private Supabase Storage is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing).') {
        super(message, 503, 'STORAGE_NOT_CONFIGURED');
    }
}
exports.StorageNotConfiguredError = StorageNotConfiguredError;
function buildSupabaseStorageUri(bucket, objectKey) {
    return `${exports.SUPABASE_URI_PREFIX}${bucket}/${objectKey.replace(/^\/+/, '')}`;
}
function parseSupabaseStorageUri(uriOrUrl) {
    if (!uriOrUrl.startsWith(exports.SUPABASE_URI_PREFIX))
        return null;
    const rest = uriOrUrl.slice(exports.SUPABASE_URI_PREFIX.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0)
        return null;
    return {
        bucket: rest.slice(0, slashIdx),
        objectKey: rest.slice(slashIdx + 1),
    };
}
class SupabaseStorageService {
    getConfig() {
        const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
        const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
        if (!url || !serviceRoleKey) {
            throw new StorageNotConfiguredError();
        }
        return { url, serviceRoleKey };
    }
    isConfigured() {
        return Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
    }
    async uploadPrivateObject(params) {
        const { url, serviceRoleKey } = this.getConfig();
        const bucket = params.bucket || exports.DEFAULT_KYC_BUCKET;
        const cleanKey = params.objectKey.replace(/^\/+/, '');
        const uploadUrl = `${url}/storage/v1/object/${encodeURIComponent(bucket)}/${cleanKey
            .split('/')
            .map(encodeURIComponent)
            .join('/')}`;
        const res = await fetch(uploadUrl, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${serviceRoleKey}`,
                apikey: serviceRoleKey,
                'Content-Type': params.contentType,
                'x-upsert': 'true',
            },
            body: new Uint8Array(params.buffer),
        });
        if (!res.ok) {
            const text = await res.text().catch(() => '');
            logger_1.logger.error({ status: res.status, bucket, objectKey: cleanKey, body: text.slice(0, 200) }, 'Supabase Storage upload failed');
            throw new app_error_1.AppError('Failed to upload document to private storage.', 502, 'STORAGE_UPLOAD_FAILED');
        }
        return {
            storageUri: buildSupabaseStorageUri(bucket, cleanKey),
            bucket,
            objectKey: cleanKey,
        };
    }
    async createSignedUrl(params) {
        const { url, serviceRoleKey } = this.getConfig();
        const bucket = params.bucket || exports.DEFAULT_KYC_BUCKET;
        const cleanKey = params.objectKey.replace(/^\/+/, '');
        const ttl = Math.min(300, Math.max(30, params.expiresInSeconds ?? 120));
        const signEndpoint = `${url}/storage/v1/object/sign/${encodeURIComponent(bucket)}/${cleanKey
            .split('/')
            .map(encodeURIComponent)
            .join('/')}`;
        const res = await fetch(signEndpoint, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${serviceRoleKey}`,
                apikey: serviceRoleKey,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ expiresIn: ttl }),
        });
        if (!res.ok) {
            const text = await res.text().catch(() => '');
            logger_1.logger.error({ status: res.status, bucket, objectKey: cleanKey, body: text.slice(0, 200) }, 'Supabase Storage signed URL generation failed');
            throw new app_error_1.AppError('Failed to generate signed document URL.', 502, 'STORAGE_SIGN_FAILED');
        }
        const json = (await res.json());
        const relativeOrFull = json.signedURL || json.signedUrl || '';
        const signedUrl = relativeOrFull.startsWith('http')
            ? relativeOrFull
            : `${url}/storage/v1${relativeOrFull.startsWith('/') ? '' : '/'}${relativeOrFull}`;
        return { signedUrl, expiresInSeconds: ttl };
    }
}
exports.SupabaseStorageService = SupabaseStorageService;
exports.supabaseStorageService = new SupabaseStorageService();
