"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminChangePasswordSchema = exports.adminRefreshTokenSchema = exports.adminLoginSchema = void 0;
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
