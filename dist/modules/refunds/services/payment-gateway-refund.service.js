"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paymentGatewayRefundService = exports.PaymentGatewayRefundService = void 0;
const logger_1 = require("../../../common/utils/logger");
const razorpay_client_1 = require("../../../integrations/razorpay/razorpay.client");
/**
 * Payment Gateway Refund adapter (Razorpay original-source refund workflow).
 * Fails closed when Razorpay is unconfigured or paymentId is invalid — never fabricates refund IDs (G-07).
 */
class PaymentGatewayRefundService {
    async submitRefundToOriginalSource(input) {
        const paymentId = (input.paymentId || '').trim();
        if (!paymentId) {
            return {
                submitted: false,
                gatewayRefundId: null,
                status: 'FAILED',
                failureReason: 'Original payment gateway transaction reference is missing',
                provider: 'RAZORPAY'
            };
        }
        if (!paymentId.startsWith('pay_')) {
            return {
                submitted: false,
                gatewayRefundId: null,
                status: 'FAILED',
                failureReason: `Invalid Razorpay payment ID "${paymentId}" for bank refund`,
                provider: 'RAZORPAY'
            };
        }
        if (!(0, razorpay_client_1.isRazorpayConfigured)()) {
            logger_1.logger.error({ bookingId: input.bookingId, paymentId }, 'Razorpay refund failed closed: RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET not configured');
            return {
                submitted: false,
                gatewayRefundId: null,
                status: 'FAILED',
                failureReason: 'Razorpay gateway is not configured for bank refunds',
                provider: 'RAZORPAY'
            };
        }
        const amountPaise = Math.round(Number(input.amount) * 100);
        if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
            return {
                submitted: false,
                gatewayRefundId: null,
                status: 'FAILED',
                failureReason: 'Refund amount must be greater than zero',
                provider: 'RAZORPAY'
            };
        }
        try {
            const razorpay = (0, razorpay_client_1.getRazorpayClient)();
            const rzpRefund = await razorpay.payments.refund(paymentId, {
                amount: amountPaise,
                notes: {
                    bookingId: input.bookingId,
                    idempotencyKey: input.idempotencyKey,
                    ...(input.reason ? { reason: input.reason.slice(0, 200) } : {})
                }
            });
            if (!rzpRefund || !rzpRefund.id) {
                return {
                    submitted: false,
                    gatewayRefundId: null,
                    status: 'FAILED',
                    failureReason: 'Razorpay returned an empty refund response',
                    provider: 'RAZORPAY'
                };
            }
            logger_1.logger.info({
                bookingId: input.bookingId,
                paymentId,
                amount: input.amount,
                currency: input.currency,
                idempotencyKey: input.idempotencyKey,
                gatewayRefundId: rzpRefund.id,
                razorpayStatus: rzpRefund.status
            }, 'Submitted real bank refund via Razorpay Refunds API');
            return {
                submitted: true,
                gatewayRefundId: rzpRefund.id,
                status: 'PROCESSING',
                provider: 'RAZORPAY'
            };
        }
        catch (err) {
            const failureReason = err?.error?.description || err?.message || 'Razorpay refund API call failed';
            logger_1.logger.error({ bookingId: input.bookingId, paymentId, err: failureReason }, 'Razorpay refund API call failed');
            return {
                submitted: false,
                gatewayRefundId: null,
                status: 'FAILED',
                failureReason,
                provider: 'RAZORPAY'
            };
        }
    }
}
exports.PaymentGatewayRefundService = PaymentGatewayRefundService;
exports.paymentGatewayRefundService = new PaymentGatewayRefundService();
