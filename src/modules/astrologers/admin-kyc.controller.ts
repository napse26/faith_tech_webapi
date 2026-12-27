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

  async verifyDocument(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminKycService.verifyDocument(
        req,
        BigInt(String(req.params.astrologerId)),
        String(req.params.docId),
        req.body
      );
      req.adminAuditRecorded = true;
      res.json(createSuccessResponse(data, 'Document verification updated', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async verifyKycRecord(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminKycService.verifyKycRecord(
        req,
        BigInt(String(req.params.astrologerId)),
        req.body
      );
      req.adminAuditRecorded = true;
      res.json(createSuccessResponse(data, 'KYC verification updated', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async verifyQualification(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminKycService.verifyQualification(
        req,
        BigInt(String(req.params.astrologerId)),
        String(req.params.qualId),
        req.body
      );
      req.adminAuditRecorded = true;
      res.json(createSuccessResponse(data, 'Qualification verification updated', req.traceId));
    } catch (err) {
      next(err);
    }
  },

  async approveGoLive(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await adminKycService.approveGoLive(
        req,
        BigInt(String(req.params.astrologerId))
      );
      req.adminAuditRecorded = true;
      res.json(createSuccessResponse(data, 'Astrologer approved for Go-Live', req.traceId));
    } catch (err) {
      next(err);
    }
  },
};
