"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.astrologerAuthController = exports.AstrologerAuthController = void 0;
const astrologer_auth_service_1 = require("./astrologer-auth.service");
const api_response_1 = require("../../common/types/api-response");
class AstrologerAuthController {
    /**
     * POST /api/v1/astrologer/auth/register
     */
    register = async (req, res, next) => {
        try {
            const result = await astrologer_auth_service_1.astrologerAuthService.register(req.body, {
                ipAddress: req.ip,
                userAgent: req.headers['user-agent'],
            });
            res
                .status(result.isNewRegistration ? 201 : 200)
                .json((0, api_response_1.createSuccessResponse)(result, result.isNewRegistration
                ? 'Astrologer account registered. OTP sent to verify your mobile number.'
                : 'Existing astrologer account found. OTP sent to your registered mobile number.', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * POST /api/v1/astrologer/auth/login
     */
    login = async (req, res, next) => {
        try {
            const result = await astrologer_auth_service_1.astrologerAuthService.initiateLogin(req.body, {
                ipAddress: req.ip,
                userAgent: req.headers['user-agent'],
            });
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(result, 'OTP sent successfully to your registered mobile number.', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * POST /api/v1/astrologer/auth/verify-otp
     */
    verifyOtp = async (req, res, next) => {
        try {
            const result = await astrologer_auth_service_1.astrologerAuthService.verifyOtp(req.body, {
                ipAddress: req.ip,
                userAgent: req.headers['user-agent'],
            });
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(result, 'Login successful', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * POST /api/v1/astrologer/auth/resend-otp
     */
    resendOtp = async (req, res, next) => {
        try {
            const result = await astrologer_auth_service_1.astrologerAuthService.resendOtp(req.body, {
                ipAddress: req.ip,
                userAgent: req.headers['user-agent'],
            });
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(result, 'A new OTP has been sent to your registered mobile number.', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * POST /api/v1/astrologer/auth/refresh-token
     */
    refreshToken = async (req, res, next) => {
        try {
            const result = await astrologer_auth_service_1.astrologerAuthService.refreshToken(req.body.refreshToken, {
                ipAddress: req.ip,
                userAgent: req.headers['user-agent'],
            });
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(result, 'Tokens refreshed successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * POST /api/v1/astrologer/auth/logout
     */
    logout = async (req, res, next) => {
        try {
            const auth = req.astrologerAuth;
            await astrologer_auth_service_1.astrologerAuthService.logout(auth.sessionId, auth.userId, auth.astrologerId, req.body?.refreshToken, {
                ipAddress: req.ip,
                userAgent: req.headers['user-agent'],
            });
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(null, 'Logged out successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
    /**
     * GET /api/v1/astrologer/auth/me
     */
    getMe = async (req, res, next) => {
        try {
            const auth = req.astrologerAuth;
            const profile = await astrologer_auth_service_1.astrologerAuthService.getProfile(auth.astrologerId);
            res
                .status(200)
                .json((0, api_response_1.createSuccessResponse)(profile, 'Astrologer profile retrieved successfully', req.traceId));
        }
        catch (error) {
            next(error);
        }
    };
}
exports.AstrologerAuthController = AstrologerAuthController;
exports.astrologerAuthController = new AstrologerAuthController();
