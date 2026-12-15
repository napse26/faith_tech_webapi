import { Router } from 'express';
import { faqController } from './faq.controller';
import { authenticateAdmin, requireRole } from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate';
import { createFaqSchema, listAdminFaqsQuerySchema, updateFaqSchema } from './faq.schemas';

const router = Router();

router.use(authenticateAdmin, requireRole('ADMIN', 'SUPER_ADMIN'));

router.get('/', validate({ query: listAdminFaqsQuerySchema }), faqController.listAdminFaqs);
router.post('/', validate({ body: createFaqSchema }), faqController.createFaq);
router.put('/:faqId', validate({ body: updateFaqSchema }), faqController.updateFaq);
router.delete('/:faqId', faqController.deleteFaq);

export const adminFaqRoutes = router;
