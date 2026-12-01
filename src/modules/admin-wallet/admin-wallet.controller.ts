import { Request, Response, NextFunction } from 'express';
import { walletService } from '../wallet/wallet.service';
import { createSuccessResponse } from '../../common/types/api-response';

export class AdminWalletController {
  /**
   * GET /api/v1/admin/wallets: Search wallets
   */
  async getWallets(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.adminGetWallets(req.query as any);
      res.status(200).json(
        createSuccessResponse(result, 'Customer wallets retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/admin/wallets/{userId}: Customer wallet details
   */
  async getWalletDetails(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const targetUserId = BigInt(req.params.userId as string);
      const result = await walletService.adminGetWalletDetails(targetUserId);
      res.status(200).json(
        createSuccessResponse(result, 'Customer wallet details retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/admin/wallets/{userId}/credit: Admin credit
   */
  async creditWallet(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const targetUserId = BigInt(req.params.userId as string);
      const result = await walletService.adminCredit(req.user!.userId, targetUserId, req.body);
      res.status(200).json(
        createSuccessResponse(result, 'Customer wallet credited successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/admin/wallets/{userId}/debit: Admin debit
   */
  async debitWallet(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const targetUserId = BigInt(req.params.userId as string);
      const result = await walletService.adminDebit(req.user!.userId, targetUserId, req.body);
      res.status(200).json(
        createSuccessResponse(result, 'Customer wallet debited successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/admin/wallets/{userId}/block: Block wallet
   */
  async blockWallet(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const targetUserId = BigInt(req.params.userId as string);
      const result = await walletService.adminSetWalletStatus(targetUserId, 'BLOCKED');
      res.status(200).json(
        createSuccessResponse(result, 'Wallet blocked successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/admin/wallets/{userId}/unblock: Unblock wallet
   */
  async unblockWallet(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const targetUserId = BigInt(req.params.userId as string);
      const result = await walletService.adminSetWalletStatus(targetUserId, 'ACTIVE');
      res.status(200).json(
        createSuccessResponse(result, 'Wallet unblocked successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/admin/wallet/transactions: Search all transactions
   */
  async getAllTransactions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.adminGetTransactions(req.query as any);
      res.status(200).json(
        createSuccessResponse(result, 'All wallet transactions retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/admin/wallet/refunds: Refund management
   */
  async getRefunds(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.adminGetRefundRequests(req.query as any);
      res.status(200).json(
        createSuccessResponse(result, 'Refund requests retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/admin/wallet/refunds/{id}/approve: Approve refund
   */
  async approveRefund(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const refundId = req.params.id as string;
      const result = await walletService.adminReviewRefund(req.user!.userId, refundId, 'APPROVED', req.body?.adminRemarks);
      res.status(200).json(
        createSuccessResponse(result, 'Refund request approved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/admin/wallet/refunds/{id}/reject: Reject refund
   */
  async rejectRefund(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const refundId = req.params.id as string;
      const result = await walletService.adminReviewRefund(req.user!.userId, refundId, 'REJECTED', req.body?.adminRemarks);
      res.status(200).json(
        createSuccessResponse(result, 'Refund request rejected', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/admin/wallet/reconciliation: Reconciliation
   */
  async getReconciliation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.adminGetReconciliationReport();
      res.status(200).json(
        createSuccessResponse(result, 'Wallet reconciliation report generated successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/admin/wallet/reports: Financial reports
   */
  async getFinancialReports(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await walletService.adminGetFinancialReports();
      res.status(200).json(
        createSuccessResponse(result, 'Financial reports retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }
}

export const adminWalletController = new AdminWalletController();
