import { Router } from 'express';
import { adminAstrologerController } from './admin-astrologer.controller';
import { adminKycController } from './admin-kyc.controller';
import {
  verifyDocumentDecisionSchema,
  verifyKycDecisionSchema,
  verifyQualificationSchema,
} from './admin-kyc.schemas';
import { authenticateAdmin, requirePermission } from '../../common/middleware/auth.middleware';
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
  adminUpdatePostApprovalSchema,
  adminCreateAstrologerSchema,
  adminMakePriestSchema,
  adminVerifyDocumentSchema
} from './astrologer.schemas';

const router = Router();

// Protect all admin astrologer endpoints with group-derived RBAC permissions
router.use(authenticateAdmin, auditAdminWrites('astrologers'));

// KYC SLA Queue (must precede /:astrologerId)
router.get('/kyc/queue', requirePermission('kyc.read'), adminKycController.listKycQueue);

// List, create/invite, and view applications
router.get('/', requirePermission('astrologers.read'), adminAstrologerController.listApplications);
router.post(
  '/',
  requirePermission('astrologers.edit'),
  validate({ body: adminCreateAstrologerSchema }),
  adminAstrologerController.createAstrologer
);
router.get('/:astrologerId', requirePermission('astrologers.read'), adminAstrologerController.getApplicationDetails);
router.get('/:astrologerId/kyc', requirePermission('kyc.read'), adminKycController.getMaskedKycDetail);
router.get('/:astrologerId/audit-history', requirePermission('astrologers.read'), adminAstrologerController.getAuditHistory);
router.get('/:astrologerId/performance', requirePermission('astrologers.read'), adminAstrologerController.getPerformance);
router.patch(
  '/:astrologerId',
  requirePermission('astrologers.edit'),
  validate({ body: adminUpdatePostApprovalSchema }),
  adminAstrologerController.updatePostApproval
);

// Status transitions & actions
router.post(
  '/:astrologerId/request-changes',
  requirePermission('astrologers.review'),
  validate({ body: adminRequestChangesSchema }),
  adminAstrologerController.requestChanges
);
router.post(
  '/:astrologerId/shortlist',
  requirePermission('astrologers.review'),
  validate({ body: adminShortlistApplicationSchema }),
  adminAstrologerController.shortlistApplication
);
router.post(
  '/:astrologerId/evaluate',
  requirePermission('astrologers.review'),
  validate({ body: adminEvaluateApplicationSchema }),
  adminAstrologerController.evaluateApplication
);
router.post(
  '/:astrologerId/complete-evaluation',
  requirePermission('astrologers.review'),
  validate({ body: adminEvaluateApplicationSchema }),
  adminAstrologerController.completeEvaluation
);
router.post(
  '/:astrologerId/approve',
  requirePermission('astrologers.approve'),
  validate({ body: adminApproveApplicationSchema }),
  adminAstrologerController.approveApplication
);
router.post(
  '/:astrologerId/approve-go-live',
  requirePermission('kyc.verify'),
  adminKycController.approveGoLive
);
router.post(
  '/:astrologerId/reject',
  requirePermission('astrologers.approve'),
  validate({ body: adminRejectApplicationSchema }),
  adminAstrologerController.rejectApplication
);
router.post(
  '/:astrologerId/suspend',
  requirePermission('astrologers.suspend'),
  validate({ body: adminSuspendAstrologerSchema }),
  adminAstrologerController.suspendAstrologer
);
router.post(
  '/:astrologerId/reactivate',
  requirePermission('astrologers.suspend'),
  adminAstrologerController.reactivateAstrologer
);
router.post(
  '/:astrologerId/make-priest',
  requirePermission('astrologers.edit'),
  validate({ body: adminMakePriestSchema }),
  adminAstrologerController.makePriest
);

// Document verification & audited signed-URL / unmasked KYC viewer
router.get(
  '/:astrologerId/documents/:docId/signed-url',
  requirePermission('kyc.view_unmasked'),
  adminKycController.getSignedDocumentUrl
);
router.get(
  '/:astrologerId/kyc/unmasked',
  requirePermission('kyc.view_unmasked'),
  adminKycController.getUnmaskedKyc
);
router.post(
  '/:astrologerId/kyc/verify',
  requirePermission('kyc.verify'),
  validate({ body: verifyKycDecisionSchema }),
  adminKycController.verifyKycRecord
);
router.post(
  '/:astrologerId/qualifications/:qualId/verify',
  requirePermission('kyc.verify'),
  validate({ body: verifyQualificationSchema }),
  adminKycController.verifyQualification
);
router.post(
  '/:astrologerId/documents/:docId/verify',
  requirePermission('kyc.verify'),
  validate({ body: verifyDocumentDecisionSchema }),
  adminKycController.verifyDocument
);

export const adminAstrologerRoutes = router;
