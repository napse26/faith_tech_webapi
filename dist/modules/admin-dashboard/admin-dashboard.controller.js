"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminDashboardController = exports.AdminDashboardController = void 0;
const api_response_1 = require("../../common/types/api-response");
const admin_dashboard_service_1 = require("./admin-dashboard.service");
class AdminDashboardController {
    async getOverview(req, res, next) {
        try {
            const range = typeof req.query.range === 'string' ? req.query.range : '30d';
            const data = await admin_dashboard_service_1.adminDashboardService.getOverview(range);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Dashboard overview retrieved', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async getRevenue(req, res, next) {
        try {
            const range = typeof req.query.range === 'string' ? req.query.range : '30d';
            const data = await admin_dashboard_service_1.adminDashboardService.getRevenueSeries(range);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Dashboard revenue series retrieved', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async getPendingActions(req, res, next) {
        try {
            const perms = new Set((req.adminPermissions ?? []));
            const hasAny = (keys) => perms.size === 0 || keys.some((k) => perms.has(k));
            const raw = await admin_dashboard_service_1.adminDashboardService.getPendingActions();
            const data = {
                onboardingPending: hasAny(['astrologers.read']) ? raw.onboardingPending : 0,
                kycPending: hasAny(['kyc.read', 'kyc.verify']) ? raw.kycPending : 0,
                kycOverdue24h: hasAny(['kyc.read', 'kyc.verify']) ? raw.kycOverdue24h : 0,
                pricingPending: hasAny(['pricing.read', 'pricing.approve']) ? raw.pricingPending : 0,
                refundsPending: hasAny(['refunds.read', 'wallets.refunds.review']) ? raw.refundsPending : 0,
                withdrawalsPending: hasAny(['payouts.read']) ? raw.withdrawalsPending : 0,
                ticketsOpen: hasAny(['support.read', 'tickets.read']) ? raw.ticketsOpen : 0,
                deletionsPending: hasAny(['customers.read']) ? raw.deletionsPending : 0,
                poojasUnassigned: hasAny(['pooja_bookings.read']) ? raw.poojasUnassigned : 0,
            };
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Pending actions retrieved', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async getInsights(req, res, next) {
        try {
            const range = typeof req.query.range === 'string' ? req.query.range : '30d';
            const perms = new Set((req.adminPermissions ?? []));
            const hasAny = (keys) => perms.size === 0 || keys.some((k) => perms.has(k));
            const raw = await admin_dashboard_service_1.adminDashboardService.getInsights(range);
            const data = {
                topAstrologers: hasAny(['astrologers.read']) ? raw.topAstrologers : [],
                topPoojas: hasAny(['poojas.read']) ? raw.topPoojas : [],
                recentAudits: hasAny(['audit_logs.read.all', 'audit_logs.read.scoped'])
                    ? raw.recentAudits
                    : [],
            };
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Dashboard insights retrieved', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
}
exports.AdminDashboardController = AdminDashboardController;
exports.adminDashboardController = new AdminDashboardController();
