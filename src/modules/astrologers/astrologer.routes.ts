import { Router } from 'express';
import { astrologerController } from './astrologer.controller';
import { reviewController } from '../reviews/review.controller';
import { getAstrologerReviewsQuerySchema } from '../reviews/review.schemas';
import {
  authenticateAstrologer,
  requireSelectedAstrologer
} from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate';
import {
  updateAstrologerProfileSchema,
  updateExpertiseSchema,
  updateAstrologerPricingSchema,
  addQualificationSchema,
  updateQualificationSchema,
  uploadDocumentSchema,
  updatePayoutDetailsSchema,
  setWeeklyAvailabilitySchema,
  addDateExceptionSchema,
  toggleOnlineStatusSchema,
  updatePhotoSchema,
  uploadGalleryImageSchema,
  createAstrologerServiceSchema,
  updateAstrologerServiceSchema
} from './astrologer.schemas';

const router = Router();

// =========================================================================
// 1. PUBLIC DISCOVERY ENDPOINTS (Devotees / Customers / Public)
// =========================================================================
router.get('/', astrologerController.listPublicAstrologers);
router.get('/:astrologerId(\\d+)/profile', astrologerController.getPublicProfile);
router.get('/:astrologerId(\\d+)/availability', astrologerController.getPublicAvailability);
router.get('/:astrologerId(\\d+)/gallery', astrologerController.getPublicGallery);
router.get('/:astrologer_id(\\d+)/gallery', astrologerController.getPublicGallery);
router.get('/:astrologerId/reviews', validate({ query: getAstrologerReviewsQuerySchema }), reviewController.getAstrologerReviews);
router.get('/:astrologer_id/reviews', validate({ query: getAstrologerReviewsQuerySchema }), reviewController.getAstrologerReviews);
router.get('/:astrologerId(\\d+)', astrologerController.getPublicProfile);

// =========================================================================
// 2. ASTROLOGER CREDENTIALS, DOCUMENTS & PAYOUT (Pre-Approval & Active Astrologers)
//    Note: Application draft/submit/status/reapply live exclusively under /api/v1/partner/*
// =========================================================================
router.get('/expertise', authenticateAstrologer, astrologerController.getExpertise);
router.put('/expertise', authenticateAstrologer, validate({ body: updateExpertiseSchema }), astrologerController.updateExpertise);
router.get('/qualifications', authenticateAstrologer, astrologerController.getQualifications);
router.post('/qualifications', authenticateAstrologer, validate({ body: addQualificationSchema }), astrologerController.addQualification);
router.put('/qualifications/:qualificationId', authenticateAstrologer, validate({ body: updateQualificationSchema }), astrologerController.updateQualification);
router.delete('/qualifications/:qualificationId', authenticateAstrologer, astrologerController.deleteQualification);
router.get('/documents', authenticateAstrologer, astrologerController.getDocuments);
router.post('/documents', authenticateAstrologer, validate({ body: uploadDocumentSchema }), astrologerController.uploadDocument);
router.get('/documents/:documentId', authenticateAstrologer, astrologerController.getDocument);
router.delete('/documents/:documentId', authenticateAstrologer, astrologerController.deleteDocument);
router.get('/payout', authenticateAstrologer, astrologerController.getPayoutDetails);
router.put('/payout', authenticateAstrologer, validate({ body: updatePayoutDetailsSchema }), astrologerController.updatePayoutDetails);

// =========================================================================
// 3. APPROVED / SELECTED ASTROLOGER APP ROUTES (Requires Selected Astrologer)
// =========================================================================
router.use(authenticateAstrologer, requireSelectedAstrologer);

// Profile
router.get('/profile', astrologerController.getProfile);
router.patch('/profile', validate({ body: updateAstrologerProfileSchema }), astrologerController.updateProfile);
router.post('/profile/photo', validate({ body: updatePhotoSchema }), astrologerController.updatePhoto);
router.delete('/profile/photo', astrologerController.deletePhoto);

// Gallery
router.get('/gallery', astrologerController.getMyGallery);
router.post('/gallery', validate({ body: uploadGalleryImageSchema }), astrologerController.uploadGalleryImage);
router.post('/gallery/upload', validate({ body: uploadGalleryImageSchema }), astrologerController.uploadGalleryImage);
router.delete('/gallery/:imageId', astrologerController.deleteGalleryImage);

// Services & Pricing
router.get('/services', astrologerController.getServices);
router.post('/services', validate({ body: createAstrologerServiceSchema }), astrologerController.createService);
router.put('/services/:serviceId', validate({ body: updateAstrologerServiceSchema }), astrologerController.updateService);
router.delete('/services/:serviceId', astrologerController.deleteService);
router.get('/pricing', astrologerController.getPricing);
router.patch('/pricing', validate({ body: updateAstrologerPricingSchema }), astrologerController.updatePricing);

// Availability & Schedule
router.get('/availability', astrologerController.getAvailability);
router.put('/availability', validate({ body: setWeeklyAvailabilitySchema }), astrologerController.setWeeklyAvailability);
router.post('/availability/exceptions', validate({ body: addDateExceptionSchema }), astrologerController.addDateException);
router.delete('/availability/exceptions/:exceptionId', astrologerController.deleteDateException);

// Status & Dashboard
router.get('/status', astrologerController.getOnlineStatus);
router.patch('/status', validate({ body: toggleOnlineStatusSchema }), astrologerController.setOnlineStatus);
router.get('/dashboard', astrologerController.getDashboard);

export const astrologerRoutes = router;
