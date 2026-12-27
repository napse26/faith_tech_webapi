"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminAuditService = exports.AdminAuditService = void 0;
exports.sanitizeAuditPayload = sanitizeAuditPayload;
exports.extractAdminAuditContext = extractAdminAuditContext;
const client_1 = require("@prisma/client");
const database_1 = require("../../config/database");
const logger_1 = require("../../common/utils/logger");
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
/**
 * Recursively strips sensitive credential/token keys and converts BigInt to string for JSONB storage.
 */
function sanitizeAuditPayload(value, depth = 0) {
    if (value === null || value === undefined)
        return null;
    if (depth > 8)
        return '[TRUNCATED]';
    if (typeof value === 'bigint')
        return value.toString();
    if (value instanceof Date)
        return value.toISOString();
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        return value;
    }
    if (Array.isArray(value)) {
        return value.map((item) => sanitizeAuditPayload(item, depth + 1));
    }
    if (typeof value === 'object') {
        // Handle Prisma.Decimal cleanly
        if (typeof value.toFixed === 'function' &&
            typeof value.toNumber === 'function' &&
            value.constructor?.name === 'Decimal') {
            return value.toString();
        }
        const out = {};
        for (const [k, v] of Object.entries(value)) {
            if (SENSITIVE_KEYS.has(k.toLowerCase())) {
                out[k] = '[REDACTED]';
            }
            else {
                out[k] = sanitizeAuditPayload(v, depth + 1);
            }
        }
        return out;
    }
    return String(value);
}
function extractAdminAuditContext(req) {
    if (!req)
        return {};
    if ('headers' in req && 'method' in req) {
        const expressReq = req;
        const forwarded = expressReq.headers['x-forwarded-for'];
        const ip = (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : null) ||
            expressReq.ip ||
            null;
        const ua = typeof expressReq.headers['user-agent'] === 'string'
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
    return req;
}
class AdminAuditService {
    async record(ctxOrReq, input, tx = database_1.prisma) {
        try {
            const ctx = extractAdminAuditContext(ctxOrReq);
            const rawUserId = input.adminUserId !== undefined ? input.adminUserId : ctx.adminUserId;
            const adminUserId = rawUserId !== undefined && rawUserId !== null ? BigInt(rawUserId.toString()) : null;
            const actorIdentifier = (input.actorIdentifier !== undefined ? input.actorIdentifier : ctx.actorIdentifier) ?? null;
            await tx.admin_audit_logs.create({
                data: {
                    admin_user_id: adminUserId,
                    actor_identifier: actorIdentifier ? String(actorIdentifier).slice(0, 200) : null,
                    module: input.module.slice(0, 60),
                    action: input.action.slice(0, 120),
                    entity_type: input.entityType ? input.entityType.slice(0, 80) : null,
                    entity_id: input.entityId !== undefined && input.entityId !== null
                        ? String(input.entityId).slice(0, 120)
                        : null,
                    before_json: input.before !== undefined
                        ? sanitizeAuditPayload(input.before)
                        : client_1.Prisma.JsonNull,
                    after_json: input.after !== undefined
                        ? sanitizeAuditPayload(input.after)
                        : client_1.Prisma.JsonNull,
                    metadata_json: input.metadata !== undefined
                        ? sanitizeAuditPayload(input.metadata)
                        : client_1.Prisma.JsonNull,
                    reason: input.reason ?? null,
                    ip_address: ctx.ipAddress ? ctx.ipAddress.slice(0, 45) : null,
                    user_agent: ctx.userAgent ?? null,
                    trace_id: ctx.traceId ? ctx.traceId.slice(0, 100) : null,
                },
            });
        }
        catch (error) {
            logger_1.logger.error({ error, module: input.module, action: input.action }, 'Failed to write admin_audit_logs record');
        }
    }
}
exports.AdminAuditService = AdminAuditService;
exports.adminAuditService = new AdminAuditService();
