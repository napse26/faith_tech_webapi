import { z } from 'zod';

export const savePartnerDraftSchema = z.object({
  draftStep: z.number().int().min(1).max(5).optional(),
  displayName: z.string().min(2).max(200).optional(),
  legalName: z.string().min(2).max(200).optional(),
  dateOfBirth: z.string().max(30).optional(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  experienceYears: z.number().int().min(0).max(80).optional(),
  learningSource: z.string().max(100).optional(),
  qualification: z.string().max(500).optional(),
  instituteOrGuruName: z.string().max(200).optional(),
  dailyHoursAvailable: z.number().int().min(1).max(12).optional(),
  hasFullTimeJob: z.boolean().optional(),
  activeOnAnotherApp: z.boolean().optional(),
  profileImage: z.string().max(500).optional(),
  instagramUrl: z.string().max(500).optional(),
  youtubeUrl: z.string().max(500).optional(),
  aboutMe: z.string().max(250).optional(),
  topSpecialties: z.array(z.string().min(1).max(60)).max(3).optional(),
  specializationNames: z.array(z.string().min(1)).optional(),
  languageNames: z.array(z.string().min(1)).optional(),
  termsAccepted: z.boolean().optional(),
  dpdpConsentVersion: z.string().max(20).optional(),
});

export const updatePartnerPublicProfileSchema = z.object({
  displayName: z.string().trim().min(2, 'Display name must be at least 2 characters').max(200),
  aboutMe: z.string().trim().max(250, 'Short bio cannot exceed 250 characters').optional(),
  topSpecialties: z.array(z.string().trim().min(1).max(60)).max(3).optional(),
  profileImage: z.string().max(500).optional(),
  instagramUrl: z.string().max(500).optional(),
  youtubeUrl: z.string().max(500).optional(),
  specializationNames: z.array(z.string().min(1)).optional(),
  languageNames: z.array(z.string().min(1)).optional(),
});

export const consultationSettingsSchema = z.object({
  chatRate: z.number().min(0).max(10000).optional(),
  callRate: z.number().min(0).max(10000).optional(),
  videoRate: z.number().min(0).max(10000).optional(),
  chatConsultationsEnabled: z.boolean().optional(),
  audioConsultationsEnabled: z.boolean().optional(),
  videoConsultationsEnabled: z.boolean().optional(),
  preferredShift: z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'NIGHT']).optional(),
  isOnline: z.boolean().optional(),
  deviceId: z.string().trim().min(1).max(255).optional(),
});

export const partnerKycBankSchema = z.object({
  panNumber: z
    .string()
    .regex(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/, 'Invalid PAN format (e.g. ABCPS1234F)')
    .optional(),
  aadhaarMasked: z.string().max(20).optional(),
  digilockerVerified: z.boolean().optional(),
  accountHolderName: z.string().min(2).max(200).optional(),
  accountNumber: z.string().min(5).max(50).optional(),
  bankName: z.string().min(2).max(200).optional(),
  ifscCode: z
    .string()
    .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Invalid IFSC code format')
    .optional(),
  payoutMethod: z.enum(['BANK_TRANSFER', 'UPI']).optional(),
  upiId: z.string().max(100).optional(),
  cancelledChequeUrl: z.string().max(500).optional(),
  cancelledChequeName: z.string().max(200).optional(),
});

export const uploadCancelledChequeSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.enum(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']),
  fileBase64: z.string().min(16, 'Invalid file content'),
});

export const interviewRescheduleSchema = z.object({
  reason: z.string().min(3).max(500),
  preferredSlotNote: z.string().max(200).optional(),
});

export const createWithdrawalSchema = z.object({
  amount: z.number().positive('Amount must be greater than 0').max(500000),
  idempotencyKey: z.string().min(8).max(100).optional(),
});

export const createSupportTicketSchema = z.object({
  category: z
    .enum(['PARTNER_ONBOARDING', 'PARTNER_PAYOUT', 'PARTNER_TECHNICAL', 'GENERAL'])
    .default('PARTNER_ONBOARDING'),
  subject: z.string().min(3).max(200),
  description: z.string().min(5).max(2000),
});

export const rtcTokenRequestSchema = z
  .object({
    sessionId: z.string().min(2).max(100).optional(),
    channelName: z.string().min(2).max(100).optional(),
    uid: z.number().int().min(0).optional(),
    role: z.enum(['publisher', 'subscriber']).default('publisher').optional(),
    mode: z.enum(['AUDIO', 'VIDEO']).default('AUDIO').optional(),
  })
  .refine((d) => Boolean(d.sessionId || d.channelName), {
    message: 'sessionId is required',
    path: ['sessionId'],
  });

export const callActionSchema = z.object({
  mode: z.enum(['AUDIO', 'VIDEO']).default('AUDIO').optional(),
  reason: z.string().max(300).optional(),
});

export type SavePartnerDraftInput = z.infer<typeof savePartnerDraftSchema>;
export type UpdatePartnerPublicProfileInput = z.infer<typeof updatePartnerPublicProfileSchema>;
export type ConsultationSettingsInput = z.infer<typeof consultationSettingsSchema>;
export type PartnerKycBankInput = z.infer<typeof partnerKycBankSchema>;
export type UploadCancelledChequeInput = z.infer<typeof uploadCancelledChequeSchema>;
export type InterviewRescheduleInput = z.infer<typeof interviewRescheduleSchema>;
export type CreateWithdrawalInput = z.infer<typeof createWithdrawalSchema>;
export type CreateSupportTicketInput = z.infer<typeof createSupportTicketSchema>;
export type RtcTokenRequestInput = z.infer<typeof rtcTokenRequestSchema>;
export type CallActionInput = z.infer<typeof callActionSchema>;
