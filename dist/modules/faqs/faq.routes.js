"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.faqRoutes = void 0;
const express_1 = require("express");
const faq_controller_1 = require("./faq.controller");
const validate_1 = require("../../common/middleware/validate");
const faq_schemas_1 = require("./faq.schemas");
const router = (0, express_1.Router)();
/**
 * Centralized FAQ Endpoints (Public)
 * - GET /api/v1/faqs?poojaId=<uuid-or-slug>&includeGlobal=true|false
 * - GET /api/v1/faqs/poojas/:poojaIdOrSlug?includeGlobal=true|false
 */
router.get('/', (0, validate_1.validate)({ query: faq_schemas_1.listPublicFaqsQuerySchema }), faq_controller_1.faqController.listPublicFaqs);
router.get('/poojas/:poojaIdOrSlug', (0, validate_1.validate)({ query: faq_schemas_1.getPoojaFaqsQuerySchema }), faq_controller_1.faqController.getPoojaFaqs);
exports.faqRoutes = router;
