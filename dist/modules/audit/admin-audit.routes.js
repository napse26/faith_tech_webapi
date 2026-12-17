"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminAuditRoutes = void 0;
const express_1 = require("express");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const validate_1 = require("../../common/middleware/validate");
const admin_audit_query_schemas_1 = require("./admin-audit-query.schemas");
const admin_audit_query_service_1 = require("./admin-audit-query.service");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateAdmin);
router.get('/', (0, auth_middleware_1.requireAnyPermission)('audit_logs.read.all', 'audit_logs.read.scoped'), (0, validate_1.validate)({ query: admin_audit_query_schemas_1.listAuditLogsQuerySchema }), async (req, res, next) => {
    try {
        const data = await admin_audit_query_service_1.adminAuditQueryService.listAuditLogs(req, req.query);
        res.json({ success: true, data });
    }
    catch (err) {
        next(err);
    }
});
router.get('/export', (0, auth_middleware_1.requirePermission)('audit_logs.export'), (0, auth_middleware_1.requireAnyPermission)('audit_logs.read.all', 'audit_logs.read.scoped'), (0, validate_1.validate)({ query: admin_audit_query_schemas_1.listAuditLogsQuerySchema }), async (req, res, next) => {
    try {
        await admin_audit_query_service_1.adminAuditQueryService.streamAuditLogsCsv(req, res, req.query);
    }
    catch (err) {
        next(err);
    }
});
router.get('/:auditId', (0, auth_middleware_1.requireAnyPermission)('audit_logs.read.all', 'audit_logs.read.scoped'), (0, validate_1.validate)({ params: admin_audit_query_schemas_1.auditIdParamSchema }), async (req, res, next) => {
    try {
        const data = await admin_audit_query_service_1.adminAuditQueryService.getAuditLogDetail(req, String(req.params.auditId));
        res.json({ success: true, data });
    }
    catch (err) {
        next(err);
    }
});
exports.adminAuditRoutes = router;
