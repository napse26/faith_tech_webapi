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
            const data = await admin_dashboard_service_1.adminDashboardService.getPendingActions();
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Pending actions retrieved', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async getInsights(req, res, next) {
        try {
            const range = typeof req.query.range === 'string' ? req.query.range : '30d';
            const data = await admin_dashboard_service_1.adminDashboardService.getInsights(range);
            res.status(200).json((0, api_response_1.createSuccessResponse)(data, 'Dashboard insights retrieved', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
}
exports.AdminDashboardController = AdminDashboardController;
exports.adminDashboardController = new AdminDashboardController();
