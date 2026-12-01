"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.reviewRefundSchema = exports.adminBlockSchema = exports.adminAdjustmentSchema = exports.createRefundRequestSchema = exports.releaseHoldSchema = exports.captureHoldSchema = exports.createHoldSchema = exports.walletStatementQuerySchema = exports.walletTransactionQuerySchema = exports.verifyTopupSchema = exports.topupOrderSchema = void 0;
const zod_1 = require("zod");
exports.topupOrderSchema = zod_1.z.object({
    amount: zod_1.z.coerce.number().positive('Amount must be positive').max(100000, 'Maximum topup is ₹1,00,000').optional(),
    planId: zod_1.z.string().uuid().optional(),
    currency: zod_1.z.string().default('INR'),
    paymentGateway: zod_1.z.enum(['RAZORPAY', 'CASHFREE', 'PAYTM']).default('RAZORPAY')
}).refine(data => {
    return data.amount !== undefined || data.planId !== undefined;
}, {
    message: 'Either amount or planId must be provided',
    path: ['amount']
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
    amount: zod_1.z.coerce.number().positive('Amount must be positive').optional(),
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
    limit: zod_1.z.string().optional().transform(v => (v ? parseInt(v, 10) : 20)),
    type: zod_1.z.string().optional(),
    status: zod_1.z.string().optional(),
    startDate: zod_1.z.string().optional(),
    endDate: zod_1.z.string().optional()
});
exports.walletStatementQuerySchema = zod_1.z.object({
    startDate: zod_1.z.string().optional(),
    endDate: zod_1.z.string().optional(),
    format: zod_1.z.enum(['json', 'pdf']).default('json')
});
exports.createHoldSchema = zod_1.z.object({
    amount: zod_1.z.coerce.number().positive('Hold amount must be positive'),
    consultationId: zod_1.z.string().max(100).optional(),
    consultation_id: zod_1.z.string().max(100).optional(),
    holdReference: zod_1.z.string().max(100).optional(),
    hold_reference: zod_1.z.string().max(100).optional(),
    purpose: zod_1.z.string().max(100).optional(),
    reference_type: zod_1.z.string().max(100).optional(),
    reference_id: zod_1.z.string().max(100).optional(),
    reason: zod_1.z.string().max(255).optional(),
    expiresInMinutes: zod_1.z.coerce.number().int().positive().max(1440).optional(),
    ttl_minutes: zod_1.z.coerce.number().int().positive().max(1440).optional()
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
exports.captureHoldSchema = zod_1.z.object({
    actualAmount: zod_1.z.coerce.number().min(0).optional(),
    actual_amount: zod_1.z.coerce.number().min(0).optional(),
    capture_amount: zod_1.z.coerce.number().min(0).optional(),
    amount: zod_1.z.coerce.number().min(0).optional(),
    reason: zod_1.z.string().max(255).optional(),
    description: zod_1.z.string().max(255).optional()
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
exports.releaseHoldSchema = zod_1.z.object({
    reason: zod_1.z.string().max(255).optional()
});
exports.createRefundRequestSchema = zod_1.z.object({
    transactionId: zod_1.z.union([zod_1.z.number(), zod_1.z.string().regex(/^\d+$/)]).optional(),
    transaction_id: zod_1.z.union([zod_1.z.number(), zod_1.z.string().regex(/^\d+$/)]).optional(),
    amount: zod_1.z.coerce.number().positive('Refund amount must be positive'),
    reason: zod_1.z.string().min(5, 'Reason must be at least 5 characters').max(255),
    bankDetails: zod_1.z.any().optional(),
    bank_details: zod_1.z.any().optional()
}).transform(data => ({
    transactionId: data.transactionId || data.transaction_id,
    transaction_id: data.transactionId || data.transaction_id,
    amount: data.amount,
    reason: data.reason,
    bankDetails: data.bankDetails || data.bank_details,
    bank_details: data.bankDetails || data.bank_details
}));
exports.adminAdjustmentSchema = zod_1.z.object({
    amount: zod_1.z.coerce.number().positive('Adjustment amount must be positive'),
    accountType: zod_1.z.enum(['REAL', 'PROMOTIONAL', 'REFUND']).default('REAL'),
    reason: zod_1.z.string().min(5, 'A clear reason for the administrative adjustment is required').max(255),
    referenceNo: zod_1.z.string().max(100).optional()
});
exports.adminBlockSchema = zod_1.z.object({
    reason: zod_1.z.string().min(3).max(255).optional()
});
exports.reviewRefundSchema = zod_1.z.object({
    status: zod_1.z.enum(['APPROVED', 'REJECTED']),
    adminRemarks: zod_1.z.string().max(255).optional()
});
