import { z } from 'zod';

export const listCustomersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'BLOCKED', 'DEACTIVATED', 'DELETED']).optional(),
  walletStatus: z.enum(['ACTIVE', 'BLOCKED']).optional(),
  isMobileVerified: z.enum(['true', 'false']).optional(),
  sortBy: z.enum(['created_on', 'wallet_balance', 'full_name']).default('created_on'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const updateCustomerStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'BLOCKED']),
  reason: z.string().trim().min(3, 'Audit reason must be at least 3 characters').max(500),
});

export const updateCustomerProfileSchema = z.object({
  fullName: z.string().trim().min(1).max(200).optional(),
  email: z.string().trim().email('Invalid email address').max(100).nullable().optional(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY']).nullable().optional(),
  preferredLanguage: z.string().trim().max(50).nullable().optional(),
  maritalStatus: z.string().trim().max(20).nullable().optional(),
  occupation: z.string().trim().max(200).nullable().optional(),
  reason: z.string().trim().min(3, 'Audit reason must be at least 3 characters').max(500),
});

export const revokeSessionsSchema = z.object({
  reason: z.string().trim().min(3, 'Audit reason must be at least 3 characters').max(500),
});

export const listDeletionRequestsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  status: z.enum(['PENDING', 'EXECUTED', 'REJECTED', 'CANCELLED']).optional(),
});

export const rejectDeletionSchema = z.object({
  reason: z.string().trim().min(3, 'Rejection reason must be at least 3 characters').max(500),
});
