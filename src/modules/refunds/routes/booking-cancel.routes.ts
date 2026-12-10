import { Router } from 'express';
import { authenticateCustomer } from '../../../common/middleware/auth.middleware';
import { validate } from '../../../common/middleware/validate';
import { refundController } from '../controllers/refund.controller';
import { cancelBookingRefundSchema } from '../validators/refund.validator';

const router = Router();

router.use(authenticateCustomer);

router.post(
  '/:bookingId/cancel',
  validate({ body: cancelBookingRefundSchema }),
  refundController.cancelBooking
);

export const bookingCancelRoutes = router;
