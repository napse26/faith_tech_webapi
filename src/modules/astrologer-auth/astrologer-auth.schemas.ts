import { z } from 'zod';

const countryCodeField = z
  .string()
  .trim()
  .regex(/^\+?[1-9]\d{0,3}$/, 'Invalid country code format (e.g. +91)')
  .default('+91');

const mobileNumberField = z
  .string()
  .trim()
  .min(6, 'Mobile number is too short')
  .max(20, 'Mobile number is too long')
  .regex(/^\+?[0-9\s-]+$/, 'Mobile number must contain valid digits');

const deviceTypeField = z
  .enum(['ANDROID', 'IOS', 'WEB'])
  .or(z.string().trim().min(1).max(20).transform((v) => v.toUpperCase()))
  .optional();

export const astrologerRegisterSchema = z.object({
  mobileNumber: mobileNumberField,
  countryCode: countryCodeField,
  fullName: z.string().trim().min(1).max(200).optional(),
  displayName: z.string().trim().min(1).max(200).optional(),
  email: z.string().trim().email('Invalid email address').max(100).optional(),
  deviceId: z.string().trim().min(1).max(255).optional(),
  deviceType: deviceTypeField,
  fcmToken: z.string().trim().min(1).max(512).optional(),
});

export const astrologerLoginSchema = z.object({
  mobileNumber: mobileNumberField,
  countryCode: countryCodeField,
  deviceId: z.string().trim().min(1).max(255).optional(),
  deviceType: deviceTypeField,
  fcmToken: z.string().trim().min(1).max(512).optional(),
});

export const astrologerVerifyOtpSchema = z.object({
  mobileNumber: mobileNumberField,
  countryCode: countryCodeField,
  otp: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, 'OTP must be a 4 to 6 digit numeric code'),
  deviceId: z.string().trim().min(1).max(255).optional(),
  deviceType: deviceTypeField,
  fcmToken: z.string().trim().min(1).max(512).optional(),
});

export const astrologerResendOtpSchema = z.object({
  mobileNumber: mobileNumberField,
  countryCode: countryCodeField,
  deviceId: z.string().trim().min(1).max(255).optional(),
  deviceType: deviceTypeField,
  fcmToken: z.string().trim().min(1).max(512).optional(),
});

export const astrologerRefreshTokenSchema = z.object({
  refreshToken: z.string().trim().min(16, 'Invalid refresh token format'),
});

export const astrologerLogoutSchema = z
  .object({
    refreshToken: z.string().trim().min(16).optional(),
    deviceId: z.string().trim().min(1).max(255).optional(),
  })
  .optional();
