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
