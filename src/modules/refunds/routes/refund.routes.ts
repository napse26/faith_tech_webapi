import { Router } from 'express';
import { authenticate } from '../../../common/middleware/auth.middleware';
import { refundController } from '../controllers/refund.controller';

const router = Router();

router.use(authenticate);

router.get('/eligibility/:bookingId', refundController.getEligibility);

export const refundRoutes = router;
