"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminAuthController = exports.AdminAuthController = void 0;
const admin_auth_service_1 = require("./admin-auth.service");
const api_response_1 = require("../../common/types/api-response");
class AdminAuthController {
    /**
     * POST /api/v1/admin/auth/login
     */
    login = async (req, res, next) => {
        try {
            const result = await admin_auth_service_1.adminAuthService.loginWithPassword(req.body, {
                ipAddress: req.ip,
                userAgent: req.headers['user-agent'],
            });
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(result, 'Admin login successful', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * POST /api/v1/admin/auth/refresh-token
     */
    refreshToken = async (req, res, next) => {
        try {
            const result = await admin_auth_service_1.adminAuthService.refreshToken(req.body.refreshToken, req.ip, req.headers['user-agent']);
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(result, 'Admin tokens refreshed successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * POST /api/v1/admin/auth/logout
     */
    logout = async (req, res, next) => {
        try {
            await admin_auth_service_1.adminAuthService.logout(req.user.sessionId, req.user.userId, {
                ipAddress: req.ip,
                userAgent: req.headers['user-agent'],
            });
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(null, 'Admin logged out successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * GET /api/v1/admin/auth/me
     */
    getMe = async (req, res, next) => {
        try {
            const profile = await admin_auth_service_1.adminAuthService.getMe(req.user.userId);
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(profile, 'Admin profile retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * POST /api/v1/admin/auth/change-password
     */
    changePassword = async (req, res, next) => {
        try {
            await admin_auth_service_1.adminAuthService.changePassword(req.user.userId, req.body.currentPassword, req.body.newPassword, req.user.sessionId, {
                ipAddress: req.ip,
                userAgent: req.headers['user-agent'],
            });
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(null, 'Admin password changed successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * POST /api/v1/admin/auth/forgot-password
     */
    forgotPassword = async (req, res, next) => {
        try {
            const result = await admin_auth_service_1.adminAuthService.forgotPassword(req.body.email, {
                ipAddress: req.ip,
                userAgent: req.headers['user-agent'],
            });
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(result, result.message, req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * POST /api/v1/admin/auth/reset-password
     */
    resetPassword = async (req, res, next) => {
        try {
            const result = await admin_auth_service_1.adminAuthService.resetPassword(req.body.token, req.body.newPassword, {
                ipAddress: req.ip,
                userAgent: req.headers['user-agent'],
            });
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(result, 'Password reset successful', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * POST /api/v1/admin/auth/login/verify-2fa
     */
    verifyTwoFactorLogin = async (req, res, next) => {
        try {
            const result = await admin_auth_service_1.adminAuthService.verifyTwoFactorLogin(req.body, {
                ipAddress: req.ip,
                userAgent: req.headers['user-agent'],
            });
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(result, 'Two-factor verification successful', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * POST /api/v1/admin/auth/2fa/setup
     */
    setupTotp = async (req, res, next) => {
        try {
            const result = await admin_auth_service_1.adminAuthService.setupTotp(req.user.userId, {
                ipAddress: req.ip,
                userAgent: req.headers['user-agent'],
            });
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(result, 'TOTP setup initiated', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * POST /api/v1/admin/auth/2fa/enable
     */
    enableTotp = async (req, res, next) => {
        try {
            const result = await admin_auth_service_1.adminAuthService.enableTotp(req.user.userId, req.body.code, {
                ipAddress: req.ip,
                userAgent: req.headers['user-agent'],
            });
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(result, 'TOTP two-factor authentication enabled', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * POST /api/v1/admin/auth/2fa/disable
     */
    disableTotp = async (req, res, next) => {
        try {
            const result = await admin_auth_service_1.adminAuthService.disableTotp(req.user.userId, req.body.currentPassword, req.body.code, {
                ipAddress: req.ip,
                userAgent: req.headers['user-agent'],
            });
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(result, 'TOTP two-factor authentication disabled', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
}
exports.AdminAuthController = AdminAuthController;
exports.adminAuthController = new AdminAuthController();
