"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminPoliciesRoutes = exports.publicPoliciesRoutes = void 0;
const express_1 = require("express");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const admin_audit_middleware_1 = require("../../common/middleware/admin-audit.middleware");
const validate_1 = require("../../common/middleware/validate");
const api_response_1 = require("../../common/types/api-response");
const policies_service_1 = require("./policies.service");
function extractActor(req) {
    const user = req.user;
    return {
        adminUserId: user?.userId !== undefined ? BigInt(user.userId) : undefined,
        actorIdentifier: user?.email,
        ipAddress: req.ip,
        userAgent: req.get('user-agent') ?? undefined,
        traceId: req.traceId,
    };
}
// Public routes for Customer & Astrologer mobile apps
exports.publicPoliciesRoutes = (0, express_1.Router)();
exports.publicPoliciesRoutes.get('/', async (req, res, next) => {
    try {
        const audience = typeof req.query.audience === 'string' ? req.query.audience : undefined;
        const items = await policies_service_1.policiesService.listPublicPolicies(audience);
        res.status(200).json((0, api_response_1.createSuccessResponse)({ items }, 'Policies retrieved', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
exports.publicPoliciesRoutes.get('/:slug', async (req, res, next) => {
    try {
        const policy = await policies_service_1.policiesService.getPublicPolicyBySlug(String(req.params.slug));
        res.status(200).json((0, api_response_1.createSuccessResponse)(policy, 'Policy retrieved', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
// Admin CMS routes
exports.adminPoliciesRoutes = (0, express_1.Router)();
exports.adminPoliciesRoutes.use(auth_middleware_1.authenticateAdmin, (0, admin_audit_middleware_1.auditAdminWrites)('policies'));
exports.adminPoliciesRoutes.get('/', (0, auth_middleware_1.requirePermission)('settings.read'), async (req, res, next) => {
    try {
        const items = await policies_service_1.policiesService.listAdminPolicies();
        res.status(200).json((0, api_response_1.createSuccessResponse)({ items }, 'Admin policies retrieved', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
exports.adminPoliciesRoutes.put('/:slug', (0, auth_middleware_1.requirePermission)('settings.update'), (0, validate_1.validate)({ body: policies_service_1.upsertPolicySchema }), async (req, res, next) => {
    try {
        const policy = await policies_service_1.policiesService.upsertAdminPolicy(String(req.params.slug), req.body, extractActor(req));
        res.status(200).json((0, api_response_1.createSuccessResponse)(policy, 'Policy saved', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
exports.adminPoliciesRoutes.delete('/:slug', (0, auth_middleware_1.requirePermission)('settings.update'), async (req, res, next) => {
    try {
        const result = await policies_service_1.policiesService.deleteAdminPolicy(String(req.params.slug), extractActor(req));
        res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Policy deleted', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
