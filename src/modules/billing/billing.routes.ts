import { Router } from 'express';
import { billingController } from './billing.controller';
import { authenticate } from '../../common/middleware/auth.middleware';

const router = Router({ mergeParams: true });

router.use(authenticate);

router.post('/:id/billing/start', billingController.startBilling);
router.post('/:id/billing/pause', billingController.pauseBilling);
router.post('/:id/billing/resume', billingController.resumeBilling);
router.post('/:id/billing/stop', billingController.stopBilling);
router.get('/:id/billing', billingController.getBillingSummary);
router.get('/:id/billing/entries', billingController.getBillingEntries);

export const consultationBillingRoutes = router;
