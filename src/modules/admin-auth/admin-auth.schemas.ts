import { z } from 'zod';

export const adminLoginSchema = z.object({
  username: z.string().trim().min(3, 'Username is required').max(150),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  deviceId: z.string().trim().min(1).max(255).optional(),
  deviceType: z.string().trim().min(1).max(20).default('WEB').optional(),
});

export const adminRefreshTokenSchema = z.object({
  refreshToken: z.string().trim().min(16, 'Invalid refresh token format'),
});

export const adminChangePasswordSchema = z.object({
  currentPassword: z.string().min(6, 'Current password is required').max(128),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .max(128),
});

export const adminForgotPasswordSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(150).toLowerCase(),
});

export const adminResetPasswordSchema = z.object({
  token: z.string().trim().min(32, 'Invalid reset token').max(256),
  newPassword: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .max(128)
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).+$/,
      'Password must include uppercase, lowercase, number, and special character'
    ),
});

export const adminVerifyTwoFactorSchema = z.object({
  challengeToken: z.string().trim().min(20, 'Challenge token is required'),
  code: z.string().trim().min(6, 'Verification code is required').max(16),
});

export const adminEnableTotpSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'A 6-digit TOTP code is required'),
});

export const adminDisableTotpSchema = z.object({
  currentPassword: z.string().min(6, 'Current password is required').max(128),
  code: z.string().trim().min(6, 'TOTP or recovery code is required').max(16),
});
