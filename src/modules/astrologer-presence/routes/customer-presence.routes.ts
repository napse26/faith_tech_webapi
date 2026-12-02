import { Router } from 'express';
import { validate } from '../../../common/middleware/validate';
import { customerPresenceController } from '../controllers/customer-presence.controller';
import {
  onlineAstrologersQuerySchema,
  bulkPresenceQuerySchema,
  bulkPresenceBodySchema
} from '../validators/presence.validator';

const router = Router();

// Public customer-facing presence endpoints (registered BEFORE /:astrologerId routes!)
router.get(
  '/online',
  validate({ query: onlineAstrologersQuerySchema }),
  customerPresenceController.getOnlineAstrologers
);

router.get(
  '/presence/bulk',
  validate({ query: bulkPresenceQuerySchema }),
  customerPresenceController.getBulkPresence
);

router.post(
  '/presence/bulk',
  validate({ body: bulkPresenceBodySchema }),
  customerPresenceController.getBulkPresence
);

router.get('/:id(\\d+)/presence', customerPresenceController.getSinglePresence);

export const customerPresenceRoutes = router;
