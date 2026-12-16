import { Request, Response, NextFunction } from 'express';
import { createSuccessResponse } from '../../common/types/api-response';
import { adminKycService } from './admin-kyc.service';

export const adminKycController = {
  async listKycQueue(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminKycService.listKycQueue(req.query as any);
      res.json(createSuccessResponse(data, 'KYC review queue retrieved', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async getMaskedKycDetail(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminKycService.getMaskedKycDetail(
        BigInt(String(req.params.astrologerId))
      );
      res.json(createSuccessResponse(data, 'Masked KYC details retrieved', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async getSignedDocumentUrl(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminKycService.getSignedDocumentUrl(
        req,
        BigInt(String(req.params.astrologerId)),
        String(req.params.docId)
      );
      res.json(createSuccessResponse(data, 'Signed document URL generated', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async getUnmaskedKyc(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminKycService.getUnmaskedKyc(
        req,
        BigInt(String(req.params.astrologerId))
      );
      res.json(createSuccessResponse(data, 'Unmasked KYC retrieved', req.traceId));
    } catch (err) {
      next(err);
    }
  },
};
