import { Request } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'currentpassword',
  'newpassword',
  'totpsecret',
  'totp_secret',
  'totp_secret_encrypted',
  'totp_recovery_codes',
  'refreshtoken',
  'refresh_token',
  'refresh_token_hash',
  'accesstoken',
  'access_token',
  'token',
  'secret',
  'authorization',
  'signature',
]);

export interface AdminAuditContext {
  adminUserId?: bigint | number | string | null;
  actorIdentifier?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  traceId?: string | null;
}

export interface AdminAuditRecordInput {
  module: string;
  action: string;
  entityType?: string | null;
  entityId?: string | number | bigint | null;
  before?: unknown;
  after?: unknown;
  metadata?: unknown;
  reason?: string | null;
  adminUserId?: bigint | number | string | null;
  actorIdentifier?: string | null;
}

/**
 * Recursively strips sensitive credential/token keys and converts BigInt to string for JSONB storage.
 */
export function sanitizeAuditPayload(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (depth > 8) return '[TRUNCATED]';
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAuditPayload(item, depth + 1));
  }
  if (typeof value === 'object') {
    // Handle Prisma.Decimal cleanly
    if (
      typeof (value as any).toFixed === 'function' &&
      typeof (value as any).toNumber === 'function' &&
      (value as any).constructor?.name === 'Decimal'
    ) {
      return (value as any).toString();
    }

    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeAuditPayload(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export function extractAdminAuditContext(req?: Request | AdminAuditContext | null): AdminAuditContext {
  if (!req) return {};
  if ('headers' in req && 'method' in req) {
    const expressReq = req as Request;
    const forwarded = expressReq.headers['x-forwarded-for'];
    const ip =
      (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : null) ||
      expressReq.ip ||
      null;
    const ua =
      typeof expressReq.headers['user-agent'] === 'string'
        ? expressReq.headers['user-agent']
        : null;

    return {
      adminUserId: expressReq.user?.userId ?? null,
      actorIdentifier: expressReq.user?.mobileNumber ?? expressReq.user?.id ?? null,
      ipAddress: ip,
      userAgent: ua,
      traceId: expressReq.traceId ?? null,
    };
  }
  return req as AdminAuditContext;
}

export class AdminAuditService {
  async record(
    ctxOrReq: Request | AdminAuditContext | null | undefined,
    input: AdminAuditRecordInput,
    tx: Prisma.TransactionClient = prisma
  ): Promise<void> {
    try {
      const ctx = extractAdminAuditContext(ctxOrReq);
      const rawUserId = input.adminUserId !== undefined ? input.adminUserId : ctx.adminUserId;
      const adminUserId =
        rawUserId !== undefined && rawUserId !== null ? BigInt(rawUserId.toString()) : null;

      const actorIdentifier =
        (input.actorIdentifier !== undefined ? input.actorIdentifier : ctx.actorIdentifier) ?? null;

      await tx.admin_audit_logs.create({
        data: {
          admin_user_id: adminUserId,
          actor_identifier: actorIdentifier ? String(actorIdentifier).slice(0, 200) : null,
          module: input.module.slice(0, 60),
          action: input.action.slice(0, 120),
          entity_type: input.entityType ? input.entityType.slice(0, 80) : null,
          entity_id:
            input.entityId !== undefined && input.entityId !== null
              ? String(input.entityId).slice(0, 120)
              : null,
          before_json:
            input.before !== undefined
              ? (sanitizeAuditPayload(input.before) as Prisma.InputJsonValue)
              : Prisma.JsonNull,
          after_json:
            input.after !== undefined
              ? (sanitizeAuditPayload(input.after) as Prisma.InputJsonValue)
              : Prisma.JsonNull,
          metadata_json:
            input.metadata !== undefined
              ? (sanitizeAuditPayload(input.metadata) as Prisma.InputJsonValue)
              : Prisma.JsonNull,
          reason: input.reason ?? null,
          ip_address: ctx.ipAddress ? ctx.ipAddress.slice(0, 45) : null,
          user_agent: ctx.userAgent ?? null,
          trace_id: ctx.traceId ? ctx.traceId.slice(0, 100) : null,
        },
      });
    } catch (error) {
      logger.error(
        { error, module: input.module, action: input.action },
        'Failed to write admin_audit_logs record'
      );
    }
  }
}

export const adminAuditService = new AdminAuditService();
