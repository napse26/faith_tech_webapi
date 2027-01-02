import fs from 'fs';
import path from 'path';
import { prisma } from '../../config/database';
import { AppError } from '../errors/app-error';
import { logger } from '../utils/logger';
import {
  AttachmentCategory,
  buildStructuredObjectKey,
  parseS3StorageUri,
  s3StorageService,
} from './s3-storage.service';
import {
  DEFAULT_KYC_BUCKET,
  parseSupabaseStorageUri,
  supabaseStorageService,
} from './supabase-storage.service';

export type ResolvedStorageProvider = 'S3_PRIVATE' | 'SUPABASE_PRIVATE' | 'LEGACY_LOCAL' | 'EXTERNAL';

export interface UploadAttachmentInput {
  category: AttachmentCategory;
  subCategory?: string;
  entityType?: string;
  entityId?: string | number | bigint;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  uploadedBy?: bigint | null;
  metadata?: Record<string, unknown>;
}

export interface UploadAttachmentResult {
  attachmentId: string | null;
  storageProvider: ResolvedStorageProvider;
  storageUri: string;
  bucket: string;
  objectKey: string;
  folderYear: string;
  folderMonth: string;
}

export class AttachmentStorageService {
  private preferS3(): boolean {
    const configuredProvider = (process.env.STORAGE_PROVIDER || '').trim().toLowerCase();
    if (configuredProvider === 'supabase') return false;
    if (configuredProvider === 's3') return true;
    return s3StorageService.isConfigured();
  }

  public async uploadAttachment(input: UploadAttachmentInput): Promise<UploadAttachmentResult> {
    const structured = buildStructuredObjectKey({
      category: input.category,
      subCategory: input.subCategory,
      entityType: input.entityType,
      entityId: input.entityId,
      fileName: input.fileName,
    });

    let storageProvider: ResolvedStorageProvider;
    let storageUri: string;
    let bucket: string;
    let objectKey = structured.objectKey;

    if (this.preferS3() && s3StorageService.isConfigured()) {
      const uploaded = await s3StorageService.uploadPrivateObject({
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
    } else if (supabaseStorageService.isConfigured()) {
      const uploaded = await supabaseStorageService.uploadPrivateObject({
        bucket: DEFAULT_KYC_BUCKET,
        objectKey: structured.objectKey,
        buffer: input.buffer,
        contentType: input.mimeType,
      });
      storageProvider = 'SUPABASE_PRIVATE';
      storageUri = uploaded.storageUri;
      bucket = uploaded.bucket;
      objectKey = uploaded.objectKey;
    } else if (process.env.NODE_ENV === 'production') {
      throw new AppError(
        'Private object storage is required in production (configure AWS_S3_BUCKET or Supabase Storage).',
        503,
        'STORAGE_NOT_CONFIGURED'
      );
    } else {
      const localDir = path.resolve(
        process.cwd(),
        'uploads',
        structured.folderYear,
        structured.folderMonth,
        structured.category,
        structured.subCategory
      );
      fs.mkdirSync(localDir, { recursive: true });
      const baseName = path.basename(structured.objectKey);
      fs.writeFileSync(path.join(localDir, baseName), input.buffer);
      storageProvider = 'LEGACY_LOCAL';
      bucket = 'local';
      storageUri = `/uploads/${structured.folderYear}/${structured.folderMonth}/${structured.category}/${structured.subCategory}/${baseName}`;
    }

    let attachmentId: string | null = null;
    try {
      const record = await prisma.file_attachments.create({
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
          metadata_json: input.metadata ? (input.metadata as any) : undefined,
        },
      });
      attachmentId = record.attachment_id;
    } catch (err: any) {
      logger.warn(
        { err: err?.message, storageUri },
        'Failed to persist file_attachments metadata row (file upload itself succeeded)'
      );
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

  public async resolveSignedUrl(
    uriOrUrl: string,
    expiresInSeconds = 120
  ): Promise<{
    signedUrl: string;
    expiresInSeconds: number;
    storageProvider: ResolvedStorageProvider;
  }> {
    const s3Parsed = parseS3StorageUri(uriOrUrl);
    if (s3Parsed) {
      const signed = await s3StorageService.createSignedUrl({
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

    const supaParsed = parseSupabaseStorageUri(uriOrUrl);
    if (supaParsed) {
      const signed = await supabaseStorageService.createSignedUrl({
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

export const attachmentStorageService = new AttachmentStorageService();
