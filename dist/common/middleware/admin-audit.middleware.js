"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.auditAdminWrites = auditAdminWrites;
const admin_audit_service_1 = require("../../modules/audit/admin-audit.service");
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/**
 * Automatic fallback audit middleware for `/api/v1/admin/*` routers.
 * Emits an immutable `admin_audit_logs` record on any successful write (`POST`/`PUT`/`PATCH`/`DELETE` with 2xx/3xx status)
 * unless the route handler already recorded a richer before/after audit entry (`req.adminAuditRecorded = true`).
 */
function auditAdminWrites(moduleName) {
    return (req, res, next) => {
        if (!WRITE_METHODS.has(req.method.toUpperCase())) {
            next();
            return;
        }
        res.on('finish', () => {
            if (req.adminAuditRecorded)
                return;
            if (res.statusCode < 200 || res.statusCode >= 400)
                return;
            const routePath = req.route?.path
                ? `${req.baseUrl}${req.route.path}`
                : req.originalUrl.split('?')[0];
            const paramValues = Object.values(req.params || {});
            const entityId = paramValues.length > 0 ? String(paramValues[0]) : null;
            void admin_audit_service_1.adminAuditService.record(req, {
                module: moduleName,
                action: `${req.method.toUpperCase()} ${routePath}`,
                entityId,
                after: req.body && Object.keys(req.body).length > 0 ? req.body : undefined,
                reason: typeof req.body?.reason === 'string'
                    ? req.body.reason
                    : typeof req.body?.remarks === 'string'
                        ? req.body.remarks
                        : null,
                metadata: {
                    statusCode: res.statusCode,
                    query: req.query && Object.keys(req.query).length > 0 ? req.query : undefined,
                },
            });
        });
        next();
    };
}
