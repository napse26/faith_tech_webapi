"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.astrologerPricingController = exports.AstrologerPricingController = void 0;
const api_response_1 = require("../../../common/types/api-response");
const pricing_service_1 = require("../services/pricing.service");
class AstrologerPricingController {
    /**
     * API 1: GET /api/v1/astrologer/pricing
     */
    async getCurrentPricing(req, res, next) {
        try {
            const result = await pricing_service_1.astrologerPricingService.getAstrologerCurrentPricing(req.user.userId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Astrologer service pricing retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * API 2: POST /api/v1/astrologer/pricing/submit
     */
    async submitOfferPrice(req, res, next) {
        try {
            const result = await pricing_service_1.astrologerPricingService.submitOfferPrice(req.user.userId, req.body, {
                supersedeExisting: true
            });
            res.status(201).json((0, api_response_1.createSuccessResponse)(result, 'Pricing request submitted successfully for admin approval', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * API 3: PUT /api/v1/astrologer/pricing/:serviceType
     */
    async updateOfferPrice(req, res, next) {
        try {
            const serviceType = String(req.params.serviceType || '');
            const result = await pricing_service_1.astrologerPricingService.submitOfferPrice(req.user.userId, {
                serviceType,
                proposedOfferPrice: req.body.proposedOfferPrice,
                reason: req.body.reason,
                effectiveFrom: req.body.effectiveFrom,
                effectiveUntil: req.body.effectiveUntil
            }, { supersedeExisting: true });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Updated pricing proposal submitted successfully for admin approval', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * API 4: GET /api/v1/astrologer/pricing/requests
     */
    async getMyRequests(req, res, next) {
        try {
            const q = req.query;
            const result = await pricing_service_1.astrologerPricingService.getMyPricingRequests(req.user.userId, {
                status: q.status,
                serviceType: q.serviceType,
                page: q.page ? Number(q.page) : 1,
                limit: q.limit ? Number(q.limit) : 20
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Astrologer pricing requests retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * API 5: GET /api/v1/astrologer/pricing/requests/:requestId
     */
    async getMyRequestDetails(req, res, next) {
        try {
            const requestId = String(req.params.requestId || '');
            const result = await pricing_service_1.astrologerPricingService.getMyPricingRequestDetails(req.user.userId, requestId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Pricing request details retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * API 6: POST /api/v1/astrologer/pricing/requests/:requestId/cancel
     */
    async cancelRequest(req, res, next) {
        try {
            const requestId = String(req.params.requestId || '');
            const result = await pricing_service_1.astrologerPricingService.cancelPendingRequest(req.user.userId, requestId, req.body?.reason);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Pending pricing request cancelled successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
}
exports.AstrologerPricingController = AstrologerPricingController;
exports.astrologerPricingController = new AstrologerPricingController();
