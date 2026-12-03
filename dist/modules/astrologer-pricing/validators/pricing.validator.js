"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminPricingHistoryQuerySchema = exports.adminPricingRequestsQuerySchema = exports.astrologerPricingRequestsQuerySchema = exports.rejectPricingRequestSchema = exports.approvePricingRequestSchema = exports.cancelPricingRequestSchema = exports.updateOfferPriceSchema = exports.submitOfferPriceSchema = void 0;
const zod_1 = require("zod");
const maxTwoDecimals = (val) => {
    if (!Number.isFinite(val))
        return false;
    return Math.round(val * 100) === Number((val * 100).toFixed(6));
};
const monetaryAmountSchema = zod_1.z.coerce
    .number({ invalid_type_error: 'Price must be a valid number' })
    .positive('Price must be greater than zero')
    .max(100000, 'Price exceeds maximum permitted limit')
    .refine(maxTwoDecimals, 'Price must have at most 2 decimal places');
const optionalIsoDateSchema = zod_1.z
    .string()
    .datetime({ offset: true, message: 'Must be a valid ISO-8601 datetime string' })
    .or(zod_1.z.string().regex(/^\d{4}-\d{2}-\d{2}(T.*)?$/, 'Must be a valid date string'))
    .nullable()
    .optional();
exports.submitOfferPriceSchema = zod_1.z
    .object({
    serviceType: zod_1.z.string().trim().min(2, 'serviceType is required').max(50),
    proposedOfferPrice: monetaryAmountSchema,
    reason: zod_1.z.string().trim().max(500).optional(),
    effectiveFrom: optionalIsoDateSchema,
    effectiveUntil: optionalIsoDateSchema
})
    .refine((data) => {
    if (data.effectiveFrom && data.effectiveUntil) {
        return new Date(data.effectiveUntil).getTime() > new Date(data.effectiveFrom).getTime();
    }
    return true;
}, { message: 'effectiveUntil must be after effectiveFrom', path: ['effectiveUntil'] });
exports.updateOfferPriceSchema = zod_1.z
    .object({
    proposedOfferPrice: monetaryAmountSchema,
    reason: zod_1.z.string().trim().max(500).optional(),
    effectiveFrom: optionalIsoDateSchema,
    effectiveUntil: optionalIsoDateSchema
})
    .refine((data) => {
    if (data.effectiveFrom && data.effectiveUntil) {
        return new Date(data.effectiveUntil).getTime() > new Date(data.effectiveFrom).getTime();
    }
    return true;
}, { message: 'effectiveUntil must be after effectiveFrom', path: ['effectiveUntil'] });
exports.cancelPricingRequestSchema = zod_1.z.object({
    reason: zod_1.z.string().trim().max(500).optional()
});
exports.approvePricingRequestSchema = zod_1.z
    .object({
    remarks: zod_1.z.string().trim().max(500).optional(),
    effectiveFrom: optionalIsoDateSchema,
    effectiveUntil: optionalIsoDateSchema
})
    .refine((data) => {
    if (data.effectiveFrom && data.effectiveUntil) {
        return new Date(data.effectiveUntil).getTime() > new Date(data.effectiveFrom).getTime();
    }
    return true;
}, { message: 'effectiveUntil must be after effectiveFrom', path: ['effectiveUntil'] });
exports.rejectPricingRequestSchema = zod_1.z.object({
    rejectionReason: zod_1.z
        .string()
        .trim()
        .min(5, 'A clear rejectionReason of at least 5 characters is required')
        .max(500)
});
exports.astrologerPricingRequestsQuerySchema = zod_1.z.object({
    status: zod_1.z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'SUPERSEDED', 'EXPIRED']).optional(),
    serviceType: zod_1.z.string().trim().max(50).optional(),
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(50).default(20)
});
exports.adminPricingRequestsQuerySchema = zod_1.z.object({
    status: zod_1.z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'SUPERSEDED', 'EXPIRED']).optional(),
    astrologerId: zod_1.z.coerce.number().int().positive().optional(),
    serviceType: zod_1.z.string().trim().max(50).optional(),
    from: zod_1.z.string().optional(),
    to: zod_1.z.string().optional(),
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(20),
    sortBy: zod_1.z.enum(['submittedAt_desc', 'submittedAt_asc', 'discount_desc']).default('submittedAt_desc')
});
exports.adminPricingHistoryQuerySchema = zod_1.z.object({
    astrologerId: zod_1.z.coerce.number().int().positive().optional(),
    serviceType: zod_1.z.string().trim().max(50).optional(),
    adminId: zod_1.z.coerce.number().int().positive().optional(),
    status: zod_1.z.string().trim().max(50).optional(),
    from: zod_1.z.string().optional(),
    to: zod_1.z.string().optional(),
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(20)
});
