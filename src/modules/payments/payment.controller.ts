import { Request, Response, NextFunction } from 'express';
import { walletService } from '../wallet/wallet.service';
import { prisma } from '../../config/database';
import { createSuccessResponse, createErrorResponse } from '../../common/types/api-response';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../common/errors/app-error';
import { logger } from '../../common/utils/logger';
import { refundService } from '../refunds/services/refund.service';
import { env } from '../../config/env';
import {
  getRazorpayClient,
  isRazorpayConfigured,
  verifyRazorpayWebhookSignature
} from '../../integrations/razorpay/razorpay.client';

function isAdminRequest(req: Request): boolean {
  const roles = req.user?.roles || (req.user?.role ? [req.user.role] : []);
  return roles.some((r) => ['ADMIN', 'SUPER_ADMIN'].includes(r.toUpperCase()));
}

export class PaymentController {
  /**
   * POST /api/v1/payments/orders: Create payment order
   */
  async createOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.createTopupOrder(req.user!.userId, req.body);
      res.status(201).json(
        createSuccessResponse(result, 'Payment order created successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/payments/orders/:id: Get payment order
   */
  async getOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const orderId = (req.params.id as string).trim();
      let order = await prisma.payment_orders.findFirst({
        where: {
          OR: [{ order_id: orderId }, { gateway_order_id: orderId }]
        }
      });

      if (!order) {
        throw new NotFoundError('Payment order not found', 'ORDER_NOT_FOUND');
      }

      if (!isAdminRequest(req) && order.user_id !== req.user!.userId) {
        throw new ForbiddenError('Payment order does not belong to this user', 'ORDER_ACCESS_DENIED');
      }

      // Pull fallback from Razorpay API if order is still PENDING (handles delayed/missed webhooks on app crash)
      if (
        order.status === 'PENDING' &&
        order.gateway_order_id?.startsWith('order_') &&
        isRazorpayConfigured()
      ) {
        try {
          const razorpay = getRazorpayClient();
          const paymentsPage = await razorpay.orders.fetchPayments(order.gateway_order_id);
          const items = Array.isArray(paymentsPage?.items) ? paymentsPage.items : [];
          const captured = items.find((p) => p.status === 'captured' && p.id);
          if (captured) {
            const amountRupees =
              typeof captured.amount === 'number' && captured.amount > 0
                ? captured.amount / 100
                : undefined;
            await walletService.verifyTopupPayment(
              order.user_id,
              {
                orderId: order.order_id,
                paymentId: String(captured.id),
                amount: amountRupees,
                idempotencyKey: `poll:${captured.id}`
              },
              { trustedServerVerification: true }
            );
            const refreshed = await prisma.payment_orders.findUnique({
              where: { order_id: order.order_id }
            });
            if (refreshed) {
              order = refreshed;
            }
          }
        } catch (pullErr) {
          logger.warn({ orderId: order.order_id, pullErr }, 'Razorpay order pull fallback skipped');
        }
      }

      const notesObj =
        order.notes && typeof order.notes === 'object' && !Array.isArray(order.notes)
          ? (order.notes as Record<string, any>)
          : {};

      const baseAmount = Number(order.base_amount ?? order.amount);
      const gstPercentage = Number(order.gst_percentage ?? 0);
      const gstAmount = Number(order.gst_amount ?? 0);
      const totalPayable = Number(order.total_payable ?? baseAmount + gstAmount);

      res.status(200).json(
        createSuccessResponse(
          {
            order_id: order.order_id,
            user_id: Number(order.user_id),
            amount: totalPayable,
            base_amount: baseAmount,
            gst_percentage: gstPercentage,
            gst_amount: gstAmount,
            total_payable: totalPayable,
            currency: order.currency,
            bonus_amount: Number(order.bonus_amount),
            payment_gateway: order.payment_gateway,
            gateway_order_id: order.gateway_order_id,
            payment_id: notesObj.paymentId || null,
            status: order.status,
            created_at: order.created_at,
            updated_at: order.updated_at
          },
          'Payment order retrieved successfully',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/payments/verify: Verify payment result
   */
  async verifyPayment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.verifyTopupPayment(req.user!.userId, req.body);
      const message =
        'already_verified' in result && result.already_verified
          ? 'Payment already verified and credited to wallet'
          : 'Payment verified and credited to wallet';
      res.status(200).json(createSuccessResponse(result, message, req.traceId));
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/payments/transactions/:id: Payment transaction details
   */
  async getPaymentTransaction(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const rawId = (req.params.id as string).trim();
      if (!/^\d+$/.test(rawId)) {
        throw new BadRequestError('Invalid payment transaction ID', 'INVALID_TRANSACTION_ID');
      }

      const id = BigInt(rawId);
      const isAdmin = isAdminRequest(req);
      const userId = req.user!.userId;

      const txn = await prisma.payment_transactions.findUnique({
        where: { payment_transaction_id: id }
      });

      if (txn && (isAdmin || txn.user_id === userId)) {
        res.status(200).json(
          createSuccessResponse(
            {
              payment_transaction_id: Number(txn.payment_transaction_id),
              user_id: Number(txn.user_id),
              gateway_order_id: txn.gateway_order_id,
              gateway_payment_id: txn.gateway_payment_id,
              amount: Number(txn.amount),
              payment_status: txn.payment_status,
              payment_method: txn.payment_method,
              created_at: txn.created_on
            },
            'Payment transaction details retrieved',
            req.traceId
          )
        );
        return;
      }

      // Fallback: check wallet_transactions owned by the authenticated user
      const walletTxn = await prisma.wallet_transactions.findUnique({
        where: { wallet_transaction_id: id },
        include: { wallets: true }
      });

      if (walletTxn && (isAdmin || walletTxn.wallets?.user_id === userId)) {
        res.status(200).json(
          createSuccessResponse(
            {
              payment_transaction_id: Number(walletTxn.wallet_transaction_id),
              user_id: Number(walletTxn.wallets?.user_id ?? 0),
              gateway_order_id: walletTxn.reference_id,
              gateway_payment_id: walletTxn.reference_no,
              amount: Number(walletTxn.amount),
              payment_status: walletTxn.status || 'SUCCESS',
              payment_method: 'ONLINE',
              created_at: walletTxn.created_on
            },
            'Payment transaction details retrieved',
            req.traceId
          )
        );
        return;
      }

      if (txn || walletTxn) {
        throw new ForbiddenError('Payment transaction does not belong to this user', 'TRANSACTION_ACCESS_DENIED');
      }

      throw new NotFoundError('Payment transaction not found', 'PAYMENT_TXN_NOT_FOUND');
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/payments/webhooks/:provider: Webhook handler
   */
  async handleWebhook(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const provider = String(req.params.provider || '').trim();

      // Fail-closed: only Razorpay webhooks are supported (G-02)
      if (provider.toLowerCase() !== 'razorpay') {
        logger.warn({ provider, ip: req.ip }, 'Rejected webhook from unsupported payment provider');
        res.status(400).json(
          createErrorResponse(
            `Unsupported webhook provider "${provider}"`,
            [{ code: 'UNSUPPORTED_WEBHOOK_PROVIDER', message: 'Only razorpay webhooks are supported' }],
            req.traceId,
            'UNSUPPORTED_WEBHOOK_PROVIDER'
          )
        );
        return;
      }

      // Fail-closed: webhook secret MUST be configured; never skip HMAC verification (G-02)
      if (!env.RAZORPAY_WEBHOOK_SECRET) {
        logger.error({ provider, ip: req.ip }, 'Rejected Razorpay webhook because RAZORPAY_WEBHOOK_SECRET is not configured');
        res.status(503).json(
          createErrorResponse(
            'Webhook signature verification is not configured',
            [{ code: 'WEBHOOK_SECRET_NOT_CONFIGURED', message: 'RAZORPAY_WEBHOOK_SECRET is required' }],
            req.traceId,
            'WEBHOOK_SECRET_NOT_CONFIGURED'
          )
        );
        return;
      }

      const signatureHeader = String(req.headers['x-razorpay-signature'] || '').trim();
      const rawBody = (req as Request & { rawBody?: Buffer }).rawBody || JSON.stringify(req.body || {});
      if (!signatureHeader || !verifyRazorpayWebhookSignature(rawBody, signatureHeader)) {
        logger.warn({ provider, ip: req.ip }, 'Rejected Razorpay webhook due to missing or invalid HMAC signature');
        res.status(401).json(
          createErrorResponse(
            'Invalid webhook signature',
            [{ code: 'INVALID_WEBHOOK_SIGNATURE', message: 'Razorpay webhook signature missing or invalid' }],
            req.traceId,
            'INVALID_WEBHOOK_SIGNATURE'
          )
        );
        return;
      }

      const eventId =
        req.headers['x-razorpay-event-id'] ||
        req.body?.event_id ||
        `wh_${provider}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      const eventType = req.body?.event || 'payment.captured';

      logger.info({ provider, eventId, eventType }, 'Incoming payment gateway webhook');

      // Check webhook idempotency
      const existing = await prisma.payment_webhook_events.findUnique({
        where: { event_id: String(eventId) }
      });

      if (existing) {
        res.status(200).json(
          createSuccessResponse({ received: true, status: 'ALREADY_PROCESSED' }, 'Webhook already processed', req.traceId)
        );
        return;
      }

      // Record webhook event
      await prisma.payment_webhook_events.create({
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
        const gatewayRefundId =
          refundEntity?.id || refundEntity?.refund_id || req.body?.paymentGatewayRefundId;
        const amountPaise = refundEntity?.amount || 0;
        const amountRupees =
          amountPaise > 0
            ? amountPaise / 100
            : req.body?.amountRupees
              ? Number(req.body.amountRupees)
              : undefined;
        const failureReason = refundEntity?.error_description || req.body?.failureReason;

        if (gatewayRefundId) {
          const refundHookResult = await refundService.handleGatewayRefundWebhook({
            gatewayRefundId: String(gatewayRefundId),
            eventType: String(eventType),
            amountRupees,
            failureReason
          });

          res.status(200).json(
            createSuccessResponse(
              { received: true, status: 'PROCESSED', refundWebhook: refundHookResult },
              'Refund webhook processed successfully',
              req.traceId
            )
          );
          return;
        }
      }

      // Extract payment details for capture / order.paid / failure events
      const normalizedEvent = String(eventType).toLowerCase();
      const payloadData =
        req.body?.payload?.payment?.entity ||
        req.body?.payload?.order?.entity ||
        req.body?.data ||
        req.body;
      const orderId =
        payloadData?.order_id ||
        payloadData?.gateway_order_id ||
        (normalizedEvent === 'order.paid' ? payloadData?.id : undefined) ||
        payloadData?.notes?.orderId ||
        req.body?.order_id ||
        req.body?.orderId;
      const paymentId =
        req.body?.payload?.payment?.entity?.id ||
        payloadData?.payment_id ||
        payloadData?.gateway_payment_id ||
        (normalizedEvent !== 'order.paid' ? payloadData?.id : undefined) ||
        req.body?.payment_id ||
        req.body?.paymentId;
      const amountPaise = payloadData?.amount || 0;
      const amountRupees = amountPaise > 0 ? amountPaise / 100 : Number(req.body?.amount || 0);

      if (normalizedEvent === 'payment.failed' && orderId) {
        const order = await prisma.payment_orders.findFirst({
          where: {
            OR: [{ order_id: String(orderId) }, { gateway_order_id: String(orderId) }]
          }
        });

        if (order && order.status === 'PENDING') {
          const existingNotes =
            order.notes && typeof order.notes === 'object' && !Array.isArray(order.notes)
              ? (order.notes as Record<string, unknown>)
              : {};
          await prisma.payment_orders.update({
            where: { order_id: order.order_id },
            data: {
              status: 'FAILED',
              notes: {
                ...existingNotes,
                failedPaymentId: paymentId ? String(paymentId) : undefined,
                failureReason:
                  payloadData?.error_description ||
                  payloadData?.error_reason ||
                  'Payment failed at gateway'
              }
            }
          });
        }
      } else if (
        (normalizedEvent === 'payment.captured' || normalizedEvent === 'order.paid') &&
        orderId &&
        paymentId
      ) {
        const order = await prisma.payment_orders.findFirst({
          where: {
            OR: [{ order_id: String(orderId) }, { gateway_order_id: String(orderId) }]
          }
        });

        if (order && order.status !== 'SUCCESS') {
          await walletService.verifyTopupPayment(
            order.user_id,
            {
              orderId: order.order_id,
              paymentId: String(paymentId),
              amount: amountRupees > 0 ? amountRupees : undefined,
              idempotencyKey: `wh:${eventId}`
            },
            { trustedServerVerification: true }
          );
        }
      }

      res.status(200).json(
        createSuccessResponse({ received: true, status: 'PROCESSED' }, 'Webhook processed successfully', req.traceId)
      );
    } catch (error) {
      logger.error({ error }, 'Webhook processing failed');
      // Always acknowledge webhook with 200 or pass error
      res.status(200).json(
        createSuccessResponse({ received: true, status: 'ACKNOWLEDGED' }, 'Webhook acknowledged', req.traceId)
      );
    }
  }
}

export const paymentController = new PaymentController();
