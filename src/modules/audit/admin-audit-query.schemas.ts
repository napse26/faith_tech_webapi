import { z } from 'zod';

export const auditIdParamSchema = z.object({
  auditId: z.string().uuid('auditId must be a valid UUID'),
});

export const listAuditLogsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  sort: z.enum(['asc', 'desc']).default('desc'),
  module: z.string().trim().max(60).optional(),
  action: z.string().trim().max(120).optional(),
  adminUserId: z.string().regex(/^\d+$/, 'adminUserId must be numeric').optional(),
  actorSearch: z.string().trim().max(120).optional(),
  entityType: z.string().trim().max(80).optional(),
  entityId: z.string().trim().max(120).optional(),
  ipAddress: z.string().trim().max(45).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
