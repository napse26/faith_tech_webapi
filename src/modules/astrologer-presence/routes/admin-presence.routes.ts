import { Router } from 'express';
import { authenticateAdmin, requireRole } from '../../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../../common/middleware/admin-audit.middleware';
import { validate } from '../../../common/middleware/validate';
import { adminPresenceController } from '../controllers/admin-presence.controller';
import {
  adminPresenceQuerySchema,
  adminPresenceHistoryQuerySchema,
  adminOverrideAvailabilitySchema
} from '../validators/presence.validator';

const router = Router();

// Admin RBAC protection
router.use(authenticateAdmin, requireRole('ADMIN', 'SUPER_ADMIN'), auditAdminWrites('astrologers'));

router.get(
  '/presence',
  validate({ query: adminPresenceQuerySchema }),
  adminPresenceController.listLivePresences
);

router.get('/presence/analytics', adminPresenceController.getAnalytics);

router.get(
  '/:id(\\d+)/presence/history',
  validate({ query: adminPresenceHistoryQuerySchema }),
  adminPresenceController.getHistory
);

router.put(
  '/:id(\\d+)/presence/availability',
  validate({ body: adminOverrideAvailabilitySchema }),
  adminPresenceController.overrideAvailability
);

export const adminPresenceRoutes = router;
