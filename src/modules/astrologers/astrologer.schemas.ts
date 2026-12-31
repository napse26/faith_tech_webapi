import { z } from 'zod';

export const updateAstrologerProfileSchema = z.object({
  displayName: z.string().min(2).max(200).optional(),
  legalName: z.string().max(200).optional(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  experienceYears: z.number().int().min(0).max(100).optional(),
  qualification: z.string().max(500).optional(),
  aboutMe: z.string().max(2000).optional(),
  astrologyTradition: z.string().max(100).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  country: z.string().max(100).optional(),
  timezone: z.string().max(50).optional()
});

export const updateExpertiseSchema = z.object({
  specializationIds: z.array(z.number().int().positive()),
  languageIds: z.array(z.number().int().positive())
});

export const updateAstrologerPricingSchema = z.object({
  chatRate: z.number().min(0).max(100000).optional(),
  callRate: z.number().min(0).max(100000).optional(),
  videoRate: z.number().min(0).max(100000).optional()
});

export const addQualificationSchema = z.object({
  qualificationName: z.string().min(2).max(200),
  institution: z.string().min(2).max(200),
  yearOfCompletion: z.number().int().min(1950).max(new Date().getFullYear()).optional(),
  description: z.string().max(1000).optional(),
  certificateUrl: z.string().url().max(500).optional()
});

export const updateQualificationSchema = z.object({
  qualificationName: z.string().min(2).max(200).optional(),
  institution: z.string().min(2).max(200).optional(),
  yearOfCompletion: z.number().int().min(1950).max(new Date().getFullYear()).optional(),
  description: z.string().max(1000).optional(),
  certificateUrl: z.string().url().max(500).optional()
});

export const uploadDocumentSchema = z.object({
  documentType: z.string().min(2).max(50),
  documentName: z.string().min(2).max(150),
  fileUrl: z.string().url().max(500),
  fileSize: z.number().int().positive().optional(),
  mimeType: z.string().max(50).optional()
});

export const updatePayoutDetailsSchema = z.object({
  payoutMethod: z.enum(['BANK_TRANSFER', 'UPI']).default('BANK_TRANSFER'),
  panNumber: z.string().regex(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/, 'Invalid PAN format').optional(),
  aadhaarNumber: z.string().regex(/^\d{12}$/, 'Invalid Aadhaar format (must be 12 digits)').optional(),
  accountHolderName: z.string().min(2).max(200).optional(),
  accountNumber: z.string().min(5).max(50).optional(),
  bankName: z.string().min(2).max(200).optional(),
  ifscCode: z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Invalid IFSC code format').optional(),
  upiId: z.string().max(100).optional()
});

export const weeklySlotItemSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Invalid time format (HH:mm)'),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Invalid time format (HH:mm)'),
  slotDurationMinutes: z.number().int().positive().default(15).optional(),
  isActive: z.boolean().default(true).optional()
});

export const setWeeklyAvailabilitySchema = z.object({
  slots: z.array(weeklySlotItemSchema),
  timezone: z.string().max(50).optional()
});

export const addDateExceptionSchema = z.object({
  exceptionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD'),
  isAvailable: z.boolean().default(false),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/).optional(),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/).optional(),
  reason: z.string().max(200).optional()
});

export const toggleOnlineStatusSchema = z.object({
  isOnline: z.boolean(),
  isBusy: z.boolean().optional()
});

export const updatePhotoSchema = z.object({
  photoType: z.enum(['PROFILE', 'COVER']),
  photoUrl: z.string().url().max(500)
});

export const uploadGalleryImageSchema = z.object({
  imageUrl: z.string().url().max(500).optional(),
  image_url: z.string().url().max(500).optional(),
  caption: z.string().max(255).optional(),
  title: z.string().max(150).optional(),
  displayOrder: z.number().int().min(0).optional(),
  display_order: z.number().int().min(0).optional()
}).refine(data => Boolean(data.imageUrl || data.image_url), {
  message: 'imageUrl or image_url is required',
  path: ['imageUrl']
});

// Admin Schemas
export const adminApproveGoLiveSchema = z.object({
  notes: z.string().max(1000).optional()
});

export const adminRequestChangesSchema = z.object({
  notes: z.string().min(5).max(1000),
  actionRequiredTitle: z.string().min(2).max(120).optional(),
  actionRequiredFields: z.array(z.string().min(1)).min(1)
});

export const adminShortlistApplicationSchema = z.object({
  notes: z.string().max(1000).optional(),
  scheduledAt: z.string().datetime().optional(),
  meetingUrl: z.string().trim().min(3, 'Meeting ID or URL is required').max(500),
  officialCallerNumbers: z.array(z.string().min(5).max(30)).max(5).optional()
});

export const adminEvaluateApplicationSchema = z.object({
  notes: z.string().max(1000).optional()
});

export const adminApproveApplicationSchema = z.object({
  notes: z.string().max(1000).optional(),
  commissionPercentage: z.number().min(0).max(100).optional()
});

export const adminRejectApplicationSchema = z.object({
  reason: z.string().min(5).max(1000),
  adminNotes: z.string().max(1000).optional(),
  reapplyEligibleAfter: z.string().datetime().optional()
});

export const adminSuspendAstrologerSchema = z.object({
  reason: z.string().min(5).max(1000)
});

export const adminVerifyDocumentSchema = z.object({
  status: z.enum(['VERIFIED', 'REJECTED']),
  rejectionReason: z.string().max(500).optional()
});

export const createAstrologerServiceSchema = z.object({
  serviceMasterId: z.number().int().positive(),
  status: z.number().int().min(0).max(1).default(1).optional()
});

export const updateAstrologerServiceSchema = z.object({
  status: z.number().int().min(0).max(1)
});

export const adminUpdatePostApprovalSchema = z.object({
  commissionPercentage: z.number().min(0).max(100).nullable().optional(),
  chatRate: z.number().min(0).optional(),
  callRate: z.number().min(0).optional(),
  videoRate: z.number().min(0).optional(),
  isFeatured: z.boolean().optional(),
  rateTierLabel: z.string().max(60).nullable().optional(),
  adminNotes: z.string().max(2000).nullable().optional(),
});

export const adminCreateAstrologerSchema = z.object({
  displayName: z.string().min(2).max(200),
  mobileNumber: z.string().min(10).max(20),
  legalName: z.string().max(200).optional(),
  email: z.string().email().max(200).optional(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  dateOfBirth: z.string().max(30).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  country: z.string().max(100).optional(),
  astrologyTradition: z.string().max(100).optional(),
  experienceYears: z.number().int().min(0).max(80).optional(),
  learningSource: z.string().max(100).optional(),
  qualification: z.string().max(500).optional(),
  instituteOrGuruName: z.string().max(200).optional(),
  aboutMe: z.string().max(2000).optional(),
  profileImage: z.string().url().max(500).optional(),
  instagramUrl: z.string().url().max(500).optional(),
  youtubeUrl: z.string().url().max(500).optional(),
  dailyHoursAvailable: z.number().int().min(1).max(24).optional(),
  preferredShift: z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'NIGHT']).optional(),
  hasFullTimeJob: z.boolean().optional(),
  activeOnAnotherApp: z.boolean().optional(),
  chatConsultationsEnabled: z.boolean().optional(),
  audioConsultationsEnabled: z.boolean().optional(),
  videoConsultationsEnabled: z.boolean().optional(),
  chatRate: z.number().min(0).optional(),
  callRate: z.number().min(0).optional(),
  videoRate: z.number().min(0).optional(),
  commissionPercentage: z.number().min(0).max(100).optional(),
  rateTierLabel: z.string().max(30).optional(),
  isFeatured: z.boolean().optional(),
  isRecommended: z.boolean().optional(),
  adminNotes: z.string().max(2000).optional(),
  topSpecialties: z.array(z.string().min(1).max(100)).optional(),
  specializationNames: z.array(z.string().min(1).max(100)).optional(),
  languageNames: z.array(z.string().min(1).max(100)).optional(),
  mode: z.enum(['DIRECT_LIVE', 'INVITE_POST_SELECTION']).default('INVITE_POST_SELECTION'),
});

export type AdminCreateAstrologerDto = z.infer<typeof adminCreateAstrologerSchema>;

export const adminMakePriestSchema = z.object({
  templeAffiliation: z.string().max(200).optional(),
  qualification: z.string().max(200).optional(),
  experienceYears: z.number().int().min(0).max(80).optional(),
  city: z.string().max(120).optional(),
  verifiedSinceYear: z.number().int().min(1950).max(2100).optional(),
});

export type AdminMakePriestDto = z.infer<typeof adminMakePriestSchema>;
