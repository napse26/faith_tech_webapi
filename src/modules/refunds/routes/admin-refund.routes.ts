import { Router } from 'express';
import { authenticateAdmin, requireRole } from '../../../common/middleware/auth.middleware';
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

router.use(authenticateAdmin, requireRole('ADMIN', 'SUPER_ADMIN', 'FINANCE_ADMIN'), auditAdminWrites('refunds'));

// Configuration endpoints (MUST precede /:refundId!)
router.get('/configuration', refundController.getConfiguration);
router.put(
  '/configuration',
  validate({ body: updateRefundConfigurationSchema }),
  refundController.updateConfiguration
);
router.get(
  '/configuration/history',
  validate({ query: configHistoryQuerySchema }),
  refundController.getConfigurationHistory
);

// Refund summary (MUST precede /:refundId!)
router.get('/summary', refundController.getAdminSummary);

// Refund management endpoints
router.get('/', validate({ query: adminRefundListQuerySchema }), refundController.listAdminRefunds);
router.get('/:refundId', refundController.getAdminRefundDetails);
router.post(
  '/:refundId/approve',
  validate({ body: adminRefundApproveSchema }),
  refundController.approveRefund
);
router.post(
  '/:refundId/reject',
  validate({ body: adminRefundRejectSchema }),
  refundController.rejectRefund
);
router.post(
  '/:refundId/retry',
  validate({ body: adminRefundRetrySchema }),
  refundController.retryRefund
);
router.post(
  '/:refundId/settle',
  validate({ body: adminRefundSettleSchema }),
  refundController.settleRefund
);

export const adminRefundRoutes = router;
