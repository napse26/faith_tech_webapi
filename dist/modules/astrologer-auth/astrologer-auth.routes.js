"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.astrologerAuthRoutes = void 0;
const express_1 = require("express");
const validate_1 = require("../../common/middleware/validate");
const rate_limiter_1 = require("../../common/middleware/rate-limiter");
const astrologer_auth_controller_1 = require("./astrologer-auth.controller");
const astrologer_auth_middleware_1 = require("./astrologer-auth.middleware");
const astrologer_auth_schemas_1 = require("./astrologer-auth.schemas");
const router = (0, express_1.Router)();
const astrologerLoginLimiter = (0, rate_limiter_1.createRateLimiter)({
    windowMs: 10 * 60 * 1000, // 10 minutes
    maxRequests: 5,
    keyGenerator: (req) => {
        const ip = req.ip || req.socket.remoteAddress || 'unknown';
        const phone = `${req.body?.countryCode || ''}${req.body?.mobileNumber || ''}`;
        return `astro-auth-login:${ip}:${phone}`;
    },
    message: 'Too many astrologer login OTP requests. Please wait before trying again.',
});
const astrologerVerifyLimiter = (0, rate_limiter_1.createRateLimiter)({
    windowMs: 10 * 60 * 1000,
    maxRequests: 10,
    keyGenerator: (req) => {
        const ip = req.ip || req.socket.remoteAddress || 'unknown';
        const phone = `${req.body?.countryCode || ''}${req.body?.mobileNumber || ''}`;
        return `astro-auth-verify:${ip}:${phone}`;
    },
    message: 'Too many OTP verification attempts. Please wait before trying again.',
});
const astrologerRefreshLimiter = (0, rate_limiter_1.createRateLimiter)({
    windowMs: 5 * 60 * 1000,
    maxRequests: 30,
    keyGenerator: (req) => {
        const ip = req.ip || req.socket.remoteAddress || 'unknown';
        return `astro-auth-refresh:${ip}`;
    },
    message: 'Too many token refresh requests. Please slow down.',
});
// A0. Astrologer Registration (Creates common user + ASTROLOGER role + DRAFT profile + sends OTP)
router.post('/register', astrologerLoginLimiter, (0, validate_1.validate)({ body: astrologer_auth_schemas_1.astrologerRegisterSchema }), astrologer_auth_controller_1.astrologerAuthController.register);
// A. Astrologer Login (Initiate OTP for pending, draft, in-process, or approved astrologers)
router.post('/login', astrologerLoginLimiter, (0, validate_1.validate)({ body: astrologer_auth_schemas_1.astrologerLoginSchema }), astrologer_auth_controller_1.astrologerAuthController.login);
// B. Verify Login OTP
router.post('/verify-otp', astrologerVerifyLimiter, (0, validate_1.validate)({ body: astrologer_auth_schemas_1.astrologerVerifyOtpSchema }), astrologer_auth_controller_1.astrologerAuthController.verifyOtp);
// C. Resend OTP
router.post('/resend-otp', astrologerLoginLimiter, (0, validate_1.validate)({ body: astrologer_auth_schemas_1.astrologerResendOtpSchema }), astrologer_auth_controller_1.astrologerAuthController.resendOtp);
// D. Refresh Token
router.post('/refresh-token', astrologerRefreshLimiter, (0, validate_1.validate)({ body: astrologer_auth_schemas_1.astrologerRefreshTokenSchema }), astrologer_auth_controller_1.astrologerAuthController.refreshToken);
// E. Logout
router.post('/logout', astrologer_auth_middleware_1.authenticateAstrologer, (0, validate_1.validate)({ body: astrologer_auth_schemas_1.astrologerLogoutSchema }), astrologer_auth_controller_1.astrologerAuthController.logout);
// F. Get Logged-in Astrologer Profile
router.get('/me', astrologer_auth_middleware_1.authenticateAstrologer, astrologer_auth_controller_1.astrologerAuthController.getMe);
exports.astrologerAuthRoutes = router;
