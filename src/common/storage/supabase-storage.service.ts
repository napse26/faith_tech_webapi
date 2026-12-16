import { AppError } from '../errors/app-error';
import { logger } from '../utils/logger';

export const DEFAULT_KYC_BUCKET = process.env.SUPABASE_KYC_BUCKET || 'kyc-documents';
export const SUPABASE_URI_PREFIX = 'supabase://';

export class StorageNotConfiguredError extends AppError {
  constructor(message = 'Private Supabase Storage is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing).') {
    super(message, 503, 'STORAGE_NOT_CONFIGURED');
  }
}

export function buildSupabaseStorageUri(bucket: string, objectKey: string): string {
  return `${SUPABASE_URI_PREFIX}${bucket}/${objectKey.replace(/^\/+/, '')}`;
}

export function parseSupabaseStorageUri(
  uriOrUrl: string
): { bucket: string; objectKey: string } | null {
  if (!uriOrUrl.startsWith(SUPABASE_URI_PREFIX)) return null;
  const rest = uriOrUrl.slice(SUPABASE_URI_PREFIX.length);
  const slashIdx = rest.indexOf('/');
  if (slashIdx <= 0) return null;
  return {
    bucket: rest.slice(0, slashIdx),
    objectKey: rest.slice(slashIdx + 1),
  };
}

export class SupabaseStorageService {
  private getConfig(): { url: string; serviceRoleKey: string } {
    const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!url || !serviceRoleKey) {
      throw new StorageNotConfiguredError();
    }
    return { url, serviceRoleKey };
  }

  public isConfigured(): boolean {
    return Boolean(
      process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    );
  }

  public async uploadPrivateObject(params: {
    bucket?: string;
    objectKey: string;
    buffer: Buffer;
    contentType: string;
  }): Promise<{ storageUri: string; bucket: string; objectKey: string }> {
    const { url, serviceRoleKey } = this.getConfig();
    const bucket = params.bucket || DEFAULT_KYC_BUCKET;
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
      logger.error(
        { status: res.status, bucket, objectKey: cleanKey, body: text.slice(0, 200) },
        'Supabase Storage upload failed'
      );
      throw new AppError('Failed to upload document to private storage.', 502, 'STORAGE_UPLOAD_FAILED');
    }

    return {
      storageUri: buildSupabaseStorageUri(bucket, cleanKey),
      bucket,
      objectKey: cleanKey,
    };
  }

  public async createSignedUrl(params: {
    bucket?: string;
    objectKey: string;
    expiresInSeconds?: number;
  }): Promise<{ signedUrl: string; expiresInSeconds: number }> {
    const { url, serviceRoleKey } = this.getConfig();
    const bucket = params.bucket || DEFAULT_KYC_BUCKET;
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
      logger.error(
        { status: res.status, bucket, objectKey: cleanKey, body: text.slice(0, 200) },
        'Supabase Storage signed URL generation failed'
      );
      throw new AppError('Failed to generate signed document URL.', 502, 'STORAGE_SIGN_FAILED');
    }

    const json = (await res.json()) as { signedURL?: string; signedUrl?: string };
    const relativeOrFull = json.signedURL || json.signedUrl || '';
    const signedUrl = relativeOrFull.startsWith('http')
      ? relativeOrFull
      : `${url}/storage/v1${relativeOrFull.startsWith('/') ? '' : '/'}${relativeOrFull}`;

    return { signedUrl, expiresInSeconds: ttl };
  }
}

export const supabaseStorageService = new SupabaseStorageService();
