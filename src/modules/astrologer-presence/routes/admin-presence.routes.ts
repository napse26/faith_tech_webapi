import { Router } from 'express';
import { authenticateAdmin, requirePermission } from '../../../common/middleware/auth.middleware';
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
router.use(authenticateAdmin, auditAdminWrites('astrologers'));

router.get(
  '/presence',
  requirePermission('presence.read'),
  validate({ query: adminPresenceQuerySchema }),
  adminPresenceController.listLivePresences
);

router.get('/presence/analytics', requirePermission('presence.read'), adminPresenceController.getAnalytics);

router.get(
  '/:id(\\d+)/presence/history',
  requirePermission('presence.read'),
  validate({ query: adminPresenceHistoryQuerySchema }),
  adminPresenceController.getHistory
);

router.put(
  '/:id(\\d+)/presence/availability',
  requirePermission('presence.override'),
  validate({ body: adminOverrideAvailabilitySchema }),
  adminPresenceController.overrideAvailability
);

export const adminPresenceRoutes = router;
