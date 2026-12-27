import { Router } from 'express';
import { validate } from '../../common/middleware/validate';
import { createRateLimiter } from '../../common/middleware/rate-limiter';
import { authenticateAdmin } from '../../common/middleware/auth.middleware';
import { adminAuthController } from './admin-auth.controller';
import {
  adminChangePasswordSchema,
  adminDisableTotpSchema,
  adminEnableTotpSchema,
  adminForgotPasswordSchema,
  adminLoginSchema,
  adminRefreshTokenSchema,
  adminResetPasswordSchema,
  adminVerifyTwoFactorSchema,
} from './admin-auth.schemas';

const router = Router();

const adminLoginLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 10,
  keyGenerator: (req) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const id = (req.body?.username || '').toLowerCase();
    return `admin-login:${ip}:${id}`;
  },
  message: 'Too many admin login attempts. Please wait before trying again.',
});

// Username/Email + Password login (Web Admin Panel)
router.post(
  '/login',
  adminLoginLimiter,
  validate({ body: adminLoginSchema }),
  adminAuthController.login
);

router.post(
  '/refresh-token',
  validate({ body: adminRefreshTokenSchema }),
  adminAuthController.refreshToken
);

router.post('/logout', authenticateAdmin, adminAuthController.logout);

router.get('/me', authenticateAdmin, adminAuthController.getMe);

router.post(
  '/change-password',
  authenticateAdmin,
  validate({ body: adminChangePasswordSchema }),
  adminAuthController.changePassword
);

router.post(
  '/forgot-password',
  adminLoginLimiter,
  validate({ body: adminForgotPasswordSchema }),
  adminAuthController.forgotPassword
);

router.post(
  '/reset-password',
  adminLoginLimiter,
  validate({ body: adminResetPasswordSchema }),
  adminAuthController.resetPassword
);

router.post(
  '/login/verify-2fa',
  adminLoginLimiter,
  validate({ body: adminVerifyTwoFactorSchema }),
  adminAuthController.verifyTwoFactorLogin
);

router.post('/2fa/setup', authenticateAdmin, adminAuthController.setupTotp);

router.post(
  '/2fa/enable',
  authenticateAdmin,
  validate({ body: adminEnableTotpSchema }),
  adminAuthController.enableTotp
);

router.post(
  '/2fa/disable',
  authenticateAdmin,
  validate({ body: adminDisableTotpSchema }),
  adminAuthController.disableTotp
);

export const adminAuthRoutes = router;
