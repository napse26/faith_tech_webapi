"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.walletTransactionQuerySchema = exports.verifyTopupSchema = exports.topupOrderSchema = void 0;
const zod_1 = require("zod");
exports.topupOrderSchema = zod_1.z.object({
    amount: zod_1.z.coerce.number().positive('Amount must be positive').max(100000, 'Maximum topup is ₹1,00,000'),
    currency: zod_1.z.string().default('INR')
});
exports.verifyTopupSchema = zod_1.z.object({
    orderId: zod_1.z.string().min(1).max(255).optional(),
    order_id: zod_1.z.string().min(1).max(255).optional(),
    razorpay_order_id: zod_1.z.string().min(1).max(255).optional(),
    paymentId: zod_1.z.string().min(1).max(255).optional(),
    payment_id: zod_1.z.string().min(1).max(255).optional(),
    razorpay_payment_id: zod_1.z.string().min(1).max(255).optional(),
    signature: zod_1.z.string().max(255).optional(),
    razorpay_signature: zod_1.z.string().max(255).optional(),
    amount: zod_1.z.coerce.number().positive('Amount must be positive'),
    idempotencyKey: zod_1.z.string().max(150).optional(),
    idempotency_key: zod_1.z.string().max(150).optional()
}).refine(data => {
    const hasOrder = !!(data.orderId || data.order_id || data.razorpay_order_id);
    const hasPayment = !!(data.paymentId || data.payment_id || data.razorpay_payment_id);
    return hasOrder && hasPayment;
}, {
    message: 'Order ID (orderId or razorpay_order_id) and Payment ID (paymentId or razorpay_payment_id) are required',
    path: ['orderId']
}).transform(data => {
    const resolvedOrderId = (data.orderId || data.order_id || data.razorpay_order_id).trim();
    const resolvedPaymentId = (data.paymentId || data.payment_id || data.razorpay_payment_id).trim();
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
exports.walletTransactionQuerySchema = zod_1.z.object({
    page: zod_1.z.string().optional().transform(v => (v ? parseInt(v, 10) : 1)),
    limit: zod_1.z.string().optional().transform(v => (v ? parseInt(v, 10) : 10)),
    type: zod_1.z.string().optional(),
    startDate: zod_1.z.string().optional(),
    endDate: zod_1.z.string().optional()
});
