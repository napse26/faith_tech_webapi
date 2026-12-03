import { Request, Response, NextFunction } from 'express';
import { RefundMethod, RefundStatus } from '@prisma/client';
import { createSuccessResponse } from '../../../common/types/api-response';
import { refundConfigService } from '../services/refund-config.service';
import { refundService } from '../services/refund.service';

export class RefundController {
  // =========================================================================
  // ADMIN REFUND CONFIGURATION APIs
  // =========================================================================

  /**
   * GET /api/v1/admin/refunds/configuration
   */
  async getConfiguration(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await refundConfigService.getActiveConfiguration();
      res.status(200).json(
        createSuccessResponse(result, 'Refund configuration retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * PUT /api/v1/admin/refunds/configuration
   */
  async updateConfiguration(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await refundConfigService.updateConfiguration(req.user!.userId, req.body);
      res.status(200).json(
        createSuccessResponse(result, 'Refund configuration updated successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/admin/refunds/configuration/history
   */
  async getConfigurationHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const q = req.query as any;
      const result = await refundConfigService.getConfigurationHistory({
        page: q.page ? Number(q.page) : 1,
        limit: q.limit ? Number(q.limit) : 20
      });
      res.status(200).json(
        createSuccessResponse(result, 'Refund configuration history retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  // =========================================================================
  // CUSTOMER ELIGIBILITY & CANCELLATION APIs
  // =========================================================================

  /**
   * GET /api/v1/refunds/eligibility/:bookingId
   */
  async getEligibility(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const bookingId = String(req.params.bookingId || '');
      const result = await refundService.getRefundEligibility(req.user!.userId, bookingId);
      res.status(200).json(
        createSuccessResponse(result, 'Refund eligibility calculated successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/bookings/:bookingId/cancel
   */
  async cancelBooking(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const bookingId = String(req.params.bookingId || '');
      const result = await refundService.cancelBookingWithRefund(
        req.user!.userId,
        bookingId,
        req.body
      );
      res.status(200).json(createSuccessResponse(result, result.message, req.traceId));
    } catch (error) {
      next(error);
    }
  }

  // =========================================================================
  // ADMIN REFUND MANAGEMENT APIs
  // =========================================================================

  /**
   * GET /api/v1/admin/refunds
   */
  async listAdminRefunds(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const q = req.query as any;
      const result = await refundService.listAdminRefunds({
        method: q.method as RefundMethod | undefined,
        status: q.status as RefundStatus | undefined,
        customerId: q.customerId ? Number(q.customerId) : undefined,
        bookingId: q.bookingId,
        from: q.from,
        to: q.to,
        page: q.page ? Number(q.page) : 1,
        limit: q.limit ? Number(q.limit) : 20
      });
      res.status(200).json(
        createSuccessResponse(result, 'Refunds retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/admin/refunds/summary
   */
  async getAdminSummary(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await refundService.getAdminRefundSummary();
      res.status(200).json(
        createSuccessResponse(result, 'Refund summary retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/admin/refunds/:refundId
   */
  async getAdminRefundDetails(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const refundId = String(req.params.refundId || '');
      const result = await refundService.getAdminRefundDetails(refundId);
      res.status(200).json(
        createSuccessResponse(result, 'Refund details retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/admin/refunds/:refundId/approve
   */
  async approveRefund(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const refundId = String(req.params.refundId || '');
      const result = await refundService.adminApproveRefund(
        req.user!.userId,
        refundId,
        req.body?.remarks
      );
      res.status(200).json(
        createSuccessResponse(result, 'Refund approved and processed successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/admin/refunds/:refundId/reject
   */
  async rejectRefund(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const refundId = String(req.params.refundId || '');
      const result = await refundService.adminRejectRefund(
        req.user!.userId,
        refundId,
        req.body.rejectionReason
      );
      res.status(200).json(
        createSuccessResponse(result, 'Refund request rejected successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/admin/refunds/:refundId/retry
   */
  async retryRefund(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const refundId = String(req.params.refundId || '');
      const result = await refundService.adminRetryRefund(req.user!.userId, refundId, req.body);
      res.status(200).json(
        createSuccessResponse(result, 'Refund retry executed successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/v1/admin/refunds/:refundId/settle
   */
  async settleRefund(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const refundId = String(req.params.refundId || '');
      const result = await refundService.adminSettleRefund(req.user!.userId, refundId, req.body);
      res.status(200).json(
        createSuccessResponse(result, 'Refund settlement recorded successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }
}

export const refundController = new RefundController();
