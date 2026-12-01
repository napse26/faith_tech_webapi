"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.walletRoutes = void 0;
const express_1 = require("express");
const wallet_controller_1 = require("./wallet.controller");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const validate_1 = require("../../common/middleware/validate");
const wallet_schemas_1 = require("./wallet.schemas");
const router = (0, express_1.Router)();
// Public / Unauthenticated routes
router.get('/limits', wallet_controller_1.walletController.getLimits);
router.get('/recharge-plans', wallet_controller_1.walletController.getRechargePlans);
// Authenticated customer routes
router.use(auth_middleware_1.authenticate);
// 1. Balances & Overview
router.get('/', wallet_controller_1.walletController.getOverview);
router.get('/balance', wallet_controller_1.walletController.getBalance);
router.get('/accounts', wallet_controller_1.walletController.getAccounts);
// 2. Transactions & Statements
router.get('/transactions', (0, validate_1.validate)({ query: wallet_schemas_1.walletTransactionQuerySchema }), wallet_controller_1.walletController.getTransactions);
router.get('/transactions/:id', wallet_controller_1.walletController.getTransactionDetails);
router.get('/statement', (0, validate_1.validate)({ query: wallet_schemas_1.walletStatementQuerySchema }), wallet_controller_1.walletController.getStatement);
router.get('/chat-transactions', wallet_controller_1.walletController.getChatTransactions);
// 3. Holds Management (Reserve / Capture / Release)
router.get('/holds', wallet_controller_1.walletController.getHolds);
router.post('/holds', (0, validate_1.validate)({ body: wallet_schemas_1.createHoldSchema }), wallet_controller_1.walletController.createHold);
router.post('/holds/:ref/capture', (0, validate_1.validate)({ body: wallet_schemas_1.captureHoldSchema }), wallet_controller_1.walletController.captureHold);
router.post('/holds/:ref/release', (0, validate_1.validate)({ body: wallet_schemas_1.releaseHoldSchema }), wallet_controller_1.walletController.releaseHold);
// 4. Credit Lots
router.get('/credit-lots', wallet_controller_1.walletController.getCreditLots);
// 5. Refund Requests
router.post('/refund-requests', (0, validate_1.validate)({ body: wallet_schemas_1.createRefundRequestSchema }), wallet_controller_1.walletController.createRefundRequest);
router.get('/refund-requests', wallet_controller_1.walletController.getRefundRequests);
router.get('/refund-requests/:id', wallet_controller_1.walletController.getRefundRequestDetails);
router.post('/refund-requests/:id/cancel', wallet_controller_1.walletController.cancelRefundRequest);
// 6. Topup Payment Lifecycle (Backward Compatibility)
router.post('/topup/order', (0, validate_1.validate)({ body: wallet_schemas_1.topupOrderSchema }), wallet_controller_1.walletController.createTopupOrder);
router.post('/topup/verify', (0, validate_1.validate)({ body: wallet_schemas_1.verifyTopupSchema }), wallet_controller_1.walletController.verifyTopupPayment);
exports.walletRoutes = router;
