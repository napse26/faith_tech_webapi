"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.billingController = exports.BillingController = void 0;
const billing_service_1 = require("./billing.service");
const api_response_1 = require("../../common/types/api-response");
const app_error_1 = require("../../common/errors/app-error");
class BillingController {
    async startBilling(req, res, next) {
        try {
            const sessionId = req.params.id;
            const astroId = req.body?.astrologerId || req.body?.astrologer_id;
            if (!astroId) {
                throw new app_error_1.BadRequestError('astrologerId is required to start billing', 'MISSING_ASTROLOGER_ID');
            }
            const result = await billing_service_1.consultationBillingService.startBilling(sessionId, {
                consultationType: req.body?.consultationType || req.body?.consultation_type,
                customerUserId: req.user.userId,
                astrologerId: BigInt(astroId),
                ratePerMinute: req.body.ratePerMinute ? Number(req.body.ratePerMinute) : (req.body.rate_per_minute ? Number(req.body.rate_per_minute) : undefined),
                reserveMinutes: req.body.reserveMinutes ? Number(req.body.reserveMinutes) : (req.body.max_duration_minutes ? Number(req.body.max_duration_minutes) : undefined)
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Consultation billing started successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    getActor(req) {
        return {
            userId: req.user.userId,
            tokenType: req.user.tokenType
        };
    }
    async pauseBilling(req, res, next) {
        try {
            const sessionId = req.params.id;
            const result = await billing_service_1.consultationBillingService.pauseBilling(sessionId, this.getActor(req));
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Consultation billing paused', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async resumeBilling(req, res, next) {
        try {
            const sessionId = req.params.id;
            const result = await billing_service_1.consultationBillingService.resumeBilling(sessionId, this.getActor(req));
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Consultation billing resumed', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async stopBilling(req, res, next) {
        try {
            const sessionId = req.params.id;
            const result = await billing_service_1.consultationBillingService.stopBilling(sessionId, this.getActor(req), req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Consultation billing stopped and settled', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async getBillingSummary(req, res, next) {
        try {
            const sessionId = req.params.id;
            const result = await billing_service_1.consultationBillingService.getBillingSummary(sessionId, this.getActor(req));
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Consultation billing summary retrieved', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async getBillingEntries(req, res, next) {
        try {
            const sessionId = req.params.id;
            const result = await billing_service_1.consultationBillingService.getBillingEntries(sessionId, this.getActor(req));
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Consultation billing entries retrieved', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
}
exports.BillingController = BillingController;
exports.billingController = new BillingController();
