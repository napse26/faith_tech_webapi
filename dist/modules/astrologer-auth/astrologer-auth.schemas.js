"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.astrologerLogoutSchema = exports.astrologerRefreshTokenSchema = exports.astrologerResendOtpSchema = exports.astrologerVerifyOtpSchema = exports.astrologerLoginSchema = exports.astrologerRegisterSchema = void 0;
const zod_1 = require("zod");
const countryCodeField = zod_1.z
    .string()
    .trim()
    .regex(/^\+?[1-9]\d{0,3}$/, 'Invalid country code format (e.g. +91)')
    .default('+91');
const mobileNumberField = zod_1.z
    .string()
    .trim()
    .min(6, 'Mobile number is too short')
    .max(20, 'Mobile number is too long')
    .regex(/^\+?[0-9\s-]+$/, 'Mobile number must contain valid digits');
const deviceTypeField = zod_1.z
    .enum(['ANDROID', 'IOS', 'WEB'])
    .or(zod_1.z.string().trim().min(1).max(20).transform((v) => v.toUpperCase()))
    .optional();
exports.astrologerRegisterSchema = zod_1.z.object({
    mobileNumber: mobileNumberField,
    countryCode: countryCodeField,
    fullName: zod_1.z.string().trim().min(1).max(200).optional(),
    displayName: zod_1.z.string().trim().min(1).max(200).optional(),
    email: zod_1.z.string().trim().email('Invalid email address').max(100).optional(),
    deviceId: zod_1.z.string().trim().min(1).max(255).optional(),
    deviceType: deviceTypeField,
    fcmToken: zod_1.z.string().trim().min(1).max(512).optional(),
});
exports.astrologerLoginSchema = zod_1.z.object({
    mobileNumber: mobileNumberField,
    countryCode: countryCodeField,
    deviceId: zod_1.z.string().trim().min(1).max(255).optional(),
    deviceType: deviceTypeField,
    fcmToken: zod_1.z.string().trim().min(1).max(512).optional(),
});
exports.astrologerVerifyOtpSchema = zod_1.z.object({
    mobileNumber: mobileNumberField,
    countryCode: countryCodeField,
    otp: zod_1.z
        .string()
        .trim()
        .regex(/^\d{4,6}$/, 'OTP must be a 4 to 6 digit numeric code'),
    deviceId: zod_1.z.string().trim().min(1).max(255).optional(),
    deviceType: deviceTypeField,
    fcmToken: zod_1.z.string().trim().min(1).max(512).optional(),
});
exports.astrologerResendOtpSchema = zod_1.z.object({
    mobileNumber: mobileNumberField,
    countryCode: countryCodeField,
    deviceId: zod_1.z.string().trim().min(1).max(255).optional(),
    deviceType: deviceTypeField,
    fcmToken: zod_1.z.string().trim().min(1).max(512).optional(),
});
exports.astrologerRefreshTokenSchema = zod_1.z.object({
    refreshToken: zod_1.z.string().trim().min(16, 'Invalid refresh token format'),
});
exports.astrologerLogoutSchema = zod_1.z
    .object({
    refreshToken: zod_1.z.string().trim().min(16).optional(),
    deviceId: zod_1.z.string().trim().min(1).max(255).optional(),
})
    .optional();
