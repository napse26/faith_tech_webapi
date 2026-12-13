import { Router } from 'express';
import {
  authenticateAstrologer,
  requireSelectedAstrologer
} from '../../../common/middleware/auth.middleware';
import { validate } from '../../../common/middleware/validate';
import { requirePricingMaker } from '../middleware/maker-checker.middleware';
import { astrologerPricingController } from '../controllers/astrologer-pricing.controller';
import {
  submitOfferPriceSchema,
  updateOfferPriceSchema,
  cancelPricingRequestSchema,
  astrologerPricingRequestsQuerySchema
} from '../validators/pricing.validator';

const router = Router();

router.use(authenticateAstrologer, requireSelectedAstrologer, requirePricingMaker);

// 1. Get current approved service pricing
router.get('/', astrologerPricingController.getCurrentPricing);

// 2. Submit new offer price
router.post('/submit', validate({ body: submitOfferPriceSchema }), astrologerPricingController.submitOfferPrice);

// 4, 5, 6. Pricing request tracking & cancellation (MUST precede /:serviceType!)
router.get(
  '/requests',
  validate({ query: astrologerPricingRequestsQuerySchema }),
  astrologerPricingController.getMyRequests
);
router.get('/requests/:requestId', astrologerPricingController.getMyRequestDetails);
router.post(
  '/requests/:requestId/cancel',
  validate({ body: cancelPricingRequestSchema }),
  astrologerPricingController.cancelRequest
);

// 3. Update existing service offer price (Maker proposal)
router.put(
  '/:serviceType',
  validate({ body: updateOfferPriceSchema }),
  astrologerPricingController.updateOfferPrice
);

export const astrologerPricingRoutes = router;
