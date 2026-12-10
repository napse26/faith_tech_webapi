import { Router } from 'express';
import { astrologerController } from './astrologer.controller';
import { reviewController } from '../reviews/review.controller';
import { getAstrologerReviewsQuerySchema } from '../reviews/review.schemas';
import { authenticate, authenticateAstrologer } from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate';
import {
  applyAstrologerSchema,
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
// 2. AUTHENTICATED ASTROLOGER ONBOARDING (Pre-Approval Applicant Self)
// =========================================================================
router.post('/apply', authenticate, validate({ body: applyAstrologerSchema }), astrologerController.apply);
router.get('/application', authenticate, astrologerController.getApplication);
router.patch('/application', authenticate, validate({ body: updateAstrologerProfileSchema }), astrologerController.updateDraft);
router.post('/application/submit', authenticate, astrologerController.submitApplication);
router.post('/application/resubmit', authenticate, astrologerController.resubmitApplication);
router.get('/application/status', authenticate, astrologerController.getApplicationStatus);
router.get('/expertise', authenticate, astrologerController.getExpertise);
router.put('/expertise', authenticate, validate({ body: updateExpertiseSchema }), astrologerController.updateExpertise);
router.get('/qualifications', authenticate, astrologerController.getQualifications);
router.post('/qualifications', authenticate, validate({ body: addQualificationSchema }), astrologerController.addQualification);
router.put('/qualifications/:qualificationId', authenticate, validate({ body: updateQualificationSchema }), astrologerController.updateQualification);
router.delete('/qualifications/:qualificationId', authenticate, astrologerController.deleteQualification);
router.get('/documents', authenticate, astrologerController.getDocuments);
router.post('/documents', authenticate, validate({ body: uploadDocumentSchema }), astrologerController.uploadDocument);
router.get('/documents/:documentId', authenticate, astrologerController.getDocument);
router.delete('/documents/:documentId', authenticate, astrologerController.deleteDocument);
router.get('/payout', authenticate, astrologerController.getPayoutDetails);
router.put('/payout', authenticate, validate({ body: updatePayoutDetailsSchema }), astrologerController.updatePayoutDetails);

// =========================================================================
// 3. APPROVED ASTROLOGER APP ROUTES (Requires Astrologer Login API Token)
// =========================================================================
router.use(authenticateAstrologer);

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
