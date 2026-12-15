"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.faqController = exports.FaqController = void 0;
const faq_service_1 = require("./faq.service");
const api_response_1 = require("../../common/types/api-response");
class FaqController {
    async listPublicFaqs(req, res, next) {
        try {
            const poojaId = req.query.poojaId;
            const poojaSlug = req.query.poojaSlug;
            const includeGlobal = req.query.includeGlobal === 'true' ||
                req.query.includeGlobal === '1' ||
                req.query.includeGlobal === true;
            const result = await faq_service_1.faqService.listPublicFaqs({
                poojaId,
                poojaSlug,
                includeGlobal
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'FAQs retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async getPoojaFaqs(req, res, next) {
        try {
            const poojaIdOrSlug = (req.params.poojaIdOrSlug || req.params.poojaId);
            const includeGlobal = req.query.includeGlobal === 'true' ||
                req.query.includeGlobal === '1' ||
                req.query.includeGlobal === true;
            const result = await faq_service_1.faqService.getFaqsByPooja(poojaIdOrSlug, { includeGlobal });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Pooja FAQs retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async listAdminFaqs(req, res, next) {
        try {
            const poojaId = req.query.poojaId;
            const globalOnly = req.query.globalOnly === 'true' ||
                req.query.globalOnly === '1' ||
                req.query.globalOnly === true;
            const includeInactive = req.query.includeInactive === 'true' ||
                req.query.includeInactive === '1' ||
                req.query.includeInactive === true;
            const result = await faq_service_1.faqService.listAdminFaqs({
                poojaId,
                globalOnly,
                includeInactive
            });
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'Admin FAQs retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async createFaq(req, res, next) {
        try {
            const faq = await faq_service_1.faqService.createFaq(req.body);
            res.status(201).json((0, api_response_1.createSuccessResponse)(faq, 'FAQ created successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async updateFaq(req, res, next) {
        try {
            const faq = await faq_service_1.faqService.updateFaq(req.params.faqId, req.body);
            res.status(200).json((0, api_response_1.createSuccessResponse)(faq, 'FAQ updated successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    async deleteFaq(req, res, next) {
        try {
            const result = await faq_service_1.faqService.deleteFaq(req.params.faqId);
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, 'FAQ deleted successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
}
exports.FaqController = FaqController;
exports.faqController = new FaqController();
