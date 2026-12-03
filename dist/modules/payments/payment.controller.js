"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paymentController = exports.PaymentController = void 0;
const wallet_service_1 = require("../wallet/wallet.service");
const database_1 = require("../../config/database");
const api_response_1 = require("../../common/types/api-response");
const app_error_1 = require("../../common/errors/app-error");
const logger_1 = require("../../common/utils/logger");
const refund_service_1 = require("../refunds/services/refund.service");
const env_1 = require("../../config/env");
const razorpay_client_1 = require("../../integrations/razorpay/razorpay.client");
function isAdminRequest(req) {
    const roles = req.user?.roles || (req.user?.role ? [req.user.role] : []);
    return roles.some((r) => ['ADMIN', 'SUPER_ADMIN'].includes(r.toUpperCase()));
}
class PaymentController {
    /**
     * POST /api/v1/payments/orders: Create payment order
     */
    async createOrder(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.createTopupOrder(req.user.userId, req.body);
            res.status(201).json((0, api_response_1.createSuccessResponse)(result, 'Payment order created successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * GET /api/v1/payments/orders/:id: Get payment order
     */
    async getOrder(req, res, next) {
        try {
            const orderId = req.params.id.trim();
            const order = await database_1.prisma.payment_orders.findFirst({
                where: {
                    OR: [{ order_id: orderId }, { gateway_order_id: orderId }]
                }
            });
            if (!order) {
                throw new app_error_1.NotFoundError('Payment order not found', 'ORDER_NOT_FOUND');
            }
            if (!isAdminRequest(req) && order.user_id !== req.user.userId) {
                throw new app_error_1.ForbiddenError('Payment order does not belong to this user', 'ORDER_ACCESS_DENIED');
            }
            const notesObj = order.notes && typeof order.notes === 'object' && !Array.isArray(order.notes)
                ? order.notes
                : {};
            res.status(200).json((0, api_response_1.createSuccessResponse)({
                order_id: order.order_id,
                user_id: Number(order.user_id),
                amount: Number(order.amount),
                currency: order.currency,
                bonus_amount: Number(order.bonus_amount),
                payment_gateway: order.payment_gateway,
                gateway_order_id: order.gateway_order_id,
                payment_id: notesObj.paymentId || null,
                status: order.status,
                created_at: order.created_at,
                updated_at: order.updated_at
            }, 'Payment order retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * POST /api/v1/payments/verify: Verify payment result
     */
    async verifyPayment(req, res, next) {
        try {
            const result = await wallet_service_1.walletService.verifyTopupPayment(req.user.userId, req.body);
            const message = 'already_verified' in result && result.already_verified
                ? 'Payment already verified and credited to wallet'
                : 'Payment verified and credited to wallet';
            res.status(200).json((0, api_response_1.createSuccessResponse)(result, message, req.traceId));
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * GET /api/v1/payments/transactions/:id: Payment transaction details
     */
    async getPaymentTransaction(req, res, next) {
        try {
            const rawId = req.params.id.trim();
            if (!/^\d+$/.test(rawId)) {
                throw new app_error_1.BadRequestError('Invalid payment transaction ID', 'INVALID_TRANSACTION_ID');
            }
            const id = BigInt(rawId);
            const isAdmin = isAdminRequest(req);
            const userId = req.user.userId;
            const txn = await database_1.prisma.payment_transactions.findUnique({
                where: { payment_transaction_id: id }
            });
            if (txn && (isAdmin || txn.user_id === userId)) {
                res.status(200).json((0, api_response_1.createSuccessResponse)({
                    payment_transaction_id: Number(txn.payment_transaction_id),
                    user_id: Number(txn.user_id),
                    gateway_order_id: txn.gateway_order_id,
                    gateway_payment_id: txn.gateway_payment_id,
                    amount: Number(txn.amount),
                    payment_status: txn.payment_status,
                    payment_method: txn.payment_method,
                    created_at: txn.created_on
                }, 'Payment transaction details retrieved', req.traceId));
                return;
            }
            // Fallback: check wallet_transactions owned by the authenticated user
            const walletTxn = await database_1.prisma.wallet_transactions.findUnique({
                where: { wallet_transaction_id: id },
                include: { wallets: true }
            });
            if (walletTxn && (isAdmin || walletTxn.wallets?.user_id === userId)) {
                res.status(200).json((0, api_response_1.createSuccessResponse)({
                    payment_transaction_id: Number(walletTxn.wallet_transaction_id),
                    user_id: Number(walletTxn.wallets?.user_id ?? 0),
                    gateway_order_id: walletTxn.reference_id,
                    gateway_payment_id: walletTxn.reference_no,
                    amount: Number(walletTxn.amount),
                    payment_status: walletTxn.status || 'SUCCESS',
                    payment_method: 'ONLINE',
                    created_at: walletTxn.created_on
                }, 'Payment transaction details retrieved', req.traceId));
                return;
            }
            if (txn || walletTxn) {
                throw new app_error_1.ForbiddenError('Payment transaction does not belong to this user', 'TRANSACTION_ACCESS_DENIED');
            }
            throw new app_error_1.NotFoundError('Payment transaction not found', 'PAYMENT_TXN_NOT_FOUND');
        }
        catch (error) {
            next(error);
        }
    }
    /**
     * POST /api/v1/payments/webhooks/:provider: Webhook handler
     */
    async handleWebhook(req, res, next) {
        try {
            const provider = req.params.provider;
            // Verify Razorpay webhook HMAC-SHA256 signature when RAZORPAY_WEBHOOK_SECRET is configured
            if (provider.toLowerCase() === 'razorpay' && env_1.env.RAZORPAY_WEBHOOK_SECRET) {
                const signatureHeader = String(req.headers['x-razorpay-signature'] || '');
                const rawBody = req.rawBody || JSON.stringify(req.body || {});
                if (!(0, razorpay_client_1.verifyRazorpayWebhookSignature)(rawBody, signatureHeader)) {
                    logger_1.logger.warn({ provider }, 'Rejected Razorpay webhook due to invalid signature');
                    res.status(400).json((0, api_response_1.createErrorResponse)('Invalid webhook signature', [{ code: 'INVALID_WEBHOOK_SIGNATURE', message: 'Razorpay webhook signature mismatch' }], req.traceId));
                    return;
                }
            }
            const eventId = req.headers['x-razorpay-event-id'] ||
                req.body?.event_id ||
                `wh_${provider}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
            const eventType = req.body?.event || 'payment.captured';
            logger_1.logger.info({ provider, eventId, eventType }, 'Incoming payment gateway webhook');
            // Check webhook idempotency
            const existing = await database_1.prisma.payment_webhook_events.findUnique({
                where: { event_id: String(eventId) }
            });
            if (existing) {
                res.status(200).json((0, api_response_1.createSuccessResponse)({ received: true, status: 'ALREADY_PROCESSED' }, 'Webhook already processed', req.traceId));
                return;
            }
            // Record webhook event
            await database_1.prisma.payment_webhook_events.create({
                data: {
                    provider,
                    event_id: String(eventId),
                    event_type: String(eventType),
                    payload: req.body || {},
                    status: 'PROCESSED'
                }
            });
            // Route refund webhooks (refund.processed / refund.succeeded / refund.failed) idempotently
            if (String(eventType).toLowerCase().startsWith('refund.')) {
                const refundEntity = req.body?.payload?.refund?.entity || req.body?.data || req.body;
                const gatewayRefundId = refundEntity?.id || refundEntity?.refund_id || req.body?.paymentGatewayRefundId;
                const amountPaise = refundEntity?.amount || 0;
                const amountRupees = amountPaise > 0
                    ? amountPaise / 100
                    : req.body?.amountRupees
                        ? Number(req.body.amountRupees)
                        : undefined;
                const failureReason = refundEntity?.error_description || req.body?.failureReason;
                if (gatewayRefundId) {
                    const refundHookResult = await refund_service_1.refundService.handleGatewayRefundWebhook({
                        gatewayRefundId: String(gatewayRefundId),
                        eventType: String(eventType),
                        amountRupees,
                        failureReason
                    });
                    res.status(200).json((0, api_response_1.createSuccessResponse)({ received: true, status: 'PROCESSED', refundWebhook: refundHookResult }, 'Refund webhook processed successfully', req.traceId));
                    return;
                }
            }
            // Extract payment details if capture event
            const payloadData = req.body?.payload?.payment?.entity || req.body?.data || req.body;
            const orderId = payloadData?.order_id ||
                payloadData?.gateway_order_id ||
                payloadData?.notes?.orderId ||
                req.body?.order_id ||
                req.body?.orderId;
            const paymentId = payloadData?.id ||
                payloadData?.payment_id ||
                payloadData?.gateway_payment_id ||
                req.body?.payment_id ||
                req.body?.paymentId;
            const amountPaise = payloadData?.amount || 0;
            const amountRupees = amountPaise > 0 ? amountPaise / 100 : Number(req.body?.amount || 0);
            if (orderId && paymentId) {
                const order = await database_1.prisma.payment_orders.findFirst({
                    where: {
                        OR: [{ order_id: String(orderId) }, { gateway_order_id: String(orderId) }]
                    }
                });
                if (order && order.status !== 'SUCCESS') {
                    await wallet_service_1.walletService.verifyTopupPayment(order.user_id, {
                        orderId: order.order_id,
                        paymentId: String(paymentId),
                        amount: amountRupees > 0 ? amountRupees : undefined,
                        idempotencyKey: `wh:${eventId}`,
                        skipSignatureCheck: true
                    });
                }
            }
            res.status(200).json((0, api_response_1.createSuccessResponse)({ received: true, status: 'PROCESSED' }, 'Webhook processed successfully', req.traceId));
        }
        catch (error) {
            logger_1.logger.error({ error }, 'Webhook processing failed');
            // Always acknowledge webhook with 200 or pass error
            res.status(200).json((0, api_response_1.createSuccessResponse)({ received: true, status: 'ACKNOWLEDGED' }, 'Webhook acknowledged', req.traceId));
        }
    }
}
exports.PaymentController = PaymentController;
exports.paymentController = new PaymentController();
