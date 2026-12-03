"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminPricingController = exports.AdminPricingController = void 0;
const api_response_1 = require("../../../common/types/api-response");
const pricing_service_1 = require("../services/pricing.service");
class AdminPricingController {
    /**
     * Admin API 1: GET /api/v1/admin/pricing/requests
     */
    async getRequests(req, res, next) {
        try {
            const q = req.query;
            const result = await pricing_service_1.astrologerPricingService.getAdminPricingRequests({
                status: q.status,
                astrologerId: q.astrologerId ? Number(q.astrologerId) : undefined,
                serviceType: q.serviceType,
                from: q.from,
                to: q.to,
                page: q.page ? Number(q.page) : 1,
                limit: q.limit ? Number(q.limit) : 20,
                sortBy: q.sortBy
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Pricing requests retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * Admin API 2: GET /api/v1/admin/pricing/requests/:requestId
     */
    async getRequestDetails(req, res, next) {
        try {
            const requestId = String(req.params.requestId || '');
            const result = await pricing_service_1.astrologerPricingService.getAdminPricingRequestDetails(requestId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Pricing request details retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * Admin API 3: POST /api/v1/admin/pricing/requests/:requestId/approve
     */
    async approveRequest(req, res, next) {
        try {
            const requestId = String(req.params.requestId || '');
            const result = await pricing_service_1.astrologerPricingService.approvePricingRequest(req.user.userId, requestId, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Pricing request approved and activated successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * Admin API 4: POST /api/v1/admin/pricing/requests/:requestId/reject
     */
    async rejectRequest(req, res, next) {
        try {
            const requestId = String(req.params.requestId || '');
            const result = await pricing_service_1.astrologerPricingService.rejectPricingRequest(req.user.userId, requestId, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Pricing request rejected successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * Admin API 5: GET /api/v1/admin/pricing/history
     */
    async getHistory(req, res, next) {
        try {
            const q = req.query;
            const result = await pricing_service_1.astrologerPricingService.getAdminPricingHistory({
                astrologerId: q.astrologerId ? Number(q.astrologerId) : undefined,
                serviceType: q.serviceType,
                adminId: q.adminId ? Number(q.adminId) : undefined,
                status: q.status,
                from: q.from,
                to: q.to,
                page: q.page ? Number(q.page) : 1,
                limit: q.limit ? Number(q.limit) : 20
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Pricing approval history retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * Admin API 6: GET /api/v1/admin/pricing/overview
     */
    async getOverview(req, res, next) {
        try {
            const result = await pricing_service_1.astrologerPricingService.getAdminPricingOverview();
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Admin pricing overview retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
}
exports.AdminPricingController = AdminPricingController;
exports.adminPricingController = new AdminPricingController();
