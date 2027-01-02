"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.attachmentStorageService = exports.AttachmentStorageService = void 0;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const database_1 = require("../../config/database");
const app_error_1 = require("../errors/app-error");
const logger_1 = require("../utils/logger");
const s3_storage_service_1 = require("./s3-storage.service");
const supabase_storage_service_1 = require("./supabase-storage.service");
class AttachmentStorageService {
    preferS3() {
        const configuredProvider = (process.env.STORAGE_PROVIDER || '').trim().toLowerCase();
        if (configuredProvider === 'supabase')
            return false;
        if (configuredProvider === 's3')
            return true;
        return s3_storage_service_1.s3StorageService.isConfigured();
    }
    async uploadAttachment(input) {
        const structured = (0, s3_storage_service_1.buildStructuredObjectKey)({
            category: input.category,
            subCategory: input.subCategory,
            entityType: input.entityType,
            entityId: input.entityId,
            fileName: input.fileName,
        });
        let storageProvider;
        let storageUri;
        let bucket;
        let objectKey = structured.objectKey;
        if (this.preferS3() && s3_storage_service_1.s3StorageService.isConfigured()) {
            const uploaded = await s3_storage_service_1.s3StorageService.uploadPrivateObject({
                objectKey: structured.objectKey,
                buffer: input.buffer,
                contentType: input.mimeType,
                metadata: {
                    category: structured.category,
                    subcategory: structured.subCategory,
                    year: structured.folderYear,
                    month: structured.folderMonth,
                    ...(input.entityType ? { entitytype: input.entityType } : {}),
                    ...(input.entityId !== undefined ? { entityid: String(input.entityId) } : {}),
                },
            });
            storageProvider = 'S3_PRIVATE';
            storageUri = uploaded.storageUri;
            bucket = uploaded.bucket;
            objectKey = uploaded.objectKey;
        }
        else if (supabase_storage_service_1.supabaseStorageService.isConfigured()) {
            const uploaded = await supabase_storage_service_1.supabaseStorageService.uploadPrivateObject({
                bucket: supabase_storage_service_1.DEFAULT_KYC_BUCKET,
                objectKey: structured.objectKey,
                buffer: input.buffer,
                contentType: input.mimeType,
            });
            storageProvider = 'SUPABASE_PRIVATE';
            storageUri = uploaded.storageUri;
            bucket = uploaded.bucket;
            objectKey = uploaded.objectKey;
        }
        else if (process.env.NODE_ENV === 'production') {
            throw new app_error_1.AppError('Private object storage is required in production (configure AWS_S3_BUCKET or Supabase Storage).', 503, 'STORAGE_NOT_CONFIGURED');
        }
        else {
            const localDir = path_1.default.resolve(process.cwd(), 'uploads', structured.folderYear, structured.folderMonth, structured.category, structured.subCategory);
            fs_1.default.mkdirSync(localDir, { recursive: true });
            const baseName = path_1.default.basename(structured.objectKey);
            fs_1.default.writeFileSync(path_1.default.join(localDir, baseName), input.buffer);
            storageProvider = 'LEGACY_LOCAL';
            bucket = 'local';
            storageUri = `/uploads/${structured.folderYear}/${structured.folderMonth}/${structured.category}/${structured.subCategory}/${baseName}`;
        }
        let attachmentId = null;
        try {
            const record = await database_1.prisma.file_attachments.create({
                data: {
                    storage_provider: storageProvider,
                    bucket,
                    object_key: objectKey,
                    storage_uri: storageUri,
                    category: structured.category,
                    sub_category: structured.subCategory,
                    folder_year: structured.folderYear,
                    folder_month: structured.folderMonth,
                    entity_type: input.entityType ?? null,
                    entity_id: input.entityId !== undefined ? String(input.entityId) : null,
                    original_filename: input.fileName.slice(0, 255),
                    mime_type: input.mimeType,
                    size_bytes: input.buffer.length,
                    uploaded_by: input.uploadedBy ?? null,
                    metadata_json: input.metadata ? input.metadata : undefined,
                },
            });
            attachmentId = record.attachment_id;
        }
        catch (err) {
            logger_1.logger.warn({ err: err?.message, storageUri }, 'Failed to persist file_attachments metadata row (file upload itself succeeded)');
        }
        return {
            attachmentId,
            storageProvider,
            storageUri,
            bucket,
            objectKey,
            folderYear: structured.folderYear,
            folderMonth: structured.folderMonth,
        };
    }
    async resolveSignedUrl(uriOrUrl, expiresInSeconds = 120) {
        const s3Parsed = (0, s3_storage_service_1.parseS3StorageUri)(uriOrUrl);
        if (s3Parsed) {
            const signed = await s3_storage_service_1.s3StorageService.createSignedUrl({
                bucket: s3Parsed.bucket,
                objectKey: s3Parsed.objectKey,
                expiresInSeconds,
            });
            return {
                signedUrl: signed.signedUrl,
                expiresInSeconds: signed.expiresInSeconds,
                storageProvider: 'S3_PRIVATE',
            };
        }
        const supaParsed = (0, supabase_storage_service_1.parseSupabaseStorageUri)(uriOrUrl);
        if (supaParsed) {
            const signed = await supabase_storage_service_1.supabaseStorageService.createSignedUrl({
                bucket: supaParsed.bucket,
                objectKey: supaParsed.objectKey,
                expiresInSeconds,
            });
            return {
                signedUrl: signed.signedUrl,
                expiresInSeconds: signed.expiresInSeconds,
                storageProvider: 'SUPABASE_PRIVATE',
            };
        }
        if (uriOrUrl.startsWith('/uploads/')) {
            return {
                signedUrl: uriOrUrl,
                expiresInSeconds: 0,
                storageProvider: 'LEGACY_LOCAL',
            };
        }
        return {
            signedUrl: uriOrUrl,
            expiresInSeconds: 0,
            storageProvider: 'EXTERNAL',
        };
    }
}
exports.AttachmentStorageService = AttachmentStorageService;
exports.attachmentStorageService = new AttachmentStorageService();
