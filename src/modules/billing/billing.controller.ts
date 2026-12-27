import { Request, Response, NextFunction } from 'express';
import { consultationBillingService } from './billing.service';
import { createSuccessResponse } from '../../common/types/api-response';
import { BadRequestError } from '../../common/errors/app-error';

export class BillingController {
  async startBilling(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const sessionId = req.params.id as string;
      const astroId = req.body?.astrologerId || req.body?.astrologer_id;
      if (!astroId) {
        throw new BadRequestError('astrologerId is required to start billing', 'MISSING_ASTROLOGER_ID');
      }

      const result = await consultationBillingService.startBilling(sessionId, {
        consultationType: req.body?.consultationType || req.body?.consultation_type,
        customerUserId: req.user!.userId,
        astrologerId: BigInt(astroId),
        ratePerMinute: req.body.ratePerMinute ? Number(req.body.ratePerMinute) : (req.body.rate_per_minute ? Number(req.body.rate_per_minute) : undefined),
        reserveMinutes: req.body.reserveMinutes ? Number(req.body.reserveMinutes) : (req.body.max_duration_minutes ? Number(req.body.max_duration_minutes) : undefined)
      });
      res.status(200).json(
        createSuccessResponse(result, 'Consultation billing started successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  private getActor(req: Request) {
    return {
      userId: req.user!.userId,
      tokenType: req.user!.tokenType
    };
  }

  async pauseBilling(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const sessionId = req.params.id as string;
      const result = await consultationBillingService.pauseBilling(sessionId, this.getActor(req));
      res.status(200).json(
        createSuccessResponse(result, 'Consultation billing paused', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  async resumeBilling(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const sessionId = req.params.id as string;
      const result = await consultationBillingService.resumeBilling(sessionId, this.getActor(req));
      res.status(200).json(
        createSuccessResponse(result, 'Consultation billing resumed', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  async stopBilling(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const sessionId = req.params.id as string;
      const result = await consultationBillingService.stopBilling(sessionId, this.getActor(req), req.body);
      res.status(200).json(
        createSuccessResponse(result, 'Consultation billing stopped and settled', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  async getBillingSummary(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const sessionId = req.params.id as string;
      const result = await consultationBillingService.getBillingSummary(sessionId, this.getActor(req));
      res.status(200).json(
        createSuccessResponse(result, 'Consultation billing summary retrieved', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  async getBillingEntries(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const sessionId = req.params.id as string;
      const result = await consultationBillingService.getBillingEntries(sessionId, this.getActor(req));
      res.status(200).json(
        createSuccessResponse(result, 'Consultation billing entries retrieved', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }
}

export const billingController = new BillingController();
