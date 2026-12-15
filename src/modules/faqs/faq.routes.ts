import { Router } from 'express';
import { faqController } from './faq.controller';
import { validate } from '../../common/middleware/validate';
import { getPoojaFaqsQuerySchema, listPublicFaqsQuerySchema } from './faq.schemas';

const router = Router();

/**
 * Centralized FAQ Endpoints (Public)
 * - GET /api/v1/faqs?poojaId=<uuid-or-slug>&includeGlobal=true|false
 * - GET /api/v1/faqs/poojas/:poojaIdOrSlug?includeGlobal=true|false
 */
router.get('/', validate({ query: listPublicFaqsQuerySchema }), faqController.listPublicFaqs);
router.get(
  '/poojas/:poojaIdOrSlug',
  validate({ query: getPoojaFaqsQuerySchema }),
  faqController.getPoojaFaqs
);

export const faqRoutes = router;
