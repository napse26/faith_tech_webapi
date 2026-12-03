import { Request, Response, NextFunction } from 'express';
import { walletService } from '../wallet/wallet.service';
import { prisma } from '../../config/database';
import { createSuccessResponse } from '../../common/types/api-response';
import { NotFoundError } from '../../common/errors/app-error';
import { logger } from '../../common/utils/logger';
import { refundService } from '../refunds/services/refund.service';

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
      const orderId = req.params.id as string;
      const order = await prisma.payment_orders.findUnique({
        where: { order_id: orderId }
      });

      if (!order) {
        throw new NotFoundError('Payment order not found', 'ORDER_NOT_FOUND');
      }

      res.status(200).json(
        createSuccessResponse(
          {
            order_id: order.order_id,
            user_id: Number(order.user_id),
            amount: Number(order.amount),
            currency: order.currency,
            bonus_amount: Number(order.bonus_amount),
            payment_gateway: order.payment_gateway,
            gateway_order_id: order.gateway_order_id,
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
      res.status(200).json(
        createSuccessResponse(result, 'Payment verified and credited to wallet', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/payments/transactions/:id: Payment transaction details
   */
  async getPaymentTransaction(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = BigInt(req.params.id as string);
      const txn = await prisma.payment_transactions.findUnique({
        where: { payment_transaction_id: id }
      });

      if (txn) {
        res.status(200).json(
          createSuccessResponse(
            {
              payment_transaction_id: Number(txn.payment_transaction_id),
              transaction_id: Number(txn.payment_transaction_id),
              user_id: Number(txn.user_id),
              gateway_order_id: txn.gateway_order_id,
              gateway_payment_id: txn.gateway_payment_id,
              amount: Number(txn.amount),
              payment_status: txn.payment_status,
              status: txn.payment_status,
              payment_method: txn.payment_method,
              created_at: txn.created_on
            },
            'Payment transaction details retrieved',
            req.traceId
          )
        );
        return;
      }

      // Fallback: check wallet_transactions
      const walletTxn = await prisma.wallet_transactions.findUnique({
        where: { wallet_transaction_id: id },
        include: { wallets: true }
      });

      if (walletTxn) {
        res.status(200).json(
          createSuccessResponse(
            {
              payment_transaction_id: Number(walletTxn.wallet_transaction_id),
              transaction_id: Number(walletTxn.wallet_transaction_id),
              user_id: Number(walletTxn.wallets?.user_id ?? 0),
              gateway_order_id: walletTxn.reference_id,
              gateway_payment_id: walletTxn.reference_no,
              amount: Number(walletTxn.amount),
              payment_status: walletTxn.status || 'SUCCESS',
              status: walletTxn.status || 'SUCCESS',
              payment_method: 'ONLINE',
              created_at: walletTxn.created_on
            },
            'Payment transaction details retrieved',
            req.traceId
          )
        );
        return;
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
      const provider = req.params.provider as string;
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

      // Extract payment details if capture event
      const payloadData = req.body?.payload?.payment?.entity || req.body?.data || req.body;
      const orderId = payloadData?.order_id || payloadData?.notes?.orderId || req.body?.order_id;
      const paymentId = payloadData?.id || payloadData?.payment_id || req.body?.payment_id;
      const amountPaise = payloadData?.amount || 0;
      const amountRupees = amountPaise > 0 ? amountPaise / 100 : Number(req.body?.amount || 0);

      if (orderId && paymentId && amountRupees > 0) {
        const order = await prisma.payment_orders.findUnique({
          where: { order_id: orderId }
        });

        if (order && order.status !== 'SUCCESS') {
          await walletService.verifyTopupPayment(order.user_id, {
            orderId,
            paymentId,
            amount: amountRupees,
            idempotencyKey: `wh:${eventId}`
          });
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
