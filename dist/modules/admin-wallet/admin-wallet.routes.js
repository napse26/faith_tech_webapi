"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminWalletRoutes = void 0;
const express_1 = require("express");
const admin_wallet_controller_1 = require("./admin-wallet.controller");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const admin_audit_middleware_1 = require("../../common/middleware/admin-audit.middleware");
const validate_1 = require("../../common/middleware/validate");
const wallet_schemas_1 = require("../wallet/wallet.schemas");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticateAdmin, (0, admin_audit_middleware_1.auditAdminWrites)('wallets'));
// 1. Wallets Search & Customer Management
router.get('/wallets', (0, auth_middleware_1.requirePermission)('wallets.read'), admin_wallet_controller_1.adminWalletController.getWallets);
router.get('/wallets/:userId', (0, auth_middleware_1.requirePermission)('wallets.read'), admin_wallet_controller_1.adminWalletController.getWalletDetails);
router.post('/wallets/:userId/credit', (0, auth_middleware_1.requirePermission)('wallets.credit'), (0, validate_1.validate)({ body: wallet_schemas_1.adminAdjustmentSchema }), admin_wallet_controller_1.adminWalletController.creditWallet);
router.post('/wallets/:userId/debit', (0, auth_middleware_1.requirePermission)('wallets.debit'), (0, validate_1.validate)({ body: wallet_schemas_1.adminAdjustmentSchema }), admin_wallet_controller_1.adminWalletController.debitWallet);
router.post('/wallets/:userId/block', (0, auth_middleware_1.requirePermission)('wallets.block'), admin_wallet_controller_1.adminWalletController.blockWallet);
router.post('/wallets/:userId/unblock', (0, auth_middleware_1.requirePermission)('wallets.block'), admin_wallet_controller_1.adminWalletController.unblockWallet);
// 2. Transactions & Refunds
router.get('/wallet/transactions', (0, auth_middleware_1.requirePermission)('wallets.read'), admin_wallet_controller_1.adminWalletController.getAllTransactions);
router.get('/wallet/refunds', (0, auth_middleware_1.requirePermission)('wallets.read'), admin_wallet_controller_1.adminWalletController.getRefunds);
router.post('/wallet/refunds/:id/approve', (0, auth_middleware_1.requirePermission)('wallets.refunds.review'), admin_wallet_controller_1.adminWalletController.approveRefund);
router.post('/wallet/refunds/:id/reject', (0, auth_middleware_1.requirePermission)('wallets.refunds.review'), admin_wallet_controller_1.adminWalletController.rejectRefund);
// 3. Reconciliation & Financial Reports
router.get('/wallet/reconciliation', (0, auth_middleware_1.requirePermission)('wallets.reconciliation.read'), admin_wallet_controller_1.adminWalletController.getReconciliation);
router.get('/wallet/reports', (0, auth_middleware_1.requirePermission)('wallets.read'), admin_wallet_controller_1.adminWalletController.getFinancialReports);
exports.adminWalletRoutes = router;
