import { Request, Response, NextFunction } from 'express';
import { prisma } from '../../config/database';
import { NotFoundError } from '../../common/errors/app-error';
import { walletService } from './wallet.service';
import { createSuccessResponse } from '../../common/types/api-response';

export class WalletController {
  /**
   * 1. GET /api/v1/wallet: Wallet Overview
   */
  async getOverview(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.getOverview(req.user!.userId);
      res.status(200).json(
        createSuccessResponse(result, 'Wallet overview retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 2. GET /api/v1/wallet/balance: Available & Held Balance
   */
  async getBalance(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.getBalance(req.user!.userId);
      res.status(200).json(
        createSuccessResponse(result, 'Wallet balance retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 3. GET /api/v1/wallet/accounts: Account-wise Balances
   */
  async getAccounts(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.getAccounts(req.user!.userId);
      res.status(200).json(
        createSuccessResponse(result, 'Account-wise balances retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 4. GET /api/v1/wallet/transactions: History
   */
  async getTransactions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.getTransactions(req.user!.userId, req.query as any);
      res.status(200).json(
        createSuccessResponse(result, 'Wallet transactions retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 5. GET /api/v1/wallet/transactions/:id: Transaction Details
   */
  async getTransactionDetails(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = BigInt(req.params.id as string);
      const result = await walletService.getTransactionById(req.user!.userId, id);
      res.status(200).json(
        createSuccessResponse(result, 'Transaction details retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 6. GET /api/v1/wallet/statement: Statement Summary
   */
  async getStatement(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.getStatement(req.user!.userId, req.query as any);
      res.status(200).json(
        createSuccessResponse(result, 'Wallet statement retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 7. GET /api/v1/wallet/holds: Reserved Funds List
   */
  async getHolds(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.getHolds(req.user!.userId);
      res.status(200).json(
        createSuccessResponse(result, 'Wallet holds retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 8. POST /api/v1/wallet/holds: Create Reserve Hold
   */
  async createHold(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.createHold(req.user!.userId, req.body);
      res.status(201).json(
        createSuccessResponse(result, 'Funds reserved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 9. POST /api/v1/wallet/holds/:ref/capture: Capture Hold
   */
  async captureHold(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const holdRef = req.params.ref as string;
      const result = await walletService.captureHold(req.user!.userId, holdRef, req.body);
      res.status(200).json(
        createSuccessResponse(result, 'Hold captured and charged successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 10. POST /api/v1/wallet/holds/:ref/release: Release Hold
   */
  async releaseHold(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const holdRef = req.params.ref as string;
      const result = await walletService.releaseHold(req.user!.userId, holdRef, req.body?.reason);
      res.status(200).json(
        createSuccessResponse(result, 'Hold released successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 11. GET /api/v1/wallet/limits: Limits
   */
  async getLimits(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.getLimits();
      res.status(200).json(
        createSuccessResponse(result, 'Wallet limits retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 12. GET /api/v1/wallet/credit-lots: Lots
   */
  async getCreditLots(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.getCreditLots(req.user!.userId);
      res.status(200).json(
        createSuccessResponse(result, 'Credit lots retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 13. GET /api/v1/wallet/recharge-plans: Plans
   */
  async getRechargePlans(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.getRechargePlans();
      res.status(200).json(
        createSuccessResponse(result, 'Recharge plans retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 14. POST /api/v1/wallet/refund-requests: Request Refund
   */
  async createRefundRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.createRefundRequest(req.user!.userId, req.body);
      res.status(201).json(
        createSuccessResponse(result, 'Refund request submitted successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 15. GET /api/v1/wallet/refund-requests: List
   */
  async getRefundRequests(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.getRefundRequests(req.user!.userId);
      res.status(200).json(
        createSuccessResponse(result, 'Refund requests retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 16. GET /api/v1/wallet/refund-requests/:id: Details
   */
  async getRefundRequestDetails(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = req.params.id as string;
      const result = await walletService.getRefundRequestById(req.user!.userId, id);
      res.status(200).json(
        createSuccessResponse(result, 'Refund request details retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 17. POST /api/v1/wallet/refund-requests/:id/cancel: Cancel
   */
  async cancelRefundRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = req.params.id as string;
      const result = await walletService.cancelRefundRequest(req.user!.userId, id);
      res.status(200).json(
        createSuccessResponse(result, 'Refund request cancelled successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 18. GET /api/v1/wallet/chat-transactions: User-wise Chat Consultation Transactions
   */
  async getChatTransactions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const page = req.query.page ? parseInt(req.query.page as string, 10) : 1;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 10;
      const result = await walletService.getChatTransactions(req.user!.userId, { page, limit });
      res.status(200).json(
        createSuccessResponse(result, 'User chat transaction history retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 19. GET /api/v1/wallet/receipts: Customer's payment receipts
   */
  async getReceipts(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = BigInt(req.user!.userId);
      const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
      const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit ?? '20'), 10) || 20));
      const [total, orders] = await Promise.all([
        prisma.payment_orders.count({ where: { user_id: userId } }),
        prisma.payment_orders.findMany({
          where: { user_id: userId },
          skip: (page - 1) * limit,
          take: limit,
          orderBy: { created_at: 'desc' },
        }),
      ]);

      const toInr = (v: unknown) => {
        const p = Math.round((Number(v ?? 0) || 0) * 100);
        return (p / 100).toFixed(2);
      };

      const items = orders.map((o) => ({
        receiptNumber: `RCP-${o.order_id}`,
        orderId: o.order_id,
        gatewayOrderId: o.gateway_order_id ?? null,
        baseAmountInr: toInr(o.base_amount ?? o.amount),
        gstPercentage: Number(o.gst_percentage ?? 18),
        gstAmountInr: toInr(o.gst_amount),
        bonusAmountInr: toInr(o.bonus_amount ?? 0),
        totalPaidInr: toInr(o.total_payable ?? o.amount),
        currency: o.currency ?? 'INR',
        paymentGateway: o.payment_gateway ?? 'RAZORPAY',
        status: o.status ?? 'CREATED',
        createdAt: o.created_at ? o.created_at.toISOString() : null,
      }));

      res.status(200).json(
        createSuccessResponse(
          { items, total, page, totalPages: Math.max(1, Math.ceil(total / limit)) },
          'Payment receipts retrieved successfully',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * 20. GET /api/v1/wallet/receipts/:orderId: Single customer payment receipt
   */
  async getReceiptByOrderId(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = BigInt(req.user!.userId);
      const orderId = String(req.params.orderId);
      const order = await prisma.payment_orders.findFirst({
        where: { order_id: orderId, user_id: userId },
        include: {
          users: { select: { user_id: true, full_name: true, mobile_no: true, email: true } },
        },
      });
      if (!order) {
        throw new NotFoundError('Payment receipt not found', 'RECEIPT_NOT_FOUND');
      }

      const toInr = (v: unknown) => {
        const p = Math.round((Number(v ?? 0) || 0) * 100);
        return (p / 100).toFixed(2);
      };

      res.status(200).json(
        createSuccessResponse(
          {
            receiptNumber: `RCP-${order.order_id}`,
            orderId: order.order_id,
            gatewayOrderId: order.gateway_order_id ?? null,
            customer: {
              userId: String(order.user_id),
              fullName: order.users?.full_name ?? null,
              mobileNo: order.users?.mobile_no ?? '',
              email: order.users?.email ?? null,
            },
            baseAmountInr: toInr(order.base_amount ?? order.amount),
            gstPercentage: Number(order.gst_percentage ?? 18),
            gstAmountInr: toInr(order.gst_amount),
            bonusAmountInr: toInr(order.bonus_amount ?? 0),
            totalPaidInr: toInr(order.total_payable ?? order.amount),
            currency: order.currency ?? 'INR',
            paymentGateway: order.payment_gateway ?? 'RAZORPAY',
            status: order.status ?? 'CREATED',
            createdAt: order.created_at ? order.created_at.toISOString() : null,
          },
          'Payment receipt retrieved successfully',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
}

export const walletController = new WalletController();
