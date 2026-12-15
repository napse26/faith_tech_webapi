import { Request, Response, NextFunction } from 'express';
import { faqService } from './faq.service';
import { createSuccessResponse } from '../../common/types/api-response';

export class FaqController {
  async listPublicFaqs(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const poojaId = req.query.poojaId as string | undefined;
      const poojaSlug = req.query.poojaSlug as string | undefined;
      const includeGlobal =
        req.query.includeGlobal === 'true' ||
        req.query.includeGlobal === '1' ||
        (req.query.includeGlobal as unknown) === true;

      const result = await faqService.listPublicFaqs({
        poojaId,
        poojaSlug,
        includeGlobal
      });

      res.status(200).json(
        createSuccessResponse(result, 'FAQs retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  async getPoojaFaqs(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const poojaIdOrSlug = (req.params.poojaIdOrSlug || req.params.poojaId) as string;
      const includeGlobal =
        req.query.includeGlobal === 'true' ||
        req.query.includeGlobal === '1' ||
        (req.query.includeGlobal as unknown) === true;

      const result = await faqService.getFaqsByPooja(poojaIdOrSlug, { includeGlobal });

      res.status(200).json(
        createSuccessResponse(result, 'Pooja FAQs retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  async listAdminFaqs(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const poojaId = req.query.poojaId as string | undefined;
      const globalOnly =
        req.query.globalOnly === 'true' ||
        req.query.globalOnly === '1' ||
        (req.query.globalOnly as unknown) === true;
      const includeInactive =
        req.query.includeInactive === 'true' ||
        req.query.includeInactive === '1' ||
        (req.query.includeInactive as unknown) === true;

      const result = await faqService.listAdminFaqs({
        poojaId,
        globalOnly,
        includeInactive
      });

      res.status(200).json(
        createSuccessResponse(result, 'Admin FAQs retrieved successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  async createFaq(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const faq = await faqService.createFaq(req.body);
      res.status(201).json(
        createSuccessResponse(faq, 'FAQ created successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  async updateFaq(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const faq = await faqService.updateFaq(req.params.faqId as string, req.body);
      res.status(200).json(
        createSuccessResponse(faq, 'FAQ updated successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }

  async deleteFaq(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await faqService.deleteFaq(req.params.faqId as string);
      res.status(200).json(
        createSuccessResponse(result, 'FAQ deleted successfully', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }
}

export const faqController = new FaqController();
