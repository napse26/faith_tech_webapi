import { Router } from 'express';
import { authenticateAdmin, requirePermission } from '../../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../../common/middleware/admin-audit.middleware';
import { validate } from '../../../common/middleware/validate';
import { refundController } from '../controllers/refund.controller';
import {
  updateRefundConfigurationSchema,
  configHistoryQuerySchema,
  adminRefundListQuerySchema,
  adminRefundApproveSchema,
  adminRefundRejectSchema,
  adminRefundRetrySchema,
  adminRefundSettleSchema
} from '../validators/refund.validator';

const router = Router();

router.use(authenticateAdmin, auditAdminWrites('refunds'));

// Configuration endpoints (MUST precede /:refundId!)
router.get('/configuration', requirePermission('refunds.read'), refundController.getConfiguration);
router.put(
  '/configuration',
  requirePermission('refunds.config.update'),
  validate({ body: updateRefundConfigurationSchema }),
  refundController.updateConfiguration
);
router.get(
  '/configuration/history',
  requirePermission('refunds.read'),
  validate({ query: configHistoryQuerySchema }),
  refundController.getConfigurationHistory
);

// Refund summary (MUST precede /:refundId!)
router.get('/summary', requirePermission('refunds.read'), refundController.getAdminSummary);

// Refund management endpoints
router.get('/', requirePermission('refunds.read'), validate({ query: adminRefundListQuerySchema }), refundController.listAdminRefunds);
router.get('/:refundId', requirePermission('refunds.read'), refundController.getAdminRefundDetails);
router.post(
  '/:refundId/approve',
  requirePermission('refunds.approve'),
  validate({ body: adminRefundApproveSchema }),
  refundController.approveRefund
);
router.post(
  '/:refundId/reject',
  requirePermission('refunds.approve'),
  validate({ body: adminRefundRejectSchema }),
  refundController.rejectRefund
);
router.post(
  '/:refundId/retry',
  requirePermission('refunds.approve'),
  validate({ body: adminRefundRetrySchema }),
  refundController.retryRefund
);
router.post(
  '/:refundId/settle',
  requirePermission('refunds.approve'),
  validate({ body: adminRefundSettleSchema }),
  refundController.settleRefund
);

export const adminRefundRoutes = router;
