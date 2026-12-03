import { Request, Response, NextFunction } from 'express';
import { PricingApprovalStatus } from '@prisma/client';
import { createSuccessResponse } from '../../../common/types/api-response';
import { astrologerPricingService } from '../services/pricing.service';

export class AstrologerPricingController {
  /**
   * API 1: GET /api/v1/astrologer/pricing
   */
  async getCurrentPricing(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await astrologerPricingService.getAstrologerCurrentPricing(req.user!.userId);
      res.status(200).json(
        createSuccessResponse(result, 'Astrologer service pricing retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * API 2: POST /api/v1/astrologer/pricing/submit
   */
  async submitOfferPrice(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await astrologerPricingService.submitOfferPrice(req.user!.userId, req.body, {
        supersedeExisting: true
      });
      res.status(201).json(
        createSuccessResponse(
          result,
          'Pricing request submitted successfully for admin approval',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * API 3: PUT /api/v1/astrologer/pricing/:serviceType
   */
  async updateOfferPrice(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const serviceType = String(req.params.serviceType || '');
      const result = await astrologerPricingService.submitOfferPrice(
        req.user!.userId,
        {
          serviceType,
          proposedOfferPrice: req.body.proposedOfferPrice,
          reason: req.body.reason,
          effectiveFrom: req.body.effectiveFrom,
          effectiveUntil: req.body.effectiveUntil
        },
        { supersedeExisting: true }
      );
      res.status(200).json(
        createSuccessResponse(
          result,
          'Updated pricing proposal submitted successfully for admin approval',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * API 4: GET /api/v1/astrologer/pricing/requests
   */
  async getMyRequests(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const q = req.query as any;
      const result = await astrologerPricingService.getMyPricingRequests(req.user!.userId, {
        status: q.status as PricingApprovalStatus | undefined,
        serviceType: q.serviceType,
        page: q.page ? Number(q.page) : 1,
        limit: q.limit ? Number(q.limit) : 20
      });
      res.status(200).json(
        createSuccessResponse(result, 'Astrologer pricing requests retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * API 5: GET /api/v1/astrologer/pricing/requests/:requestId
   */
  async getMyRequestDetails(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const requestId = String(req.params.requestId || '');
      const result = await astrologerPricingService.getMyPricingRequestDetails(
        req.user!.userId,
        requestId
      );
      res.status(200).json(
        createSuccessResponse(result, 'Pricing request details retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  /**
   * API 6: POST /api/v1/astrologer/pricing/requests/:requestId/cancel
   */
  async cancelRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const requestId = String(req.params.requestId || '');
      const result = await astrologerPricingService.cancelPendingRequest(
        req.user!.userId,
        requestId,
        req.body?.reason
      );
      res.status(200).json(
        createSuccessResponse(result, 'Pending pricing request cancelled successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }
}

export const astrologerPricingController = new AstrologerPricingController();
