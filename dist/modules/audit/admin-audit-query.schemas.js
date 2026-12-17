"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.listAuditLogsQuerySchema = exports.auditIdParamSchema = void 0;
const zod_1 = require("zod");
exports.auditIdParamSchema = zod_1.z.object({
    auditId: zod_1.z.string().uuid('auditId must be a valid UUID'),
});
exports.listAuditLogsQuerySchema = zod_1.z.object({
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(25),
    sort: zod_1.z.enum(['asc', 'desc']).default('desc'),
    module: zod_1.z.string().trim().max(60).optional(),
    action: zod_1.z.string().trim().max(120).optional(),
    adminUserId: zod_1.z.string().regex(/^\d+$/, 'adminUserId must be numeric').optional(),
    actorSearch: zod_1.z.string().trim().max(120).optional(),
    entityType: zod_1.z.string().trim().max(80).optional(),
    entityId: zod_1.z.string().trim().max(120).optional(),
    ipAddress: zod_1.z.string().trim().max(45).optional(),
    from: zod_1.z.coerce.date().optional(),
    to: zod_1.z.coerce.date().optional(),
});
