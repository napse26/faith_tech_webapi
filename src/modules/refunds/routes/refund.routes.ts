import { Router } from 'express';
import { authenticateCustomer } from '../../../common/middleware/auth.middleware';
import { refundController } from '../controllers/refund.controller';

const router = Router();

router.use(authenticateCustomer);

router.get('/eligibility/:bookingId', refundController.getEligibility);

export const refundRoutes = router;
