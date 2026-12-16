import { Router } from 'express';
import { adminWalletController } from './admin-wallet.controller';
import { authenticateAdmin, requireRole } from '../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../common/middleware/admin-audit.middleware';
import { validate } from '../../common/middleware/validate';
import { adminAdjustmentSchema, reviewRefundSchema } from '../wallet/wallet.schemas';

const router = Router();

router.use(authenticateAdmin, requireRole('ADMIN', 'SUPER_ADMIN', 'FINANCE_ADMIN'), auditAdminWrites('wallets'));

// 1. Wallets Search & Customer Management
router.get('/wallets', adminWalletController.getWallets);
router.get('/wallets/:userId', adminWalletController.getWalletDetails);
router.post('/wallets/:userId/credit', validate({ body: adminAdjustmentSchema }), adminWalletController.creditWallet);
router.post('/wallets/:userId/debit', validate({ body: adminAdjustmentSchema }), adminWalletController.debitWallet);
router.post('/wallets/:userId/block', adminWalletController.blockWallet);
router.post('/wallets/:userId/unblock', adminWalletController.unblockWallet);

// 2. Transactions & Refunds
router.get('/wallet/transactions', adminWalletController.getAllTransactions);
router.get('/wallet/refunds', adminWalletController.getRefunds);
router.post('/wallet/refunds/:id/approve', adminWalletController.approveRefund);
router.post('/wallet/refunds/:id/reject', adminWalletController.rejectRefund);

// 3. Reconciliation & Financial Reports
router.get('/wallet/reconciliation', adminWalletController.getReconciliation);
router.get('/wallet/reports', adminWalletController.getFinancialReports);

export const adminWalletRoutes = router;
