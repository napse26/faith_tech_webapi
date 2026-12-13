import { Router } from 'express';
import {
  authenticateAstrologer,
  requireSelectedAstrologer
} from '../../../common/middleware/auth.middleware';
import { validate } from '../../../common/middleware/validate';
import { createRateLimiter } from '../../../common/middleware/rate-limiter';
import { astrologerPresenceController } from '../controllers/astrologer-presence.controller';
import {
  goOnlineSchema,
  goOfflineSchema,
  heartbeatSchema,
  updateAvailabilitySchema,
  startBreakSchema,
  resumeBreakSchema
} from '../validators/presence.validator';

const router = Router();

// Dedicated heartbeat limiter (allows multi-device 15s heartbeats generously without blocking)
const heartbeatLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 120,
  keyGenerator: (req) => `presence-hb:${req.user?.id || req.ip}`
});

router.use(authenticateAstrologer, requireSelectedAstrologer);

router.post('/online', validate({ body: goOnlineSchema }), astrologerPresenceController.goOnline);
router.post('/offline', validate({ body: goOfflineSchema }), astrologerPresenceController.goOffline);
router.post(
  '/heartbeat',
  heartbeatLimiter,
  validate({ body: heartbeatSchema }),
  astrologerPresenceController.heartbeat
);
router.put(
  '/availability',
  validate({ body: updateAvailabilitySchema }),
  astrologerPresenceController.updateAvailability
);
router.put('/break', validate({ body: startBreakSchema }), astrologerPresenceController.startBreak);
router.put('/resume', validate({ body: resumeBreakSchema }), astrologerPresenceController.resumeAfterBreak);
router.get('/me', astrologerPresenceController.getOwnPresence);

export const astrologerPresenceRoutes = router;
