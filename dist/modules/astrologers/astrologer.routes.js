"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.astrologerRoutes = void 0;
const express_1 = require("express");
const astrologer_controller_1 = require("./astrologer.controller");
const review_controller_1 = require("../reviews/review.controller");
const review_schemas_1 = require("../reviews/review.schemas");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const validate_1 = require("../../common/middleware/validate");
const astrologer_schemas_1 = require("./astrologer.schemas");
const router = (0, express_1.Router)();
// =========================================================================
// 1. PUBLIC DISCOVERY ENDPOINTS (Devotees / Customers / Public)
// =========================================================================
router.get('/', astrologer_controller_1.astrologerController.listPublicAstrologers);
router.get('/:astrologerId(\\d+)/profile', astrologer_controller_1.astrologerController.getPublicProfile);
router.get('/:astrologerId(\\d+)/availability', astrologer_controller_1.astrologerController.getPublicAvailability);
router.get('/:astrologerId(\\d+)/gallery', astrologer_controller_1.astrologerController.getPublicGallery);
router.get('/:astrologer_id(\\d+)/gallery', astrologer_controller_1.astrologerController.getPublicGallery);
router.get('/:astrologerId/reviews', (0, validate_1.validate)({ query: review_schemas_1.getAstrologerReviewsQuerySchema }), review_controller_1.reviewController.getAstrologerReviews);
router.get('/:astrologer_id/reviews', (0, validate_1.validate)({ query: review_schemas_1.getAstrologerReviewsQuerySchema }), review_controller_1.reviewController.getAstrologerReviews);
router.get('/:astrologerId(\\d+)', astrologer_controller_1.astrologerController.getPublicProfile);
// =========================================================================
// 2. ASTROLOGER CREDENTIALS, DOCUMENTS & PAYOUT (Pre-Approval & Active Astrologers)
//    Note: Application draft/submit/status/reapply live exclusively under /api/v1/partner/*
// =========================================================================
router.get('/expertise', auth_middleware_1.authenticateAstrologer, astrologer_controller_1.astrologerController.getExpertise);
router.put('/expertise', auth_middleware_1.authenticateAstrologer, (0, validate_1.validate)({ body: astrologer_schemas_1.updateExpertiseSchema }), astrologer_controller_1.astrologerController.updateExpertise);
router.get('/qualifications', auth_middleware_1.authenticateAstrologer, astrologer_controller_1.astrologerController.getQualifications);
router.post('/qualifications', auth_middleware_1.authenticateAstrologer, (0, validate_1.validate)({ body: astrologer_schemas_1.addQualificationSchema }), astrologer_controller_1.astrologerController.addQualification);
router.put('/qualifications/:qualificationId', auth_middleware_1.authenticateAstrologer, (0, validate_1.validate)({ body: astrologer_schemas_1.updateQualificationSchema }), astrologer_controller_1.astrologerController.updateQualification);
router.delete('/qualifications/:qualificationId', auth_middleware_1.authenticateAstrologer, astrologer_controller_1.astrologerController.deleteQualification);
router.get('/documents', auth_middleware_1.authenticateAstrologer, astrologer_controller_1.astrologerController.getDocuments);
router.post('/documents', auth_middleware_1.authenticateAstrologer, (0, validate_1.validate)({ body: astrologer_schemas_1.uploadDocumentSchema }), astrologer_controller_1.astrologerController.uploadDocument);
router.get('/documents/:documentId', auth_middleware_1.authenticateAstrologer, astrologer_controller_1.astrologerController.getDocument);
router.delete('/documents/:documentId', auth_middleware_1.authenticateAstrologer, astrologer_controller_1.astrologerController.deleteDocument);
router.get('/payout', auth_middleware_1.authenticateAstrologer, astrologer_controller_1.astrologerController.getPayoutDetails);
router.put('/payout', auth_middleware_1.authenticateAstrologer, (0, validate_1.validate)({ body: astrologer_schemas_1.updatePayoutDetailsSchema }), astrologer_controller_1.astrologerController.updatePayoutDetails);
// =========================================================================
// 3. APPROVED / SELECTED ASTROLOGER APP ROUTES (Requires Selected Astrologer)
// =========================================================================
router.use(auth_middleware_1.authenticateAstrologer, auth_middleware_1.requireSelectedAstrologer);
// Profile
router.get('/profile', astrologer_controller_1.astrologerController.getProfile);
router.patch('/profile', (0, validate_1.validate)({ body: astrologer_schemas_1.updateAstrologerProfileSchema }), astrologer_controller_1.astrologerController.updateProfile);
router.post('/profile/photo', (0, validate_1.validate)({ body: astrologer_schemas_1.updatePhotoSchema }), astrologer_controller_1.astrologerController.updatePhoto);
router.delete('/profile/photo', astrologer_controller_1.astrologerController.deletePhoto);
// Gallery
router.get('/gallery', astrologer_controller_1.astrologerController.getMyGallery);
router.post('/gallery', (0, validate_1.validate)({ body: astrologer_schemas_1.uploadGalleryImageSchema }), astrologer_controller_1.astrologerController.uploadGalleryImage);
router.post('/gallery/upload', (0, validate_1.validate)({ body: astrologer_schemas_1.uploadGalleryImageSchema }), astrologer_controller_1.astrologerController.uploadGalleryImage);
router.delete('/gallery/:imageId', astrologer_controller_1.astrologerController.deleteGalleryImage);
// Services & Pricing
router.get('/services', astrologer_controller_1.astrologerController.getServices);
router.post('/services', (0, validate_1.validate)({ body: astrologer_schemas_1.createAstrologerServiceSchema }), astrologer_controller_1.astrologerController.createService);
router.put('/services/:serviceId', (0, validate_1.validate)({ body: astrologer_schemas_1.updateAstrologerServiceSchema }), astrologer_controller_1.astrologerController.updateService);
router.delete('/services/:serviceId', astrologer_controller_1.astrologerController.deleteService);
router.get('/pricing', astrologer_controller_1.astrologerController.getPricing);
router.patch('/pricing', (0, validate_1.validate)({ body: astrologer_schemas_1.updateAstrologerPricingSchema }), astrologer_controller_1.astrologerController.updatePricing);
// Availability & Schedule
router.get('/availability', astrologer_controller_1.astrologerController.getAvailability);
router.put('/availability', (0, validate_1.validate)({ body: astrologer_schemas_1.setWeeklyAvailabilitySchema }), astrologer_controller_1.astrologerController.setWeeklyAvailability);
router.post('/availability/exceptions', (0, validate_1.validate)({ body: astrologer_schemas_1.addDateExceptionSchema }), astrologer_controller_1.astrologerController.addDateException);
router.delete('/availability/exceptions/:exceptionId', astrologer_controller_1.astrologerController.deleteDateException);
// Status & Dashboard
router.get('/status', astrologer_controller_1.astrologerController.getOnlineStatus);
router.patch('/status', (0, validate_1.validate)({ body: astrologer_schemas_1.toggleOnlineStatusSchema }), astrologer_controller_1.astrologerController.setOnlineStatus);
router.get('/dashboard', astrologer_controller_1.astrologerController.getDashboard);
exports.astrologerRoutes = router;
