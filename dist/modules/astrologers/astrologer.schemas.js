"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminMakePriestSchema = exports.adminCreateAstrologerSchema = exports.adminUpdatePostApprovalSchema = exports.updateAstrologerServiceSchema = exports.createAstrologerServiceSchema = exports.adminVerifyDocumentSchema = exports.adminSuspendAstrologerSchema = exports.adminRejectApplicationSchema = exports.adminApproveApplicationSchema = exports.adminEvaluateApplicationSchema = exports.adminShortlistApplicationSchema = exports.adminRequestChangesSchema = exports.adminApproveGoLiveSchema = exports.uploadGalleryImageSchema = exports.updatePhotoSchema = exports.toggleOnlineStatusSchema = exports.addDateExceptionSchema = exports.setWeeklyAvailabilitySchema = exports.weeklySlotItemSchema = exports.updatePayoutDetailsSchema = exports.uploadDocumentSchema = exports.updateQualificationSchema = exports.addQualificationSchema = exports.updateAstrologerPricingSchema = exports.updateExpertiseSchema = exports.updateAstrologerProfileSchema = void 0;
const zod_1 = require("zod");
exports.updateAstrologerProfileSchema = zod_1.z.object({
    displayName: zod_1.z.string().min(2).max(200).optional(),
    legalName: zod_1.z.string().max(200).optional(),
    gender: zod_1.z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
    experienceYears: zod_1.z.number().int().min(0).max(100).optional(),
    qualification: zod_1.z.string().max(500).optional(),
    aboutMe: zod_1.z.string().max(2000).optional(),
    astrologyTradition: zod_1.z.string().max(100).optional(),
    city: zod_1.z.string().max(100).optional(),
    state: zod_1.z.string().max(100).optional(),
    country: zod_1.z.string().max(100).optional(),
    timezone: zod_1.z.string().max(50).optional()
});
exports.updateExpertiseSchema = zod_1.z.object({
    specializationIds: zod_1.z.array(zod_1.z.number().int().positive()),
    languageIds: zod_1.z.array(zod_1.z.number().int().positive())
});
exports.updateAstrologerPricingSchema = zod_1.z.object({
    chatRate: zod_1.z.number().min(0).max(100000).optional(),
    callRate: zod_1.z.number().min(0).max(100000).optional(),
    videoRate: zod_1.z.number().min(0).max(100000).optional()
});
exports.addQualificationSchema = zod_1.z.object({
    qualificationName: zod_1.z.string().min(2).max(200),
    institution: zod_1.z.string().min(2).max(200),
    yearOfCompletion: zod_1.z.number().int().min(1950).max(new Date().getFullYear()).optional(),
    description: zod_1.z.string().max(1000).optional(),
    certificateUrl: zod_1.z.string().url().max(500).optional()
});
exports.updateQualificationSchema = zod_1.z.object({
    qualificationName: zod_1.z.string().min(2).max(200).optional(),
    institution: zod_1.z.string().min(2).max(200).optional(),
    yearOfCompletion: zod_1.z.number().int().min(1950).max(new Date().getFullYear()).optional(),
    description: zod_1.z.string().max(1000).optional(),
    certificateUrl: zod_1.z.string().url().max(500).optional()
});
exports.uploadDocumentSchema = zod_1.z.object({
    documentType: zod_1.z.string().min(2).max(50),
    documentName: zod_1.z.string().min(2).max(150),
    fileUrl: zod_1.z.string().url().max(500),
    fileSize: zod_1.z.number().int().positive().optional(),
    mimeType: zod_1.z.string().max(50).optional()
});
exports.updatePayoutDetailsSchema = zod_1.z.object({
    payoutMethod: zod_1.z.enum(['BANK_TRANSFER', 'UPI']).default('BANK_TRANSFER'),
    panNumber: zod_1.z.string().regex(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/, 'Invalid PAN format').optional(),
    aadhaarNumber: zod_1.z.string().regex(/^\d{12}$/, 'Invalid Aadhaar format (must be 12 digits)').optional(),
    accountHolderName: zod_1.z.string().min(2).max(200).optional(),
    accountNumber: zod_1.z.string().min(5).max(50).optional(),
    bankName: zod_1.z.string().min(2).max(200).optional(),
    ifscCode: zod_1.z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Invalid IFSC code format').optional(),
    upiId: zod_1.z.string().max(100).optional()
});
exports.weeklySlotItemSchema = zod_1.z.object({
    dayOfWeek: zod_1.z.number().int().min(0).max(6),
    startTime: zod_1.z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Invalid time format (HH:mm)'),
    endTime: zod_1.z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Invalid time format (HH:mm)'),
    slotDurationMinutes: zod_1.z.number().int().positive().default(15).optional(),
    isActive: zod_1.z.boolean().default(true).optional()
});
exports.setWeeklyAvailabilitySchema = zod_1.z.object({
    slots: zod_1.z.array(exports.weeklySlotItemSchema),
    timezone: zod_1.z.string().max(50).optional()
});
exports.addDateExceptionSchema = zod_1.z.object({
    exceptionDate: zod_1.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD'),
    isAvailable: zod_1.z.boolean().default(false),
    startTime: zod_1.z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/).optional(),
    endTime: zod_1.z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/).optional(),
    reason: zod_1.z.string().max(200).optional()
});
exports.toggleOnlineStatusSchema = zod_1.z.object({
    isOnline: zod_1.z.boolean(),
    isBusy: zod_1.z.boolean().optional()
});
exports.updatePhotoSchema = zod_1.z.object({
    photoType: zod_1.z.enum(['PROFILE', 'COVER']),
    photoUrl: zod_1.z.string().url().max(500)
});
exports.uploadGalleryImageSchema = zod_1.z.object({
    imageUrl: zod_1.z.string().url().max(500).optional(),
    image_url: zod_1.z.string().url().max(500).optional(),
    caption: zod_1.z.string().max(255).optional(),
    title: zod_1.z.string().max(150).optional(),
    displayOrder: zod_1.z.number().int().min(0).optional(),
    display_order: zod_1.z.number().int().min(0).optional()
}).refine(data => Boolean(data.imageUrl || data.image_url), {
    message: 'imageUrl or image_url is required',
    path: ['imageUrl']
});
// Admin Schemas
exports.adminApproveGoLiveSchema = zod_1.z.object({
    notes: zod_1.z.string().max(1000).optional()
});
exports.adminRequestChangesSchema = zod_1.z.object({
    notes: zod_1.z.string().min(5).max(1000),
    actionRequiredTitle: zod_1.z.string().min(2).max(120).optional(),
    actionRequiredFields: zod_1.z.array(zod_1.z.string().min(1)).min(1)
});
exports.adminShortlistApplicationSchema = zod_1.z.object({
    notes: zod_1.z.string().max(1000).optional(),
    scheduledAt: zod_1.z.string().datetime().optional(),
    meetingUrl: zod_1.z.string().trim().min(3, 'Meeting ID or URL is required').max(500),
    officialCallerNumbers: zod_1.z.array(zod_1.z.string().min(5).max(30)).max(5).optional()
});
exports.adminEvaluateApplicationSchema = zod_1.z.object({
    notes: zod_1.z.string().max(1000).optional()
});
exports.adminApproveApplicationSchema = zod_1.z.object({
    notes: zod_1.z.string().max(1000).optional(),
    commissionPercentage: zod_1.z.number().min(0).max(100).optional()
});
exports.adminRejectApplicationSchema = zod_1.z.object({
    reason: zod_1.z.string().min(5).max(1000),
    adminNotes: zod_1.z.string().max(1000).optional(),
    reapplyEligibleAfter: zod_1.z.string().datetime().optional()
});
exports.adminSuspendAstrologerSchema = zod_1.z.object({
    reason: zod_1.z.string().min(5).max(1000)
});
exports.adminVerifyDocumentSchema = zod_1.z.object({
    status: zod_1.z.enum(['VERIFIED', 'REJECTED']),
    rejectionReason: zod_1.z.string().max(500).optional()
});
exports.createAstrologerServiceSchema = zod_1.z.object({
    serviceMasterId: zod_1.z.number().int().positive(),
    status: zod_1.z.number().int().min(0).max(1).default(1).optional()
});
exports.updateAstrologerServiceSchema = zod_1.z.object({
    status: zod_1.z.number().int().min(0).max(1)
});
exports.adminUpdatePostApprovalSchema = zod_1.z.object({
    commissionPercentage: zod_1.z.number().min(0).max(100).nullable().optional(),
    chatRate: zod_1.z.number().min(0).optional(),
    callRate: zod_1.z.number().min(0).optional(),
    videoRate: zod_1.z.number().min(0).optional(),
    isFeatured: zod_1.z.boolean().optional(),
    rateTierLabel: zod_1.z.string().max(60).nullable().optional(),
    adminNotes: zod_1.z.string().max(2000).nullable().optional(),
});
exports.adminCreateAstrologerSchema = zod_1.z.object({
    displayName: zod_1.z.string().min(2).max(200),
    mobileNumber: zod_1.z.string().min(10).max(20),
    legalName: zod_1.z.string().max(200).optional(),
    email: zod_1.z.string().email().max(200).optional(),
    gender: zod_1.z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
    dateOfBirth: zod_1.z.string().max(30).optional(),
    city: zod_1.z.string().max(100).optional(),
    state: zod_1.z.string().max(100).optional(),
    country: zod_1.z.string().max(100).optional(),
    astrologyTradition: zod_1.z.string().max(100).optional(),
    experienceYears: zod_1.z.number().int().min(0).max(80).optional(),
    learningSource: zod_1.z.string().max(100).optional(),
    qualification: zod_1.z.string().max(500).optional(),
    instituteOrGuruName: zod_1.z.string().max(200).optional(),
    aboutMe: zod_1.z.string().max(2000).optional(),
    profileImage: zod_1.z.string().url().max(500).optional(),
    instagramUrl: zod_1.z.string().url().max(500).optional(),
    youtubeUrl: zod_1.z.string().url().max(500).optional(),
    dailyHoursAvailable: zod_1.z.number().int().min(1).max(24).optional(),
    preferredShift: zod_1.z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'NIGHT']).optional(),
    hasFullTimeJob: zod_1.z.boolean().optional(),
    activeOnAnotherApp: zod_1.z.boolean().optional(),
    chatConsultationsEnabled: zod_1.z.boolean().optional(),
    audioConsultationsEnabled: zod_1.z.boolean().optional(),
    videoConsultationsEnabled: zod_1.z.boolean().optional(),
    chatRate: zod_1.z.number().min(0).optional(),
    callRate: zod_1.z.number().min(0).optional(),
    videoRate: zod_1.z.number().min(0).optional(),
    commissionPercentage: zod_1.z.number().min(0).max(100).optional(),
    rateTierLabel: zod_1.z.string().max(30).optional(),
    isFeatured: zod_1.z.boolean().optional(),
    isRecommended: zod_1.z.boolean().optional(),
    adminNotes: zod_1.z.string().max(2000).optional(),
    topSpecialties: zod_1.z.array(zod_1.z.string().min(1).max(100)).optional(),
    specializationNames: zod_1.z.array(zod_1.z.string().min(1).max(100)).optional(),
    languageNames: zod_1.z.array(zod_1.z.string().min(1).max(100)).optional(),
    mode: zod_1.z.enum(['DIRECT_LIVE', 'INVITE_POST_SELECTION']).default('INVITE_POST_SELECTION'),
});
exports.adminMakePriestSchema = zod_1.z.object({
    templeAffiliation: zod_1.z.string().max(200).optional(),
    qualification: zod_1.z.string().max(200).optional(),
    experienceYears: zod_1.z.number().int().min(0).max(80).optional(),
    city: zod_1.z.string().max(120).optional(),
    verifiedSinceYear: zod_1.z.number().int().min(1950).max(2100).optional(),
});
