import { Request, Response, NextFunction } from 'express';
import { PricingApprovalStatus } from '@prisma/client';
import { createSuccessResponse } from '../../../common/types/api-response';
import { astrologerPricingService } from '../services/pricing.service';

export class AdminPricingController {
  /**
   * Admin API 1: GET /api/v1/admin/pricing/requests
   */
  async getRequests(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const q = req.query as any;
      const result = await astrologerPricingService.getAdminPricingRequests({
        status: q.status as PricingApprovalStatus | undefined,
        astrologerId: q.astrologerId ? Number(q.astrologerId) : undefined,
        serviceType: q.serviceType,
        from: q.from,
        to: q.to,
        page: q.page ? Number(q.page) : 1,
        limit: q.limit ? Number(q.limit) : 20,
        sortBy: q.sortBy
      });
      res.status(200).json(
        createSuccessResponse(result, 'Pricing requests retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * Admin API 2: GET /api/v1/admin/pricing/requests/:requestId
   */
  async getRequestDetails(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const requestId = String(req.params.requestId || '');
      const result = await astrologerPricingService.getAdminPricingRequestDetails(requestId);
      res.status(200).json(
        createSuccessResponse(result, 'Pricing request details retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * Admin API 3: POST /api/v1/admin/pricing/requests/:requestId/approve
   */
  async approveRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const requestId = String(req.params.requestId || '');
      const result = await astrologerPricingService.approvePricingRequest(
        req.user!.userId,
        requestId,
        req.body
      );
      res.status(200).json(
        createSuccessResponse(result, 'Pricing request approved and activated successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * Admin API 4: POST /api/v1/admin/pricing/requests/:requestId/reject
   */
  async rejectRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const requestId = String(req.params.requestId || '');
      const result = await astrologerPricingService.rejectPricingRequest(
        req.user!.userId,
        requestId,
        req.body
      );
      res.status(200).json(
        createSuccessResponse(result, 'Pricing request rejected successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * Admin API 5: GET /api/v1/admin/pricing/history
   */
  async getHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const q = req.query as any;
      const result = await astrologerPricingService.getAdminPricingHistory({
        astrologerId: q.astrologerId ? Number(q.astrologerId) : undefined,
        serviceType: q.serviceType,
        adminId: q.adminId ? Number(q.adminId) : undefined,
        status: q.status,
        from: q.from,
        to: q.to,
        page: q.page ? Number(q.page) : 1,
        limit: q.limit ? Number(q.limit) : 20
      });
      res.status(200).json(
        createSuccessResponse(result, 'Pricing approval history retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * Admin API 6: GET /api/v1/admin/pricing/overview
   */
  async getOverview(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await astrologerPricingService.getAdminPricingOverview();
      res.status(200).json(
        createSuccessResponse(result, 'Admin pricing overview retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }
}

export const adminPricingController = new AdminPricingController();
