"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.customerPricingRoutes = void 0;
const express_1 = require("express");
const customer_pricing_controller_1 = require("../controllers/customer-pricing.controller");
const router = (0, express_1.Router)();
// Public approved customer-facing service pricing endpoint
router.get('/:id(\\d+)/services', customer_pricing_controller_1.customerPricingController.getAstrologerServices);
exports.customerPricingRoutes = router;
