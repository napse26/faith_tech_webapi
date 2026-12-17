"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.astrologerPresenceRoutes = void 0;
const express_1 = require("express");
const auth_middleware_1 = require("../../../common/middleware/auth.middleware");
const validate_1 = require("../../../common/middleware/validate");
const rate_limiter_1 = require("../../../common/middleware/rate-limiter");
const astrologer_presence_controller_1 = require("../controllers/astrologer-presence.controller");
const presence_validator_1 = require("../validators/presence.validator");
const router = (0, express_1.Router)();
// Dedicated heartbeat limiter (allows multi-device 15s heartbeats generously without blocking)
const heartbeatLimiter = (0, rate_limiter_1.createRateLimiter)({
    windowMs: 60 * 1000,
    maxRequests: 120,
    keyGenerator: (req) => `presence-hb:${req.user?.id || req.ip}`
});
router.use(auth_middleware_1.authenticateAstrologer, auth_middleware_1.requireSelectedAstrologer);
router.post('/online', (0, validate_1.validate)({ body: presence_validator_1.goOnlineSchema }), astrologer_presence_controller_1.astrologerPresenceController.goOnline);
router.post('/offline', (0, validate_1.validate)({ body: presence_validator_1.goOfflineSchema }), astrologer_presence_controller_1.astrologerPresenceController.goOffline);
router.post('/heartbeat', heartbeatLimiter, (0, validate_1.validate)({ body: presence_validator_1.heartbeatSchema }), astrologer_presence_controller_1.astrologerPresenceController.heartbeat);
router.put('/availability', (0, validate_1.validate)({ body: presence_validator_1.updateAvailabilitySchema }), astrologer_presence_controller_1.astrologerPresenceController.updateAvailability);
router.put('/break', (0, validate_1.validate)({ body: presence_validator_1.startBreakSchema }), astrologer_presence_controller_1.astrologerPresenceController.startBreak);
router.put('/resume', (0, validate_1.validate)({ body: presence_validator_1.resumeBreakSchema }), astrologer_presence_controller_1.astrologerPresenceController.resumeAfterBreak);
router.get('/me', astrologer_presence_controller_1.astrologerPresenceController.getOwnPresence);
exports.astrologerPresenceRoutes = router;
