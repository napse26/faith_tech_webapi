import { Request, Response, NextFunction } from 'express';
import { createSuccessResponse } from '../../../common/types/api-response';
import { BadRequestError } from '../../../common/errors/app-error';
import { astrologerPricingService } from '../services/pricing.service';

export class CustomerPricingController {
  /**
   * GET /api/v1/astrologers/:id/services
   */
  async getAstrologerServices(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const rawId = String(req.params.id || '').trim();
      if (!/^\d+$/.test(rawId)) {
        throw new BadRequestError('Invalid astrologer ID', 'INVALID_ASTROLOGER_ID');
      }

      const services = await astrologerPricingService.getPublicAstrologerServices(BigInt(rawId));
      res.status(200).json(
        createSuccessResponse(
          {
            astrologerId: Number(rawId),
            services
          },
          'Astrologer services and approved pricing retrieved successfully',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
}

export const customerPricingController = new CustomerPricingController();
