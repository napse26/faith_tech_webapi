import { Router } from 'express';
import { authenticateAdmin } from '../../../common/middleware/auth.middleware';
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

router.use(authenticateAdmin, requirePricingChecker, auditAdminWrites('pricing'));

router.get('/overview', adminPricingController.getOverview);
router.get(
  '/history',
  validate({ query: adminPricingHistoryQuerySchema }),
  adminPricingController.getHistory
);
router.get(
  '/requests',
  validate({ query: adminPricingRequestsQuerySchema }),
  adminPricingController.getRequests
);
router.get('/requests/:requestId', adminPricingController.getRequestDetails);
router.post(
  '/requests/:requestId/approve',
  validate({ body: approvePricingRequestSchema }),
  adminPricingController.approveRequest
);
router.post(
  '/requests/:requestId/reject',
  validate({ body: rejectPricingRequestSchema }),
  adminPricingController.rejectRequest
);

export const adminPricingRoutes = router;
