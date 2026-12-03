"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.customerPricingController = exports.CustomerPricingController = void 0;
const api_response_1 = require("../../../common/types/api-response");
const app_error_1 = require("../../../common/errors/app-error");
const pricing_service_1 = require("../services/pricing.service");
class CustomerPricingController {
    /**
     * GET /api/v1/astrologers/:id/services
     */
    async getAstrologerServices(req, res, next) {
        try {
            const rawId = String(req.params.id || '').trim();
            if (!/^\d+$/.test(rawId)) {
                throw new app_error_1.BadRequestError('Invalid astrologer ID', 'INVALID_ASTROLOGER_ID');
            }
            const services = await pricing_service_1.astrologerPricingService.getPublicAstrologerServices(BigInt(rawId));
            res.status(200).json((0, api_response_1.createSuccessResponse)({
                astrologerId: Number(rawId),
                services
            }, 'Astrologer services and approved pricing retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
}
exports.CustomerPricingController = CustomerPricingController;
exports.customerPricingController = new CustomerPricingController();
