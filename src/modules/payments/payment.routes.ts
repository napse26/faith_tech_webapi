import { Router } from 'express';
import { paymentController } from './payment.controller';
import { authenticateCustomer } from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate';
import { topupOrderSchema, verifyTopupSchema } from '../wallet/wallet.schemas';

const router = Router();

// 1. Webhook endpoint (unauthenticated from payment gateway with signature header)
router.post('/webhooks/:provider', paymentController.handleWebhook);

// 2. Authenticated customer payment routes
router.use(authenticateCustomer);

router.post('/orders', validate({ body: topupOrderSchema }), paymentController.createOrder);
router.get('/orders/:id', paymentController.getOrder);
router.post('/verify', validate({ body: verifyTopupSchema }), paymentController.verifyPayment);
router.get('/transactions/:id', paymentController.getPaymentTransaction);

export const paymentRoutes = router;
