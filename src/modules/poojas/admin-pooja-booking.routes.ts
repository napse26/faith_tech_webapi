import { Router } from 'express';
import { adminPoojaController } from './admin-pooja.controller';
import { authenticateAdmin, requirePermission } from '../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../common/middleware/admin-audit.middleware';
import { validate } from '../../common/middleware/validate';
import {
  adminAssignPriestSchema,
  adminUpdateBookingStatusSchema,
  adminSetLiveSessionSchema,
  adminProcessRefundSchema
} from './pooja.schemas';

const router = Router();

// Protect all admin booking endpoints
router.use(authenticateAdmin, auditAdminWrites('pooja_bookings'));

// Bookings management
router.get('/', requirePermission('pooja_bookings.read'), adminPoojaController.listBookings);
router.get('/:bookingId', requirePermission('pooja_bookings.read'), adminPoojaController.getBookingDetails);
router.get('/:bookingId/audit', requirePermission('pooja_bookings.read'), adminPoojaController.getBookingAudit);

router.post(
  '/:bookingId/assign-priest',
  requirePermission('pooja_bookings.manage'),
  validate({ body: adminAssignPriestSchema }),
  adminPoojaController.assignPriest
);
router.patch(
  '/:bookingId/status',
  requirePermission('pooja_bookings.manage'),
  validate({ body: adminUpdateBookingStatusSchema }),
  adminPoojaController.updateBookingStatus
);
router.patch(
  '/:bookingId/live-stream',
  requirePermission('pooja_bookings.manage'),
  validate({ body: adminSetLiveSessionSchema }),
  adminPoojaController.setLiveSession
);
router.post(
  '/:bookingId/refund',
  requirePermission('pooja_bookings.refund'),
  validate({ body: adminProcessRefundSchema }),
  adminPoojaController.processRefund
);

export const adminPoojaBookingRoutes = router;
