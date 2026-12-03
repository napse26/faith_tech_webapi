import { z } from 'zod';

const maxTwoDecimals = (val: number) => {
  if (!Number.isFinite(val)) return false;
  return Math.round(val * 100) === Number((val * 100).toFixed(6));
};

const monetaryAmountSchema = z.coerce
  .number({ invalid_type_error: 'Price must be a valid number' })
  .positive('Price must be greater than zero')
  .max(100000, 'Price exceeds maximum permitted limit')
  .refine(maxTwoDecimals, 'Price must have at most 2 decimal places');

const optionalIsoDateSchema = z
  .string()
  .datetime({ offset: true, message: 'Must be a valid ISO-8601 datetime string' })
  .or(z.string().regex(/^\d{4}-\d{2}-\d{2}(T.*)?$/, 'Must be a valid date string'))
  .nullable()
  .optional();

export const submitOfferPriceSchema = z
  .object({
    serviceType: z.string().trim().min(2, 'serviceType is required').max(50),
    proposedOfferPrice: monetaryAmountSchema,
    reason: z.string().trim().max(500).optional(),
    effectiveFrom: optionalIsoDateSchema,
    effectiveUntil: optionalIsoDateSchema
  })
  .refine(
    (data) => {
      if (data.effectiveFrom && data.effectiveUntil) {
        return new Date(data.effectiveUntil).getTime() > new Date(data.effectiveFrom).getTime();
      }
      return true;
    },
    { message: 'effectiveUntil must be after effectiveFrom', path: ['effectiveUntil'] }
  );

export const updateOfferPriceSchema = z
  .object({
    proposedOfferPrice: monetaryAmountSchema,
    reason: z.string().trim().max(500).optional(),
    effectiveFrom: optionalIsoDateSchema,
    effectiveUntil: optionalIsoDateSchema
  })
  .refine(
    (data) => {
      if (data.effectiveFrom && data.effectiveUntil) {
        return new Date(data.effectiveUntil).getTime() > new Date(data.effectiveFrom).getTime();
      }
      return true;
    },
    { message: 'effectiveUntil must be after effectiveFrom', path: ['effectiveUntil'] }
  );

export const cancelPricingRequestSchema = z.object({
  reason: z.string().trim().max(500).optional()
});

export const approvePricingRequestSchema = z
  .object({
    remarks: z.string().trim().max(500).optional(),
    effectiveFrom: optionalIsoDateSchema,
    effectiveUntil: optionalIsoDateSchema
  })
  .refine(
    (data) => {
      if (data.effectiveFrom && data.effectiveUntil) {
        return new Date(data.effectiveUntil).getTime() > new Date(data.effectiveFrom).getTime();
      }
      return true;
    },
    { message: 'effectiveUntil must be after effectiveFrom', path: ['effectiveUntil'] }
  );

export const rejectPricingRequestSchema = z.object({
  rejectionReason: z
    .string()
    .trim()
    .min(5, 'A clear rejectionReason of at least 5 characters is required')
    .max(500)
});

export const astrologerPricingRequestsQuerySchema = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'SUPERSEDED', 'EXPIRED']).optional(),
  serviceType: z.string().trim().max(50).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20)
});

export const adminPricingRequestsQuerySchema = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'SUPERSEDED', 'EXPIRED']).optional(),
  astrologerId: z.coerce.number().int().positive().optional(),
  serviceType: z.string().trim().max(50).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.enum(['submittedAt_desc', 'submittedAt_asc', 'discount_desc']).default('submittedAt_desc')
});

export const adminPricingHistoryQuerySchema = z.object({
  astrologerId: z.coerce.number().int().positive().optional(),
  serviceType: z.string().trim().max(50).optional(),
  adminId: z.coerce.number().int().positive().optional(),
  status: z.string().trim().max(50).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});
