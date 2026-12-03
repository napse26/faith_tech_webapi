import { z } from 'zod';

const maxTwoDecimals = (val: number) => {
  if (!Number.isFinite(val)) return false;
  return Math.round(val * 100) === Number((val * 100).toFixed(6));
};

const nonNegativeMoney = z.coerce
  .number({ invalid_type_error: 'Amount must be a valid number' })
  .min(0, 'Amount must be greater than or equal to zero')
  .max(10000000, 'Amount exceeds system maximum')
  .refine(maxTwoDecimals, 'Amount must have at most 2 decimal places');

const positiveMoney = z.coerce
  .number({ invalid_type_error: 'Amount must be a valid number' })
  .positive('Amount must be greater than zero')
  .max(10000000, 'Amount exceeds system maximum')
  .refine(maxTwoDecimals, 'Amount must have at most 2 decimal places');

const maxPolicyEnum = z.enum(['REJECT_METHOD', 'SPLIT_REFUND', 'ADMIN_REVIEW']);

export const updateRefundConfigurationSchema = z
  .object({
    bankRefund: z
      .object({
        enabled: z.boolean().optional(),
        minimumAmount: nonNegativeMoney.optional(),
        maximumAmount: positiveMoney.optional(),
        maximumPolicy: maxPolicyEnum.optional(),
        processingMode: z.string().trim().min(2).max(50).optional(),
        processingDays: z.coerce.number().int().min(1).max(30).optional()
      })
      .optional(),
    walletRefund: z
      .object({
        enabled: z.boolean().optional(),
        minimumAmount: nonNegativeMoney.optional(),
        maximumAmount: positiveMoney.optional(),
        maximumPolicy: maxPolicyEnum.optional(),
        processingMode: z.string().trim().min(2).max(50).optional()
      })
      .optional(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Currency must be a valid 3-letter ISO code (e.g., INR)')
      .optional(),
    remarks: z.string().trim().max(500).optional()
  })
  .refine(
    (data) => {
      if (
        data.bankRefund?.minimumAmount !== undefined &&
        data.bankRefund?.maximumAmount !== undefined
      ) {
        return data.bankRefund.maximumAmount > data.bankRefund.minimumAmount;
      }
      return true;
    },
    { message: 'bankRefund.maximumAmount must be greater than bankRefund.minimumAmount', path: ['bankRefund', 'maximumAmount'] }
  )
  .refine(
    (data) => {
      if (
        data.walletRefund?.minimumAmount !== undefined &&
        data.walletRefund?.maximumAmount !== undefined
      ) {
        return data.walletRefund.maximumAmount > data.walletRefund.minimumAmount;
      }
      return true;
    },
    { message: 'walletRefund.maximumAmount must be greater than walletRefund.minimumAmount', path: ['walletRefund', 'maximumAmount'] }
  );

export const cancelBookingRefundSchema = z
  .object({
    cancellationReason: z.string().trim().min(3, 'Cancellation reason must be at least 3 characters').max(500).optional(),
    reason: z.string().trim().min(3, 'Cancellation reason must be at least 3 characters').max(500).optional(),
    refundMethod: z.enum(['BANK_ACCOUNT', 'WALLET']).optional(),
    idempotencyKey: z.string().trim().max(150).optional()
  })
  .refine((data) => Boolean(data.cancellationReason || data.reason), {
    message: 'cancellationReason (or reason) is required',
    path: ['cancellationReason']
  });

export const adminRefundListQuerySchema = z.object({
  method: z.enum(['BANK_ACCOUNT', 'WALLET']).optional(),
  status: z
    .enum(['PENDING', 'PROCESSING', 'SUCCESS', 'PARTIALLY_SUCCESS', 'FAILED', 'REJECTED', 'CANCELLED'])
    .optional(),
  customerId: z.coerce.number().int().positive().optional(),
  bookingId: z.string().trim().max(100).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});

export const adminRefundApproveSchema = z.object({
  remarks: z.string().trim().max(500).optional()
});

export const adminRefundRejectSchema = z.object({
  rejectionReason: z
    .string()
    .trim()
    .min(5, 'A clear rejectionReason of at least 5 characters is required')
    .max(500)
});

export const adminRefundRetrySchema = z.object({
  fallbackToWallet: z.boolean().optional().default(false),
  remarks: z.string().trim().max(500).optional()
});

export const adminRefundSettleSchema = z.object({
  amount: positiveMoney.optional(),
  method: z.enum(['BANK_ACCOUNT', 'WALLET']).optional(),
  gatewayReference: z.string().trim().max(200).optional(),
  remarks: z.string().trim().max(500).optional()
});

export const configHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});
