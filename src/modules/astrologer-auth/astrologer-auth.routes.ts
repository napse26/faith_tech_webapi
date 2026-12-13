import { Router } from 'express';
import { validate } from '../../common/middleware/validate';
import { createRateLimiter } from '../../common/middleware/rate-limiter';
import { astrologerAuthController } from './astrologer-auth.controller';
import { authenticateAstrologer } from './astrologer-auth.middleware';
import {
  astrologerLoginSchema,
  astrologerLogoutSchema,
  astrologerRefreshTokenSchema,
  astrologerRegisterSchema,
  astrologerResendOtpSchema,
  astrologerVerifyOtpSchema,
} from './astrologer-auth.schemas';

const router = Router();

const astrologerLoginLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000, // 10 minutes
  maxRequests: 5,
  keyGenerator: (req) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const phone = `${req.body?.countryCode || ''}${req.body?.mobileNumber || ''}`;
    return `astro-auth-login:${ip}:${phone}`;
  },
  message: 'Too many astrologer login OTP requests. Please wait before trying again.',
});

const astrologerVerifyLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 10,
  keyGenerator: (req) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const phone = `${req.body?.countryCode || ''}${req.body?.mobileNumber || ''}`;
    return `astro-auth-verify:${ip}:${phone}`;
  },
  message: 'Too many OTP verification attempts. Please wait before trying again.',
});

const astrologerRefreshLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 30,
  keyGenerator: (req) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    return `astro-auth-refresh:${ip}`;
  },
  message: 'Too many token refresh requests. Please slow down.',
});

// A0. Astrologer Registration (Creates common user + ASTROLOGER role + DRAFT profile + sends OTP)
router.post(
  '/register',
  astrologerLoginLimiter,
  validate({ body: astrologerRegisterSchema }),
  astrologerAuthController.register
);

// A. Astrologer Login (Initiate OTP for pending, draft, in-process, or approved astrologers)
router.post(
  '/login',
  astrologerLoginLimiter,
  validate({ body: astrologerLoginSchema }),
  astrologerAuthController.login
);

// B. Verify Login OTP
router.post(
  '/verify-otp',
  astrologerVerifyLimiter,
  validate({ body: astrologerVerifyOtpSchema }),
  astrologerAuthController.verifyOtp
);

// C. Resend OTP
router.post(
  '/resend-otp',
  astrologerLoginLimiter,
  validate({ body: astrologerResendOtpSchema }),
  astrologerAuthController.resendOtp
);

// D. Refresh Token
router.post(
  '/refresh-token',
  astrologerRefreshLimiter,
  validate({ body: astrologerRefreshTokenSchema }),
  astrologerAuthController.refreshToken
);

// E. Logout
router.post(
  '/logout',
  authenticateAstrologer,
  validate({ body: astrologerLogoutSchema }),
  astrologerAuthController.logout
);

// F. Get Logged-in Astrologer Profile
router.get('/me', authenticateAstrologer, astrologerAuthController.getMe);

export const astrologerAuthRoutes = router;
