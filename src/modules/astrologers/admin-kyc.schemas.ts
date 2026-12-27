import { z } from 'zod';

export const verifyKycDecisionSchema = z
  .object({
    target: z.enum(['PAN', 'BANK', 'OVERALL']).default('OVERALL'),
    status: z.enum(['VERIFIED', 'REJECTED']),
    rejectionReason: z.string().trim().max(500).optional(),
  })
  .refine(
    (data) =>
      data.status !== 'REJECTED' ||
      (typeof data.rejectionReason === 'string' && data.rejectionReason.length >= 3),
    {
      message: 'rejectionReason (min 3 characters) is required when rejecting KYC',
      path: ['rejectionReason'],
    }
  );

export const verifyDocumentDecisionSchema = z
  .object({
    status: z.enum(['VERIFIED', 'REJECTED']),
    rejectionReason: z.string().trim().max(500).optional(),
  })
  .refine(
    (data) =>
      data.status !== 'REJECTED' ||
      (typeof data.rejectionReason === 'string' && data.rejectionReason.length >= 3),
    {
      message: 'rejectionReason (min 3 characters) is required when rejecting a document',
      path: ['rejectionReason'],
    }
  );

export const verifyQualificationSchema = z
  .object({
    status: z.enum(['VERIFIED', 'REJECTED']),
    rejectionReason: z.string().trim().max(500).optional(),
  })
  .refine(
    (data) =>
      data.status !== 'REJECTED' ||
      (typeof data.rejectionReason === 'string' && data.rejectionReason.length >= 3),
    {
      message: 'rejectionReason (min 3 characters) is required when rejecting a qualification',
      path: ['rejectionReason'],
    }
  );
