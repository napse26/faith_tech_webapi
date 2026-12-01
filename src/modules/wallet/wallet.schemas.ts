import { z } from 'zod';

export const topupOrderSchema = z.object({
  amount: z.coerce.number().positive('Amount must be positive').max(100000, 'Maximum topup is ₹1,00,000'),
  currency: z.string().default('INR')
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

  amount: z.coerce.number().positive('Amount must be positive'),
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
  limit: z.string().optional().transform(v => (v ? parseInt(v, 10) : 10)),
  type: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional()
});
