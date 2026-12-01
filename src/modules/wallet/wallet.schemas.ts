import { z } from 'zod';

export const topupOrderSchema = z.object({
  amount: z.coerce.number().positive('Amount must be positive').max(100000, 'Maximum topup is ₹1,00,000').optional(),
  planId: z.string().uuid().optional(),
  currency: z.string().default('INR'),
  paymentGateway: z.enum(['RAZORPAY', 'CASHFREE', 'PAYTM']).default('RAZORPAY')
}).refine(data => {
  return data.amount !== undefined || data.planId !== undefined;
}, {
  message: 'Either amount or planId must be provided',
  path: ['amount']
});

export const verifyTopupSchema = z.object({
  orderId: z.string().min(1).max(255).optional(),
  order_id: z.string().min(1).max(255).optional(),
  razorpay_order_id: z.string().min(1).max(255).optional(),

  paymentId: z.string().min(1).max(255).optional(),
  payment_id: z.string().min(1).max(255).optional(),
  razorpay_payment_id: z.string().min(1).max(255).optional(),

  signature: z.string().max(255).optional(),
  razorpay_signature: z.string().max(255).optional(),

  amount: z.coerce.number().positive('Amount must be positive').optional(),
  idempotencyKey: z.string().max(150).optional(),
  idempotency_key: z.string().max(150).optional()
}).refine(data => {
  const hasOrder = !!(data.orderId || data.order_id || data.razorpay_order_id);
  const hasPayment = !!(data.paymentId || data.payment_id || data.razorpay_payment_id);
  return hasOrder && hasPayment;
}, {
  message: 'Order ID (orderId or razorpay_order_id) and Payment ID (paymentId or razorpay_payment_id) are required',
  path: ['orderId']
}).transform(data => {
  const resolvedOrderId = (data.orderId || data.order_id || data.razorpay_order_id)!.trim();
  const resolvedPaymentId = (data.paymentId || data.payment_id || data.razorpay_payment_id)!.trim();
  const resolvedSignature = data.signature || data.razorpay_signature;
  const resolvedIdempotencyKey = data.idempotencyKey || data.idempotency_key || `topup:${resolvedOrderId}:${resolvedPaymentId}`;

  return {
    orderId: resolvedOrderId,
    paymentId: resolvedPaymentId,
    razorpay_order_id: resolvedOrderId,
    razorpay_payment_id: resolvedPaymentId,
    signature: resolvedSignature,
    razorpay_signature: resolvedSignature,
    amount: data.amount,
    idempotencyKey: resolvedIdempotencyKey,
    idempotency_key: resolvedIdempotencyKey
  };
});

export const walletTransactionQuerySchema = z.object({
  page: z.string().optional().transform(v => (v ? parseInt(v, 10) : 1)),
  limit: z.string().optional().transform(v => (v ? parseInt(v, 10) : 20)),
  type: z.string().optional(),
  status: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional()
});

export const walletStatementQuerySchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  format: z.enum(['json', 'pdf']).default('json')
});

export const createHoldSchema = z.object({
  amount: z.coerce.number().positive('Hold amount must be positive'),
  consultationId: z.string().max(100).optional(),
  consultation_id: z.string().max(100).optional(),
  holdReference: z.string().max(100).optional(),
  hold_reference: z.string().max(100).optional(),
  purpose: z.string().max(100).optional(),
  reference_type: z.string().max(100).optional(),
  reference_id: z.string().max(100).optional(),
  reason: z.string().max(255).optional(),
  expiresInMinutes: z.coerce.number().int().positive().max(1440).optional(),
  ttl_minutes: z.coerce.number().int().positive().max(1440).optional()
}).transform(data => {
  const expiresInMinutes = data.expiresInMinutes || data.ttl_minutes || 60;
  const reason = data.reason || data.purpose;
  const consultId = data.consultationId || data.consultation_id || data.reference_id;
  return {
    amount: data.amount,
    consultationId: consultId,
    holdReference: data.holdReference || data.hold_reference,
    purpose: data.purpose || reason,
    reference_type: data.reference_type,
    reference_id: consultId,
    reason,
    expiresInMinutes,
    ttl_minutes: expiresInMinutes
  };
});

export const captureHoldSchema = z.object({
  actualAmount: z.coerce.number().min(0).optional(),
  actual_amount: z.coerce.number().min(0).optional(),
  capture_amount: z.coerce.number().min(0).optional(),
  amount: z.coerce.number().min(0).optional(),
  reason: z.string().max(255).optional(),
  description: z.string().max(255).optional()
}).transform(data => {
  const actualAmount = data.actualAmount ?? data.actual_amount ?? data.capture_amount ?? data.amount ?? 0;
  const reason = data.reason || data.description;
  return {
    actualAmount,
    actual_amount: actualAmount,
    capture_amount: actualAmount,
    reason,
    description: reason
  };
});

export const releaseHoldSchema = z.object({
  reason: z.string().max(255).optional()
});

export const createRefundRequestSchema = z.object({
  transactionId: z.union([z.number(), z.string().regex(/^\d+$/)]).optional(),
  transaction_id: z.union([z.number(), z.string().regex(/^\d+$/)]).optional(),
  amount: z.coerce.number().positive('Refund amount must be positive'),
  reason: z.string().min(5, 'Reason must be at least 5 characters').max(255),
  bankDetails: z.any().optional(),
  bank_details: z.any().optional()
}).transform(data => ({
  transactionId: data.transactionId || data.transaction_id,
  transaction_id: data.transactionId || data.transaction_id,
  amount: data.amount,
  reason: data.reason,
  bankDetails: data.bankDetails || data.bank_details,
  bank_details: data.bankDetails || data.bank_details
}));

export const adminAdjustmentSchema = z.object({
  amount: z.coerce.number().positive('Adjustment amount must be positive'),
  accountType: z.enum(['REAL', 'PROMOTIONAL', 'REFUND']).default('REAL'),
  reason: z.string().min(5, 'A clear reason for the administrative adjustment is required').max(255),
  referenceNo: z.string().max(100).optional()
});

export const adminBlockSchema = z.object({
  reason: z.string().min(3).max(255).optional()
});

export const reviewRefundSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED']),
  adminRemarks: z.string().max(255).optional()
});
