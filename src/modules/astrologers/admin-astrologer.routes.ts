import { Router } from 'express';
import { adminAstrologerController } from './admin-astrologer.controller';
import { authenticateAdmin, requireRole } from '../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../common/middleware/admin-audit.middleware';
import { validate } from '../../common/middleware/validate';
import {
  adminRequestChangesSchema,
  adminShortlistApplicationSchema,
  adminEvaluateApplicationSchema,
  adminApproveApplicationSchema,
  adminApproveGoLiveSchema,
  adminRejectApplicationSchema,
  adminSuspendAstrologerSchema,
  adminVerifyDocumentSchema
} from './astrologer.schemas';

const router = Router();

// Protect all admin astrologer endpoints with ADMIN or SUPER_ADMIN role
router.use(authenticateAdmin, requireRole('ADMIN', 'SUPER_ADMIN'), auditAdminWrites('astrologers'));

// List and view applications
router.get('/', adminAstrologerController.listApplications);
router.get('/:astrologerId', adminAstrologerController.getApplicationDetails);
router.get('/:astrologerId/audit-history', adminAstrologerController.getAuditHistory);

// Status transitions & actions
router.post(
  '/:astrologerId/request-changes',
  validate({ body: adminRequestChangesSchema }),
  adminAstrologerController.requestChanges
);
router.post(
  '/:astrologerId/shortlist',
  validate({ body: adminShortlistApplicationSchema }),
  adminAstrologerController.shortlistApplication
);
router.post(
  '/:astrologerId/evaluate',
  validate({ body: adminEvaluateApplicationSchema }),
  adminAstrologerController.evaluateApplication
);
router.post(
  '/:astrologerId/complete-evaluation',
  validate({ body: adminEvaluateApplicationSchema }),
  adminAstrologerController.completeEvaluation
);
router.post(
  '/:astrologerId/approve',
  validate({ body: adminApproveApplicationSchema }),
  adminAstrologerController.approveApplication
);
router.post(
  '/:astrologerId/approve-go-live',
  validate({ body: adminApproveGoLiveSchema }),
  adminAstrologerController.approveGoLive
);
router.post(
  '/:astrologerId/reject',
  validate({ body: adminRejectApplicationSchema }),
  adminAstrologerController.rejectApplication
);
router.post(
  '/:astrologerId/suspend',
  validate({ body: adminSuspendAstrologerSchema }),
  adminAstrologerController.suspendAstrologer
);
router.post(
  '/:astrologerId/reactivate',
  adminAstrologerController.reactivateAstrologer
);

// Document verification
router.post(
  '/:astrologerId/documents/:docId/verify',
  validate({ body: adminVerifyDocumentSchema }),
  adminAstrologerController.verifyDocument
);

export const adminAstrologerRoutes = router;
