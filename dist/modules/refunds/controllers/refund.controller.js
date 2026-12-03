"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.refundController = exports.RefundController = void 0;
const api_response_1 = require("../../../common/types/api-response");
const refund_config_service_1 = require("../services/refund-config.service");
const refund_service_1 = require("../services/refund.service");
class RefundController {
    // =========================================================================
    // ADMIN REFUND CONFIGURATION APIs
    // =========================================================================
    /**
     * GET /api/v1/admin/refunds/configuration
     */
    async getConfiguration(req, res, next) {
        try {
            const result = await refund_config_service_1.refundConfigService.getActiveConfiguration();
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund configuration retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * PUT /api/v1/admin/refunds/configuration
     */
    async updateConfiguration(req, res, next) {
        try {
            const result = await refund_config_service_1.refundConfigService.updateConfiguration(req.user.userId, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund configuration updated successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * GET /api/v1/admin/refunds/configuration/history
     */
    async getConfigurationHistory(req, res, next) {
        try {
            const q = req.query;
            const result = await refund_config_service_1.refundConfigService.getConfigurationHistory({
                page: q.page ? Number(q.page) : 1,
                limit: q.limit ? Number(q.limit) : 20
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund configuration history retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    // =========================================================================
    // CUSTOMER ELIGIBILITY & CANCELLATION APIs
    // =========================================================================
    /**
     * GET /api/v1/refunds/eligibility/:bookingId
     */
    async getEligibility(req, res, next) {
        try {
            const bookingId = String(req.params.bookingId || '');
            const result = await refund_service_1.refundService.getRefundEligibility(req.user.userId, bookingId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund eligibility calculated successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * POST /api/v1/bookings/:bookingId/cancel
     */
    async cancelBooking(req, res, next) {
        try {
            const bookingId = String(req.params.bookingId || '');
            const result = await refund_service_1.refundService.cancelBookingWithRefund(req.user.userId, bookingId, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, result.message, req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    // =========================================================================
    // ADMIN REFUND MANAGEMENT APIs
    // =========================================================================
    /**
     * GET /api/v1/admin/refunds
     */
    async listAdminRefunds(req, res, next) {
        try {
            const q = req.query;
            const result = await refund_service_1.refundService.listAdminRefunds({
                method: q.method,
                status: q.status,
                customerId: q.customerId ? Number(q.customerId) : undefined,
                bookingId: q.bookingId,
                from: q.from,
                to: q.to,
                page: q.page ? Number(q.page) : 1,
                limit: q.limit ? Number(q.limit) : 20
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refunds retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * GET /api/v1/admin/refunds/summary
     */
    async getAdminSummary(req, res, next) {
        try {
            const result = await refund_service_1.refundService.getAdminRefundSummary();
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund summary retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * GET /api/v1/admin/refunds/:refundId
     */
    async getAdminRefundDetails(req, res, next) {
        try {
            const refundId = String(req.params.refundId || '');
            const result = await refund_service_1.refundService.getAdminRefundDetails(refundId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund details retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * POST /api/v1/admin/refunds/:refundId/approve
     */
    async approveRefund(req, res, next) {
        try {
            const refundId = String(req.params.refundId || '');
            const result = await refund_service_1.refundService.adminApproveRefund(req.user.userId, refundId, req.body?.remarks);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund approved and processed successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * POST /api/v1/admin/refunds/:refundId/reject
     */
    async rejectRefund(req, res, next) {
        try {
            const refundId = String(req.params.refundId || '');
            const result = await refund_service_1.refundService.adminRejectRefund(req.user.userId, refundId, req.body.rejectionReason);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund request rejected successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * POST /api/v1/admin/refunds/:refundId/retry
     */
    async retryRefund(req, res, next) {
        try {
            const refundId = String(req.params.refundId || '');
            const result = await refund_service_1.refundService.adminRetryRefund(req.user.userId, refundId, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund retry executed successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * POST /api/v1/admin/refunds/:refundId/settle
     */
    async settleRefund(req, res, next) {
        try {
            const refundId = String(req.params.refundId || '');
            const result = await refund_service_1.refundService.adminSettleRefund(req.user.userId, refundId, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Refund settlement recorded successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
}
exports.RefundController = RefundController;
exports.refundController = new RefundController();
