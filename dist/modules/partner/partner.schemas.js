"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.callActionSchema = exports.rtcTokenRequestSchema = exports.createSupportTicketSchema = exports.createWithdrawalSchema = exports.interviewRescheduleSchema = exports.uploadCancelledChequeSchema = exports.partnerKycBankSchema = exports.consultationSettingsSchema = exports.updatePartnerPublicProfileSchema = exports.savePartnerDraftSchema = void 0;
const zod_1 = require("zod");
exports.savePartnerDraftSchema = zod_1.z.object({
    draftStep: zod_1.z.number().int().min(1).max(5).optional(),
    displayName: zod_1.z.string().min(2).max(200).optional(),
    legalName: zod_1.z.string().min(2).max(200).optional(),
    dateOfBirth: zod_1.z.string().max(30).optional(),
    gender: zod_1.z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
    city: zod_1.z.string().max(100).optional(),
    state: zod_1.z.string().max(100).optional(),
    experienceYears: zod_1.z.number().int().min(0).max(80).optional(),
    learningSource: zod_1.z.string().max(100).optional(),
    qualification: zod_1.z.string().max(500).optional(),
    instituteOrGuruName: zod_1.z.string().max(200).optional(),
    dailyHoursAvailable: zod_1.z.number().int().min(1).max(12).optional(),
    hasFullTimeJob: zod_1.z.boolean().optional(),
    activeOnAnotherApp: zod_1.z.boolean().optional(),
    profileImage: zod_1.z.string().max(500).optional(),
    instagramUrl: zod_1.z.string().max(500).optional(),
    youtubeUrl: zod_1.z.string().max(500).optional(),
    aboutMe: zod_1.z.string().max(250).optional(),
    topSpecialties: zod_1.z.array(zod_1.z.string().min(1).max(60)).max(3).optional(),
    specializationNames: zod_1.z.array(zod_1.z.string().min(1)).optional(),
    languageNames: zod_1.z.array(zod_1.z.string().min(1)).optional(),
    termsAccepted: zod_1.z.boolean().optional(),
    dpdpConsentVersion: zod_1.z.string().max(20).optional(),
});
exports.updatePartnerPublicProfileSchema = zod_1.z.object({
    displayName: zod_1.z.string().trim().min(2, 'Display name must be at least 2 characters').max(200),
    aboutMe: zod_1.z.string().trim().max(250, 'Short bio cannot exceed 250 characters').optional(),
    topSpecialties: zod_1.z.array(zod_1.z.string().trim().min(1).max(60)).max(3).optional(),
    profileImage: zod_1.z.string().max(500).optional(),
    instagramUrl: zod_1.z.string().max(500).optional(),
    youtubeUrl: zod_1.z.string().max(500).optional(),
    specializationNames: zod_1.z.array(zod_1.z.string().min(1)).optional(),
    languageNames: zod_1.z.array(zod_1.z.string().min(1)).optional(),
});
exports.consultationSettingsSchema = zod_1.z.object({
    chatRate: zod_1.z.number().min(0).max(10000).optional(),
    callRate: zod_1.z.number().min(0).max(10000).optional(),
    videoRate: zod_1.z.number().min(0).max(10000).optional(),
    chatConsultationsEnabled: zod_1.z.boolean().optional(),
    audioConsultationsEnabled: zod_1.z.boolean().optional(),
    videoConsultationsEnabled: zod_1.z.boolean().optional(),
    preferredShift: zod_1.z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'NIGHT']).optional(),
    isOnline: zod_1.z.boolean().optional(),
    deviceId: zod_1.z.string().trim().min(1).max(255).optional(),
});
exports.partnerKycBankSchema = zod_1.z.object({
    panNumber: zod_1.z
        .string()
        .regex(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/, 'Invalid PAN format (e.g. ABCPS1234F)')
        .optional(),
    aadhaarMasked: zod_1.z.string().max(20).optional(),
    digilockerVerified: zod_1.z.boolean().optional(),
    accountHolderName: zod_1.z.string().min(2).max(200).optional(),
    accountNumber: zod_1.z.string().min(5).max(50).optional(),
    bankName: zod_1.z.string().min(2).max(200).optional(),
    ifscCode: zod_1.z
        .string()
        .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Invalid IFSC code format')
        .optional(),
    payoutMethod: zod_1.z.enum(['BANK_TRANSFER', 'UPI']).optional(),
    upiId: zod_1.z.string().max(100).optional(),
    cancelledChequeUrl: zod_1.z.string().max(500).optional(),
    cancelledChequeName: zod_1.z.string().max(200).optional(),
});
exports.uploadCancelledChequeSchema = zod_1.z.object({
    fileName: zod_1.z.string().trim().min(1).max(200),
    mimeType: zod_1.z.enum(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']),
    fileBase64: zod_1.z.string().min(16, 'Invalid file content'),
});
exports.interviewRescheduleSchema = zod_1.z.object({
    reason: zod_1.z.string().min(3).max(500),
    preferredSlotNote: zod_1.z.string().max(200).optional(),
});
exports.createWithdrawalSchema = zod_1.z.object({
    amount: zod_1.z.number().positive('Amount must be greater than 0').max(500000),
    idempotencyKey: zod_1.z.string().min(8).max(100).optional(),
});
exports.createSupportTicketSchema = zod_1.z.object({
    category: zod_1.z
        .enum(['PARTNER_ONBOARDING', 'PARTNER_PAYOUT', 'PARTNER_TECHNICAL', 'GENERAL'])
        .default('PARTNER_ONBOARDING'),
    subject: zod_1.z.string().min(3).max(200),
    description: zod_1.z.string().min(5).max(2000),
});
exports.rtcTokenRequestSchema = zod_1.z
    .object({
    sessionId: zod_1.z.string().min(2).max(100).optional(),
    channelName: zod_1.z.string().min(2).max(100).optional(),
    uid: zod_1.z.number().int().min(0).optional(),
    role: zod_1.z.enum(['publisher', 'subscriber']).default('publisher').optional(),
    mode: zod_1.z.enum(['AUDIO', 'VIDEO']).default('AUDIO').optional(),
})
    .refine((d) => Boolean(d.sessionId || d.channelName), {
    message: 'sessionId is required',
    path: ['sessionId'],
});
exports.callActionSchema = zod_1.z.object({
    mode: zod_1.z.enum(['AUDIO', 'VIDEO']).default('AUDIO').optional(),
    reason: zod_1.z.string().max(300).optional(),
});
