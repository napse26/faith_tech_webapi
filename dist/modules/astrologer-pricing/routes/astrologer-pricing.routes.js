"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.astrologerPricingRoutes = void 0;
const express_1 = require("express");
const auth_middleware_1 = require("../../../common/middleware/auth.middleware");
const validate_1 = require("../../../common/middleware/validate");
const maker_checker_middleware_1 = require("../middleware/maker-checker.middleware");
const astrologer_pricing_controller_1 = require("../controllers/astrologer-pricing.controller");
const pricing_validator_1 = require("../validators/pricing.validator");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateAstrologer, auth_middleware_1.requireSelectedAstrologer, maker_checker_middleware_1.requirePricingMaker);
// 1. Get current approved service pricing
router.get('/', astrologer_pricing_controller_1.astrologerPricingController.getCurrentPricing);
// 2. Submit new offer price
router.post('/submit', (0, validate_1.validate)({ body: pricing_validator_1.submitOfferPriceSchema }), astrologer_pricing_controller_1.astrologerPricingController.submitOfferPrice);
// 4, 5, 6. Pricing request tracking & cancellation (MUST precede /:serviceType!)
router.get('/requests', (0, validate_1.validate)({ query: pricing_validator_1.astrologerPricingRequestsQuerySchema }), astrologer_pricing_controller_1.astrologerPricingController.getMyRequests);
router.get('/requests/:requestId', astrologer_pricing_controller_1.astrologerPricingController.getMyRequestDetails);
router.post('/requests/:requestId/cancel', (0, validate_1.validate)({ body: pricing_validator_1.cancelPricingRequestSchema }), astrologer_pricing_controller_1.astrologerPricingController.cancelRequest);
// 3. Update existing service offer price (Maker proposal)
router.put('/:serviceType', (0, validate_1.validate)({ body: pricing_validator_1.updateOfferPriceSchema }), astrologer_pricing_controller_1.astrologerPricingController.updateOfferPrice);
exports.astrologerPricingRoutes = router;
