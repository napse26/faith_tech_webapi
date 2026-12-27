"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminAuthRoutes = void 0;
const express_1 = require("express");
const validate_1 = require("../../common/middleware/validate");
const rate_limiter_1 = require("../../common/middleware/rate-limiter");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const admin_auth_controller_1 = require("./admin-auth.controller");
const admin_auth_schemas_1 = require("./admin-auth.schemas");
const router = (0, express_1.Router)();
const adminLoginLimiter = (0, rate_limiter_1.createRateLimiter)({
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
router.post('/login', adminLoginLimiter, (0, validate_1.validate)({ body: admin_auth_schemas_1.adminLoginSchema }), admin_auth_controller_1.adminAuthController.login);
router.post('/refresh-token', (0, validate_1.validate)({ body: admin_auth_schemas_1.adminRefreshTokenSchema }), admin_auth_controller_1.adminAuthController.refreshToken);
router.post('/logout', auth_middleware_1.authenticateAdmin, admin_auth_controller_1.adminAuthController.logout);
router.get('/me', auth_middleware_1.authenticateAdmin, admin_auth_controller_1.adminAuthController.getMe);
router.post('/change-password', auth_middleware_1.authenticateAdmin, (0, validate_1.validate)({ body: admin_auth_schemas_1.adminChangePasswordSchema }), admin_auth_controller_1.adminAuthController.changePassword);
router.post('/forgot-password', adminLoginLimiter, (0, validate_1.validate)({ body: admin_auth_schemas_1.adminForgotPasswordSchema }), admin_auth_controller_1.adminAuthController.forgotPassword);
router.post('/reset-password', adminLoginLimiter, (0, validate_1.validate)({ body: admin_auth_schemas_1.adminResetPasswordSchema }), admin_auth_controller_1.adminAuthController.resetPassword);
router.post('/login/verify-2fa', adminLoginLimiter, (0, validate_1.validate)({ body: admin_auth_schemas_1.adminVerifyTwoFactorSchema }), admin_auth_controller_1.adminAuthController.verifyTwoFactorLogin);
router.post('/2fa/setup', auth_middleware_1.authenticateAdmin, admin_auth_controller_1.adminAuthController.setupTotp);
router.post('/2fa/enable', auth_middleware_1.authenticateAdmin, (0, validate_1.validate)({ body: admin_auth_schemas_1.adminEnableTotpSchema }), admin_auth_controller_1.adminAuthController.enableTotp);
router.post('/2fa/disable', auth_middleware_1.authenticateAdmin, (0, validate_1.validate)({ body: admin_auth_schemas_1.adminDisableTotpSchema }), admin_auth_controller_1.adminAuthController.disableTotp);
exports.adminAuthRoutes = router;
