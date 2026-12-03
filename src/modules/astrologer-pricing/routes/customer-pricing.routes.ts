import { Router } from 'express';
import { customerPricingController } from '../controllers/customer-pricing.controller';

const router = Router();

// Public approved customer-facing service pricing endpoint
router.get('/:id(\\d+)/services', customerPricingController.getAstrologerServices);

export const customerPricingRoutes = router;
