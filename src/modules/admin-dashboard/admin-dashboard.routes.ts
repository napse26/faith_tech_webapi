import { Router } from 'express';
import { authenticateAdmin, requirePermission } from '../../common/middleware/auth.middleware';
import { adminDashboardController } from './admin-dashboard.controller';

const router = Router();

router.use(authenticateAdmin);

router.get('/overview', requirePermission('dashboard.read'), adminDashboardController.getOverview);
router.get('/revenue', requirePermission('dashboard.read'), adminDashboardController.getRevenue);
router.get(
  '/pending-actions',
  requirePermission('dashboard.read'),
  adminDashboardController.getPendingActions
);
router.get('/insights', requirePermission('dashboard.read'), adminDashboardController.getInsights);

export const adminDashboardRoutes = router;
