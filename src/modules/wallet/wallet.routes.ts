import { Router } from 'express';
import { walletController } from './wallet.controller';
import { authenticateCustomer } from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate';
import {
  walletTransactionQuerySchema,
  walletStatementQuerySchema,
  createHoldSchema,
  captureHoldSchema,
  releaseHoldSchema,
  createRefundRequestSchema
} from './wallet.schemas';

const router = Router();

// Public / Unauthenticated routes
router.get('/limits', walletController.getLimits);
router.get('/recharge-plans', walletController.getRechargePlans);

// Authenticated customer routes
router.use(authenticateCustomer);

// 1. Balances & Overview
router.get('/', walletController.getOverview);
router.get('/balance', walletController.getBalance);
router.get('/accounts', walletController.getAccounts);

// 2. Transactions & Statements
router.get('/transactions', validate({ query: walletTransactionQuerySchema }), walletController.getTransactions);
router.get('/transactions/:id', walletController.getTransactionDetails);
router.get('/statement', validate({ query: walletStatementQuerySchema }), walletController.getStatement);
router.get('/chat-transactions', walletController.getChatTransactions);
router.get('/receipts', walletController.getReceipts);
router.get('/receipts/:orderId', walletController.getReceiptByOrderId);

// 3. Holds Management (Reserve / Capture / Release)
router.get('/holds', walletController.getHolds);
router.post('/holds', validate({ body: createHoldSchema }), walletController.createHold);
router.post('/holds/:ref/capture', validate({ body: captureHoldSchema }), walletController.captureHold);
router.post('/holds/:ref/release', validate({ body: releaseHoldSchema }), walletController.releaseHold);

// 4. Credit Lots
router.get('/credit-lots', walletController.getCreditLots);

// 5. Refund Requests
router.post('/refund-requests', validate({ body: createRefundRequestSchema }), walletController.createRefundRequest);
router.get('/refund-requests', walletController.getRefundRequests);
router.get('/refund-requests/:id', walletController.getRefundRequestDetails);
router.post('/refund-requests/:id/cancel', walletController.cancelRefundRequest);

export const walletRoutes = router;
