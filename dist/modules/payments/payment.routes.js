"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paymentRoutes = void 0;
const express_1 = require("express");
const payment_controller_1 = require("./payment.controller");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const validate_1 = require("../../common/middleware/validate");
const wallet_schemas_1 = require("../wallet/wallet.schemas");
const router = (0, express_1.Router)();
// 1. Webhook endpoint (unauthenticated from payment gateway with signature header)
router.post('/webhooks/:provider', payment_controller_1.paymentController.handleWebhook);
// 2. Authenticated customer payment routes
router.use(auth_middleware_1.authenticateCustomer);
router.post('/orders', (0, validate_1.validate)({ body: wallet_schemas_1.topupOrderSchema }), payment_controller_1.paymentController.createOrder);
router.get('/orders/:id', payment_controller_1.paymentController.getOrder);
router.post('/verify', (0, validate_1.validate)({ body: wallet_schemas_1.verifyTopupSchema }), payment_controller_1.paymentController.verifyPayment);
router.get('/transactions/:id', payment_controller_1.paymentController.getPaymentTransaction);
exports.paymentRoutes = router;
