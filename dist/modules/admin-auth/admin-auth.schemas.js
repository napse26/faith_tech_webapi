"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminDisableTotpSchema = exports.adminEnableTotpSchema = exports.adminVerifyTwoFactorSchema = exports.adminResetPasswordSchema = exports.adminForgotPasswordSchema = exports.adminChangePasswordSchema = exports.adminRefreshTokenSchema = exports.adminLoginSchema = void 0;
const zod_1 = require("zod");
exports.adminLoginSchema = zod_1.z.object({
    username: zod_1.z.string().trim().min(3, 'Username is required').max(150),
    password: zod_1.z.string().min(6, 'Password must be at least 6 characters').max(128),
    deviceId: zod_1.z.string().trim().min(1).max(255).optional(),
    deviceType: zod_1.z.string().trim().min(1).max(20).default('WEB').optional(),
});
exports.adminRefreshTokenSchema = zod_1.z.object({
    refreshToken: zod_1.z.string().trim().min(16, 'Invalid refresh token format'),
});
exports.adminChangePasswordSchema = zod_1.z.object({
    currentPassword: zod_1.z.string().min(6, 'Current password is required').max(128),
    newPassword: zod_1.z
        .string()
        .min(8, 'New password must be at least 8 characters')
        .max(128),
});
exports.adminForgotPasswordSchema = zod_1.z.object({
    email: zod_1.z.string().trim().email('Valid email is required').max(150).toLowerCase(),
});
exports.adminResetPasswordSchema = zod_1.z.object({
    token: zod_1.z.string().trim().min(32, 'Invalid reset token').max(256),
    newPassword: zod_1.z
        .string()
        .min(10, 'Password must be at least 10 characters')
        .max(128)
        .regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).+$/, 'Password must include uppercase, lowercase, number, and special character'),
});
exports.adminVerifyTwoFactorSchema = zod_1.z.object({
    challengeToken: zod_1.z.string().trim().min(20, 'Challenge token is required'),
    code: zod_1.z.string().trim().min(6, 'Verification code is required').max(16),
});
exports.adminEnableTotpSchema = zod_1.z.object({
    code: zod_1.z.string().trim().regex(/^\d{6}$/, 'A 6-digit TOTP code is required'),
});
exports.adminDisableTotpSchema = zod_1.z.object({
    currentPassword: zod_1.z.string().min(6, 'Current password is required').max(128),
    code: zod_1.z.string().trim().min(6, 'TOTP or recovery code is required').max(16),
});
