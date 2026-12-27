import { Router } from 'express';
import { authenticateAdmin, requirePermission } from '../../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../../common/middleware/admin-audit.middleware';
import { validate } from '../../../common/middleware/validate';
import { requirePricingChecker } from '../middleware/maker-checker.middleware';
import { adminPricingController } from '../controllers/admin-pricing.controller';
import {
  approvePricingRequestSchema,
  rejectPricingRequestSchema,
  adminPricingRequestsQuerySchema,
  adminPricingHistoryQuerySchema
} from '../validators/pricing.validator';

const router = Router();

router.use(authenticateAdmin, auditAdminWrites('pricing'));

router.get('/overview', requirePermission('pricing.read'), adminPricingController.getOverview);
router.get(
  '/history',
  requirePermission('pricing.read'),
  validate({ query: adminPricingHistoryQuerySchema }),
  adminPricingController.getHistory
);
router.get(
  '/requests',
  requirePermission('pricing.read'),
  validate({ query: adminPricingRequestsQuerySchema }),
  adminPricingController.getRequests
);
router.get('/requests/:requestId', requirePermission('pricing.read'), adminPricingController.getRequestDetails);
router.post(
  '/requests/:requestId/approve',
  requirePricingChecker,
  validate({ body: approvePricingRequestSchema }),
  adminPricingController.approveRequest
);
router.post(
  '/requests/:requestId/reject',
  requirePricingChecker,
  validate({ body: rejectPricingRequestSchema }),
  adminPricingController.rejectRequest
);

export const adminPricingRoutes = router;
