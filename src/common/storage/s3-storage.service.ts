import crypto from 'crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { AppError } from '../errors/app-error';
import { logger } from '../utils/logger';

export const S3_URI_PREFIX = 's3://';
export const DEFAULT_AWS_REGION = 'ap-south-1';

export type AttachmentCategory =
  | 'kyc'
  | 'profiles'
  | 'pooja'
  | 'receipts'
  | 'chat'
  | 'policies'
  | 'general';

export interface StructuredObjectKeyInput {
  category: AttachmentCategory;
  subCategory?: string;
  entityType?: string;
  entityId?: string | number | bigint;
  fileName: string;
  date?: Date;
}

export interface StructuredObjectKeyResult {
  objectKey: string;
  folderYear: string;
  folderMonth: string;
  category: AttachmentCategory;
  subCategory: string;
}

function sanitizeSegment(value: string, fallback = 'misc'): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

function sanitizeFileName(value: string): string {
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
export function buildStructuredObjectKey(
  input: StructuredObjectKeyInput
): StructuredObjectKeyResult {
  const now = input.date ?? new Date();
  const folderYear = String(now.getUTCFullYear());
  const folderMonth = String(now.getUTCMonth() + 1).padStart(2, '0');
  const category = input.category;
  const subCategory = sanitizeSegment(input.subCategory || 'docs', 'docs');

  const segments: string[] = [folderYear, folderMonth, category, subCategory];
  if (input.entityType || input.entityId !== undefined) {
    const entityPart = [
      input.entityType ? sanitizeSegment(input.entityType, 'entity') : null,
      input.entityId !== undefined ? sanitizeSegment(String(input.entityId), '0') : null,
    ]
      .filter(Boolean)
      .join('-');
    if (entityPart) segments.push(entityPart);
  }

  const shortId = crypto.randomBytes(4).toString('hex');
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

export function buildS3StorageUri(bucket: string, objectKey: string): string {
  return `${S3_URI_PREFIX}${bucket}/${objectKey.replace(/^\/+/, '')}`;
}

export function parseS3StorageUri(
  uriOrUrl: string
): { bucket: string; objectKey: string } | null {
  if (!uriOrUrl.startsWith(S3_URI_PREFIX)) return null;
  const rest = uriOrUrl.slice(S3_URI_PREFIX.length);
  const slashIdx = rest.indexOf('/');
  if (slashIdx <= 0) return null;
  return {
    bucket: rest.slice(0, slashIdx),
    objectKey: rest.slice(slashIdx + 1),
  };
}

export class S3StorageService {
  private client: S3Client | null = null;
  private cachedRegion: string | null = null;

  public getRegion(): string {
    return (process.env.AWS_REGION || DEFAULT_AWS_REGION).trim();
  }

  public getDefaultBucket(): string {
    return (process.env.AWS_S3_BUCKET || '').trim();
  }

  public isConfigured(): boolean {
    return Boolean(this.getDefaultBucket());
  }

  private getClient(): S3Client {
    const region = this.getRegion();
    if (this.client && this.cachedRegion === region) {
      return this.client;
    }

    const accessKeyId = (process.env.AWS_ACCESS_KEY_ID || '').trim();
    const secretAccessKey = (process.env.AWS_SECRET_ACCESS_KEY || '').trim();

    // When running on EC2 with an attached IAM role, omit static credentials so the SDK uses IMDSv2 automatically.
    this.client = new S3Client({
      region,
      ...(accessKeyId && secretAccessKey
        ? { credentials: { accessKeyId, secretAccessKey } }
        : {}),
    });
    this.cachedRegion = region;
    return this.client;
  }

  public async uploadPrivateObject(params: {
    bucket?: string;
    objectKey: string;
    buffer: Buffer;
    contentType: string;
    metadata?: Record<string, string>;
  }): Promise<{ storageUri: string; bucket: string; objectKey: string }> {
    const bucket = (params.bucket || this.getDefaultBucket()).trim();
    if (!bucket) {
      throw new AppError(
        'AWS S3 storage is not configured (AWS_S3_BUCKET missing).',
        503,
        'STORAGE_NOT_CONFIGURED'
      );
    }

    const cleanKey = params.objectKey.replace(/^\/+/, '');
    try {
      await this.getClient().send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: cleanKey,
          Body: params.buffer,
          ContentType: params.contentType,
          ServerSideEncryption: 'AES256',
          ...(params.metadata ? { Metadata: params.metadata } : {}),
        })
      );
    } catch (err: any) {
      logger.error(
        { err: err?.message, bucket, objectKey: cleanKey },
        'AWS S3 upload failed'
      );
      throw new AppError('Failed to upload document to AWS S3.', 502, 'STORAGE_UPLOAD_FAILED');
    }

    return {
      storageUri: buildS3StorageUri(bucket, cleanKey),
      bucket,
      objectKey: cleanKey,
    };
  }

  public async createSignedUrl(params: {
    bucket?: string;
    objectKey: string;
    expiresInSeconds?: number;
  }): Promise<{ signedUrl: string; expiresInSeconds: number }> {
    const bucket = (params.bucket || this.getDefaultBucket()).trim();
    if (!bucket) {
      throw new AppError(
        'AWS S3 storage is not configured (AWS_S3_BUCKET missing).',
        503,
        'STORAGE_NOT_CONFIGURED'
      );
    }

    const cleanKey = params.objectKey.replace(/^\/+/, '');
    const ttl = Math.min(3600, Math.max(30, params.expiresInSeconds ?? 120));

    try {
      const signedUrl = await getSignedUrl(
        this.getClient(),
        new GetObjectCommand({ Bucket: bucket, Key: cleanKey }),
        { expiresIn: ttl }
      );
      return { signedUrl, expiresInSeconds: ttl };
    } catch (err: any) {
      logger.error(
        { err: err?.message, bucket, objectKey: cleanKey },
        'AWS S3 signed URL generation failed'
      );
      throw new AppError('Failed to generate signed document URL.', 502, 'STORAGE_SIGN_FAILED');
    }
  }

  public async deleteObject(params: { bucket?: string; objectKey: string }): Promise<void> {
    const bucket = (params.bucket || this.getDefaultBucket()).trim();
    if (!bucket) return;

    const cleanKey = params.objectKey.replace(/^\/+/, '');
    try {
      await this.getClient().send(
        new DeleteObjectCommand({ Bucket: bucket, Key: cleanKey })
      );
    } catch (err: any) {
      logger.warn(
        { err: err?.message, bucket, objectKey: cleanKey },
        'AWS S3 object deletion failed'
      );
    }
  }
}

export const s3StorageService = new S3StorageService();
