import { Router } from 'express';
import { adminWalletController } from './admin-wallet.controller';
import { authenticateAdmin, requirePermission } from '../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../common/middleware/admin-audit.middleware';
import { validate } from '../../common/middleware/validate';
import { adminAdjustmentSchema, reviewRefundSchema } from '../wallet/wallet.schemas';

const router = Router();

router.use(authenticateAdmin, auditAdminWrites('wallets'));

// 1. Wallets Search & Customer Management
router.get('/wallets', requirePermission('wallets.read'), adminWalletController.getWallets);
router.get('/wallets/:userId', requirePermission('wallets.read'), adminWalletController.getWalletDetails);
router.post('/wallets/:userId/credit', requirePermission('wallets.credit'), validate({ body: adminAdjustmentSchema }), adminWalletController.creditWallet);
router.post('/wallets/:userId/debit', requirePermission('wallets.debit'), validate({ body: adminAdjustmentSchema }), adminWalletController.debitWallet);
router.post('/wallets/:userId/block', requirePermission('wallets.block'), adminWalletController.blockWallet);
router.post('/wallets/:userId/unblock', requirePermission('wallets.block'), adminWalletController.unblockWallet);

// 2. Transactions & Refunds
router.get('/wallet/transactions', requirePermission('wallets.read'), adminWalletController.getAllTransactions);
router.get('/wallet/refunds', requirePermission('wallets.read'), adminWalletController.getRefunds);
router.post('/wallet/refunds/:id/approve', requirePermission('wallets.refunds.review'), adminWalletController.approveRefund);
router.post('/wallet/refunds/:id/reject', requirePermission('wallets.refunds.review'), adminWalletController.rejectRefund);

// 3. Reconciliation & Financial Reports
router.get('/wallet/reconciliation', requirePermission('wallets.reconciliation.read'), adminWalletController.getReconciliation);
router.get('/wallet/reports', requirePermission('wallets.read'), adminWalletController.getFinancialReports);

export const adminWalletRoutes = router;
