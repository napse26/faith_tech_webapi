"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.configHistoryQuerySchema = exports.adminRefundSettleSchema = exports.adminRefundRetrySchema = exports.adminRefundRejectSchema = exports.adminRefundApproveSchema = exports.adminRefundListQuerySchema = exports.cancelBookingRefundSchema = exports.updateRefundConfigurationSchema = void 0;
const zod_1 = require("zod");
const maxTwoDecimals = (val) => {
    if (!Number.isFinite(val))
        return false;
    return Math.round(val * 100) === Number((val * 100).toFixed(6));
};
const nonNegativeMoney = zod_1.z.coerce
    .number({ invalid_type_error: 'Amount must be a valid number' })
    .min(0, 'Amount must be greater than or equal to zero')
    .max(10000000, 'Amount exceeds system maximum')
    .refine(maxTwoDecimals, 'Amount must have at most 2 decimal places');
const positiveMoney = zod_1.z.coerce
    .number({ invalid_type_error: 'Amount must be a valid number' })
    .positive('Amount must be greater than zero')
    .max(10000000, 'Amount exceeds system maximum')
    .refine(maxTwoDecimals, 'Amount must have at most 2 decimal places');
const maxPolicyEnum = zod_1.z.enum(['REJECT_METHOD', 'SPLIT_REFUND', 'ADMIN_REVIEW']);
exports.updateRefundConfigurationSchema = zod_1.z
    .object({
    bankRefund: zod_1.z
        .object({
        enabled: zod_1.z.boolean().optional(),
        minimumAmount: nonNegativeMoney.optional(),
        maximumAmount: positiveMoney.optional(),
        maximumPolicy: maxPolicyEnum.optional(),
        processingMode: zod_1.z.string().trim().min(2).max(50).optional(),
        processingDays: zod_1.z.coerce.number().int().min(1).max(30).optional()
    })
        .optional(),
    walletRefund: zod_1.z
        .object({
        enabled: zod_1.z.boolean().optional(),
        minimumAmount: nonNegativeMoney.optional(),
        maximumAmount: positiveMoney.optional(),
        maximumPolicy: maxPolicyEnum.optional(),
        processingMode: zod_1.z.string().trim().min(2).max(50).optional()
    })
        .optional(),
    currency: zod_1.z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z]{3}$/, 'Currency must be a valid 3-letter ISO code (e.g., INR)')
        .optional(),
    remarks: zod_1.z.string().trim().max(500).optional()
})
    .refine((data) => {
    if (data.bankRefund?.minimumAmount !== undefined &&
        data.bankRefund?.maximumAmount !== undefined) {
        return data.bankRefund.maximumAmount > data.bankRefund.minimumAmount;
    }
    return true;
}, { message: 'bankRefund.maximumAmount must be greater than bankRefund.minimumAmount', path: ['bankRefund', 'maximumAmount'] })
    .refine((data) => {
    if (data.walletRefund?.minimumAmount !== undefined &&
        data.walletRefund?.maximumAmount !== undefined) {
        return data.walletRefund.maximumAmount > data.walletRefund.minimumAmount;
    }
    return true;
}, { message: 'walletRefund.maximumAmount must be greater than walletRefund.minimumAmount', path: ['walletRefund', 'maximumAmount'] });
exports.cancelBookingRefundSchema = zod_1.z
    .object({
    cancellationReason: zod_1.z.string().trim().min(3, 'Cancellation reason must be at least 3 characters').max(500).optional(),
    reason: zod_1.z.string().trim().min(3, 'Cancellation reason must be at least 3 characters').max(500).optional(),
    refundMethod: zod_1.z.enum(['BANK_ACCOUNT', 'WALLET']).optional(),
    idempotencyKey: zod_1.z.string().trim().max(150).optional()
})
    .refine((data) => Boolean(data.cancellationReason || data.reason), {
    message: 'cancellationReason (or reason) is required',
    path: ['cancellationReason']
});
exports.adminRefundListQuerySchema = zod_1.z.object({
    method: zod_1.z.enum(['BANK_ACCOUNT', 'WALLET']).optional(),
    status: zod_1.z
        .enum(['PENDING', 'PROCESSING', 'SUCCESS', 'PARTIALLY_SUCCESS', 'FAILED', 'REJECTED', 'CANCELLED'])
        .optional(),
    customerId: zod_1.z.coerce.number().int().positive().optional(),
    bookingId: zod_1.z.string().trim().max(100).optional(),
    from: zod_1.z.string().optional(),
    to: zod_1.z.string().optional(),
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(20)
});
exports.adminRefundApproveSchema = zod_1.z.object({
    remarks: zod_1.z.string().trim().max(500).optional()
});
exports.adminRefundRejectSchema = zod_1.z.object({
    rejectionReason: zod_1.z
        .string()
        .trim()
        .min(5, 'A clear rejectionReason of at least 5 characters is required')
        .max(500)
});
exports.adminRefundRetrySchema = zod_1.z.object({
    fallbackToWallet: zod_1.z.boolean().optional().default(false),
    remarks: zod_1.z.string().trim().max(500).optional()
});
exports.adminRefundSettleSchema = zod_1.z.object({
    amount: positiveMoney.optional(),
    method: zod_1.z.enum(['BANK_ACCOUNT', 'WALLET']).optional(),
    gatewayReference: zod_1.z.string().trim().max(200).optional(),
    remarks: zod_1.z.string().trim().max(500).optional()
});
exports.configHistoryQuerySchema = zod_1.z.object({
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(20)
});
