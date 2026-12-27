"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminAstrologerRoutes = void 0;
const express_1 = require("express");
const admin_astrologer_controller_1 = require("./admin-astrologer.controller");
const admin_kyc_controller_1 = require("./admin-kyc.controller");
const admin_kyc_schemas_1 = require("./admin-kyc.schemas");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const admin_audit_middleware_1 = require("../../common/middleware/admin-audit.middleware");
const validate_1 = require("../../common/middleware/validate");
const astrologer_schemas_1 = require("./astrologer.schemas");
const router = (0, express_1.Router)();
// Protect all admin astrologer endpoints with group-derived RBAC permissions
router.use(auth_middleware_1.authenticateAdmin, (0, admin_audit_middleware_1.auditAdminWrites)('astrologers'));
// KYC SLA Queue (must precede /:astrologerId)
router.get('/kyc/queue', (0, auth_middleware_1.requirePermission)('kyc.read'), admin_kyc_controller_1.adminKycController.listKycQueue);
// List, create/invite, and view applications
router.get('/', (0, auth_middleware_1.requirePermission)('astrologers.read'), admin_astrologer_controller_1.adminAstrologerController.listApplications);
router.post('/', (0, auth_middleware_1.requirePermission)('astrologers.edit'), (0, validate_1.validate)({ body: astrologer_schemas_1.adminCreateAstrologerSchema }), admin_astrologer_controller_1.adminAstrologerController.createAstrologer);
router.get('/:astrologerId', (0, auth_middleware_1.requirePermission)('astrologers.read'), admin_astrologer_controller_1.adminAstrologerController.getApplicationDetails);
router.get('/:astrologerId/kyc', (0, auth_middleware_1.requirePermission)('kyc.read'), admin_kyc_controller_1.adminKycController.getMaskedKycDetail);
router.get('/:astrologerId/audit-history', (0, auth_middleware_1.requirePermission)('astrologers.read'), admin_astrologer_controller_1.adminAstrologerController.getAuditHistory);
router.get('/:astrologerId/performance', (0, auth_middleware_1.requirePermission)('astrologers.read'), admin_astrologer_controller_1.adminAstrologerController.getPerformance);
router.patch('/:astrologerId', (0, auth_middleware_1.requirePermission)('astrologers.edit'), (0, validate_1.validate)({ body: astrologer_schemas_1.adminUpdatePostApprovalSchema }), admin_astrologer_controller_1.adminAstrologerController.updatePostApproval);
// Status transitions & actions
router.post('/:astrologerId/request-changes', (0, auth_middleware_1.requirePermission)('astrologers.review'), (0, validate_1.validate)({ body: astrologer_schemas_1.adminRequestChangesSchema }), admin_astrologer_controller_1.adminAstrologerController.requestChanges);
router.post('/:astrologerId/shortlist', (0, auth_middleware_1.requirePermission)('astrologers.review'), (0, validate_1.validate)({ body: astrologer_schemas_1.adminShortlistApplicationSchema }), admin_astrologer_controller_1.adminAstrologerController.shortlistApplication);
router.post('/:astrologerId/evaluate', (0, auth_middleware_1.requirePermission)('astrologers.review'), (0, validate_1.validate)({ body: astrologer_schemas_1.adminEvaluateApplicationSchema }), admin_astrologer_controller_1.adminAstrologerController.evaluateApplication);
router.post('/:astrologerId/complete-evaluation', (0, auth_middleware_1.requirePermission)('astrologers.review'), (0, validate_1.validate)({ body: astrologer_schemas_1.adminEvaluateApplicationSchema }), admin_astrologer_controller_1.adminAstrologerController.completeEvaluation);
router.post('/:astrologerId/approve', (0, auth_middleware_1.requirePermission)('astrologers.approve'), (0, validate_1.validate)({ body: astrologer_schemas_1.adminApproveApplicationSchema }), admin_astrologer_controller_1.adminAstrologerController.approveApplication);
router.post('/:astrologerId/approve-go-live', (0, auth_middleware_1.requirePermission)('kyc.verify'), admin_kyc_controller_1.adminKycController.approveGoLive);
router.post('/:astrologerId/reject', (0, auth_middleware_1.requirePermission)('astrologers.approve'), (0, validate_1.validate)({ body: astrologer_schemas_1.adminRejectApplicationSchema }), admin_astrologer_controller_1.adminAstrologerController.rejectApplication);
router.post('/:astrologerId/suspend', (0, auth_middleware_1.requirePermission)('astrologers.suspend'), (0, validate_1.validate)({ body: astrologer_schemas_1.adminSuspendAstrologerSchema }), admin_astrologer_controller_1.adminAstrologerController.suspendAstrologer);
router.post('/:astrologerId/reactivate', (0, auth_middleware_1.requirePermission)('astrologers.suspend'), admin_astrologer_controller_1.adminAstrologerController.reactivateAstrologer);
router.post('/:astrologerId/make-priest', (0, auth_middleware_1.requirePermission)('astrologers.edit'), (0, validate_1.validate)({ body: astrologer_schemas_1.adminMakePriestSchema }), admin_astrologer_controller_1.adminAstrologerController.makePriest);
// Document verification & audited signed-URL / unmasked KYC viewer
router.get('/:astrologerId/documents/:docId/signed-url', (0, auth_middleware_1.requirePermission)('kyc.view_unmasked'), admin_kyc_controller_1.adminKycController.getSignedDocumentUrl);
router.get('/:astrologerId/kyc/unmasked', (0, auth_middleware_1.requirePermission)('kyc.view_unmasked'), admin_kyc_controller_1.adminKycController.getUnmaskedKyc);
router.post('/:astrologerId/kyc/verify', (0, auth_middleware_1.requirePermission)('kyc.verify'), (0, validate_1.validate)({ body: admin_kyc_schemas_1.verifyKycDecisionSchema }), admin_kyc_controller_1.adminKycController.verifyKycRecord);
router.post('/:astrologerId/qualifications/:qualId/verify', (0, auth_middleware_1.requirePermission)('kyc.verify'), (0, validate_1.validate)({ body: admin_kyc_schemas_1.verifyQualificationSchema }), admin_kyc_controller_1.adminKycController.verifyQualification);
router.post('/:astrologerId/documents/:docId/verify', (0, auth_middleware_1.requirePermission)('kyc.verify'), (0, validate_1.validate)({ body: admin_kyc_schemas_1.verifyDocumentDecisionSchema }), admin_kyc_controller_1.adminKycController.verifyDocument);
exports.adminAstrologerRoutes = router;
