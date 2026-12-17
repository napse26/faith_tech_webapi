"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminAuditQueryService = exports.AdminAuditQueryService = void 0;
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const permission_catalogue_1 = require("../admin-rbac/permission-catalogue");
const admin_audit_service_1 = require("./admin-audit.service");
const PERM_KEY_TO_MODULE = new Map(permission_catalogue_1.ADMIN_PERMISSION_CATALOGUE.map((p) => [p.key, p.module]));
function escapeCsvCell(value) {
    if (value === null || value === undefined)
        return '';
    let str = String(value);
    // Neutralize CSV formula injection in Excel/Sheets
    if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
    }
    if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}
class AdminAuditQueryService {
    resolveAuditScope(permissions = []) {
        const permSet = new Set(permissions);
        if (permSet.has('audit_logs.read.all')) {
            return { mode: 'ALL', allowedModules: null };
        }
        if (permSet.has('audit_logs.read.scoped')) {
            const modules = new Set();
            for (const key of permSet) {
                const mod = PERM_KEY_TO_MODULE.get(key);
                if (mod && mod !== 'audit_logs') {
                    modules.add(mod);
                }
            }
            return { mode: 'SCOPED', allowedModules: Array.from(modules).sort() };
        }
        throw new app_error_1.ForbiddenError('Missing audit_logs.read.all or audit_logs.read.scoped permission.', 'INSUFFICIENT_PERMISSION');
    }
    buildWhereClause(filters, scope) {
        const where = {};
        if (scope.mode === 'SCOPED') {
            const allowed = scope.allowedModules || [];
            if (filters.module && !allowed.includes(filters.module)) {
                throw new app_error_1.ForbiddenError(`Audit logs for module '${filters.module}' are outside your group permission scope.`, 'AUDIT_MODULE_OUT_OF_SCOPE');
            }
            if (allowed.length === 0) {
                return { where, emptyBecauseNoModules: true };
            }
            where.module = filters.module ? filters.module : { in: allowed };
        }
        else if (filters.module) {
            where.module = filters.module;
        }
        if (filters.action) {
            where.action = { contains: filters.action, mode: 'insensitive' };
        }
        if (filters.adminUserId) {
            where.admin_user_id = BigInt(filters.adminUserId);
        }
        if (filters.entityType) {
            where.entity_type = filters.entityType;
        }
        if (filters.entityId) {
            where.entity_id = filters.entityId;
        }
        if (filters.ipAddress) {
            where.ip_address = filters.ipAddress;
        }
        if (filters.from || filters.to) {
            const createdAtFilter = {};
            if (filters.from)
                createdAtFilter.gte = filters.from;
            if (filters.to)
                createdAtFilter.lte = filters.to;
            where.created_at = createdAtFilter;
        }
        if (filters.actorSearch) {
            where.OR = [
                { actor_identifier: { contains: filters.actorSearch, mode: 'insensitive' } },
                { users: { full_name: { contains: filters.actorSearch, mode: 'insensitive' } } },
                { users: { email: { contains: filters.actorSearch, mode: 'insensitive' } } },
            ];
        }
        return { where, emptyBecauseNoModules: false };
    }
    async listAuditLogs(req, query) {
        const scope = this.resolveAuditScope(req.user?.permissions);
        const { where, emptyBecauseNoModules } = this.buildWhereClause(query, scope);
        if (emptyBecauseNoModules) {
            return {
                items: [],
                total: 0,
                page: query.page,
                limit: query.limit,
                totalPages: 1,
                scopeMode: scope.mode,
            };
        }
        const skip = (query.page - 1) * query.limit;
        const [total, rows] = await Promise.all([
            database_1.prisma.admin_audit_logs.count({ where }),
            database_1.prisma.admin_audit_logs.findMany({
                where,
                skip,
                take: query.limit,
                orderBy: { created_at: query.sort },
                include: {
                    users: {
                        select: { user_id: true, full_name: true, email: true },
                    },
                },
            }),
        ]);
        return {
            items: rows.map((r) => ({
                auditId: r.audit_id,
                adminUserId: r.admin_user_id ? r.admin_user_id.toString() : null,
                actorIdentifier: r.actor_identifier,
                actorName: r.users?.full_name ?? null,
                actorEmail: r.users?.email ?? null,
                module: r.module,
                action: r.action,
                entityType: r.entity_type,
                entityId: r.entity_id,
                reason: r.reason,
                ipAddress: r.ip_address,
                traceId: r.trace_id,
                createdAt: r.created_at,
            })),
            total,
            page: query.page,
            limit: query.limit,
            totalPages: Math.max(1, Math.ceil(total / query.limit)),
            scopeMode: scope.mode,
        };
    }
    async getAuditLogDetail(req, auditId) {
        const scope = this.resolveAuditScope(req.user?.permissions);
        const row = await database_1.prisma.admin_audit_logs.findUnique({
            where: { audit_id: auditId },
            include: {
                users: {
                    select: { user_id: true, full_name: true, email: true, mobile_no: true },
                },
            },
        });
        if (!row) {
            throw new app_error_1.NotFoundError('Audit log entry not found.', 'AUDIT_LOG_NOT_FOUND');
        }
        if (scope.mode === 'SCOPED' &&
            !(scope.allowedModules || []).includes(row.module)) {
            throw new app_error_1.ForbiddenError(`Audit log entry belongs to module '${row.module}', outside your group permission scope.`, 'AUDIT_MODULE_OUT_OF_SCOPE');
        }
        return {
            auditId: row.audit_id,
            adminUserId: row.admin_user_id ? row.admin_user_id.toString() : null,
            actorIdentifier: row.actor_identifier,
            actor: row.users
                ? {
                    userId: row.users.user_id.toString(),
                    fullName: row.users.full_name,
                    email: row.users.email,
                    mobileNo: row.users.mobile_no,
                }
                : null,
            module: row.module,
            action: row.action,
            entityType: row.entity_type,
            entityId: row.entity_id,
            beforeJson: row.before_json,
            afterJson: row.after_json,
            metadataJson: row.metadata_json,
            reason: row.reason,
            ipAddress: row.ip_address,
            userAgent: row.user_agent,
            traceId: row.trace_id,
            createdAt: row.created_at,
        };
    }
    async streamAuditLogsCsv(req, res, query) {
        const scope = this.resolveAuditScope(req.user?.permissions);
        const { where, emptyBecauseNoModules } = this.buildWhereClause(query, scope);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="admin-audit-logs-${new Date().toISOString().slice(0, 10)}.csv"`);
        res.write('audit_id,created_at,module,action,admin_user_id,actor_identifier,actor_name,entity_type,entity_id,ip_address,reason,trace_id\n');
        let exportedCount = 0;
        if (!emptyBecauseNoModules) {
            const BATCH_SIZE = 500;
            let skip = 0;
            while (true) {
                const batch = await database_1.prisma.admin_audit_logs.findMany({
                    where,
                    skip,
                    take: BATCH_SIZE,
                    orderBy: { created_at: query.sort },
                    include: {
                        users: { select: { full_name: true } },
                    },
                });
                if (batch.length === 0)
                    break;
                for (const r of batch) {
                    const line = [
                        escapeCsvCell(r.audit_id),
                        escapeCsvCell(r.created_at.toISOString()),
                        escapeCsvCell(r.module),
                        escapeCsvCell(r.action),
                        escapeCsvCell(r.admin_user_id ? r.admin_user_id.toString() : ''),
                        escapeCsvCell(r.actor_identifier),
                        escapeCsvCell(r.users?.full_name),
                        escapeCsvCell(r.entity_type),
                        escapeCsvCell(r.entity_id),
                        escapeCsvCell(r.ip_address),
                        escapeCsvCell(r.reason),
                        escapeCsvCell(r.trace_id),
                    ].join(',');
                    res.write(`${line}\n`);
                    exportedCount++;
                }
                if (batch.length < BATCH_SIZE)
                    break;
                skip += BATCH_SIZE;
            }
        }
        await admin_audit_service_1.adminAuditService.record(req, {
            module: 'audit_logs',
            action: 'audit_logs.exported',
            entityType: 'admin_audit_logs',
            metadata: {
                scopeMode: scope.mode,
                exportedCount,
                filters: {
                    module: query.module ?? null,
                    action: query.action ?? null,
                    adminUserId: query.adminUserId ?? null,
                    entityType: query.entityType ?? null,
                    from: query.from ? query.from.toISOString() : null,
                    to: query.to ? query.to.toISOString() : null,
                },
            },
        });
        res.end();
        return exportedCount;
    }
}
exports.AdminAuditQueryService = AdminAuditQueryService;
exports.adminAuditQueryService = new AdminAuditQueryService();
