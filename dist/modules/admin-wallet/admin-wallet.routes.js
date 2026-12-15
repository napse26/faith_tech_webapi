"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminWalletRoutes = void 0;
const express_1 = require("express");
const admin_wallet_controller_1 = require("./admin-wallet.controller");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const validate_1 = require("../../common/middleware/validate");
const wallet_schemas_1 = require("../wallet/wallet.schemas");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateAdmin, (0, auth_middleware_1.requireRole)('ADMIN', 'SUPER_ADMIN', 'FINANCE_ADMIN'));
// 1. Wallets Search & Customer Management
router.get('/wallets', admin_wallet_controller_1.adminWalletController.getWallets);
router.get('/wallets/:userId', admin_wallet_controller_1.adminWalletController.getWalletDetails);
router.post('/wallets/:userId/credit', (0, validate_1.validate)({ body: wallet_schemas_1.adminAdjustmentSchema }), admin_wallet_controller_1.adminWalletController.creditWallet);
router.post('/wallets/:userId/debit', (0, validate_1.validate)({ body: wallet_schemas_1.adminAdjustmentSchema }), admin_wallet_controller_1.adminWalletController.debitWallet);
router.post('/wallets/:userId/block', admin_wallet_controller_1.adminWalletController.blockWallet);
router.post('/wallets/:userId/unblock', admin_wallet_controller_1.adminWalletController.unblockWallet);
// 2. Transactions & Refunds
router.get('/wallet/transactions', admin_wallet_controller_1.adminWalletController.getAllTransactions);
router.get('/wallet/refunds', admin_wallet_controller_1.adminWalletController.getRefunds);
router.post('/wallet/refunds/:id/approve', admin_wallet_controller_1.adminWalletController.approveRefund);
router.post('/wallet/refunds/:id/reject', admin_wallet_controller_1.adminWalletController.rejectRefund);
// 3. Reconciliation & Financial Reports
router.get('/wallet/reconciliation', admin_wallet_controller_1.adminWalletController.getReconciliation);
router.get('/wallet/reports', admin_wallet_controller_1.adminWalletController.getFinancialReports);
exports.adminWalletRoutes = router;
