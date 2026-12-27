"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifyQualificationSchema = exports.verifyDocumentDecisionSchema = exports.verifyKycDecisionSchema = void 0;
const zod_1 = require("zod");
exports.verifyKycDecisionSchema = zod_1.z
    .object({
    target: zod_1.z.enum(['PAN', 'BANK', 'OVERALL']).default('OVERALL'),
    status: zod_1.z.enum(['VERIFIED', 'REJECTED']),
    rejectionReason: zod_1.z.string().trim().max(500).optional(),
})
    .refine((data) => data.status !== 'REJECTED' ||
    (typeof data.rejectionReason === 'string' && data.rejectionReason.length >= 3), {
    message: 'rejectionReason (min 3 characters) is required when rejecting KYC',
    path: ['rejectionReason'],
});
exports.verifyDocumentDecisionSchema = zod_1.z
    .object({
    status: zod_1.z.enum(['VERIFIED', 'REJECTED']),
    rejectionReason: zod_1.z.string().trim().max(500).optional(),
})
    .refine((data) => data.status !== 'REJECTED' ||
    (typeof data.rejectionReason === 'string' && data.rejectionReason.length >= 3), {
    message: 'rejectionReason (min 3 characters) is required when rejecting a document',
    path: ['rejectionReason'],
});
exports.verifyQualificationSchema = zod_1.z
    .object({
    status: zod_1.z.enum(['VERIFIED', 'REJECTED']),
    rejectionReason: zod_1.z.string().trim().max(500).optional(),
})
    .refine((data) => data.status !== 'REJECTED' ||
    (typeof data.rejectionReason === 'string' && data.rejectionReason.length >= 3), {
    message: 'rejectionReason (min 3 characters) is required when rejecting a qualification',
    path: ['rejectionReason'],
});
