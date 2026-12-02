import { z } from 'zod';

export const goOnlineSchema = z.object({
  deviceId: z.string().trim().min(1, 'deviceId is required').max(255).optional(),
  socketSessionId: z.string().trim().max(255).optional()
});

export const goOfflineSchema = z.object({
  deviceId: z.string().trim().min(1).max(255).optional(),
  allDevices: z.boolean().optional().default(false)
});

export const heartbeatSchema = z.object({
  deviceId: z.string().trim().min(1, 'deviceId is required').max(255)
});

export const updateAvailabilitySchema = z.object({
  isAvailable: z.boolean({ required_error: 'isAvailable boolean is required' }),
  deviceId: z.string().trim().min(1).max(255).optional()
});

export const startBreakSchema = z.object({
  reason: z.string().trim().min(1).max(255).optional().default('Personal break'),
  durationMinutes: z.coerce.number().int().min(1).max(480).optional(),
  deviceId: z.string().trim().min(1).max(255).optional()
});

export const resumeBreakSchema = z.object({
  deviceId: z.string().trim().min(1).max(255).optional()
});

export const onlineAstrologersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  sortBy: z.enum(['rating', 'experience', 'price_asc', 'price_desc', 'default']).default('default'),
  minRating: z.coerce.number().min(0).max(5).optional(),
  specializationId: z.coerce.number().int().positive().optional(),
  languageId: z.coerce.number().int().positive().optional(),
  consultationType: z.enum(['CHAT', 'CALL', 'VIDEO']).optional(),
  search: z.string().trim().max(100).optional()
});

export const bulkPresenceQuerySchema = z.object({
  ids: z.string().optional(),
  astrologerIds: z.union([z.string(), z.array(z.union([z.string(), z.number()]))]).optional()
});

export const bulkPresenceBodySchema = z.object({
  astrologerIds: z.array(z.union([z.string(), z.number()])).min(1).max(100)
});

export const adminPresenceQuerySchema = z.object({
  status: z.enum(['ONLINE', 'OFFLINE', 'BUSY', 'ON_CHAT', 'ON_CALL', 'ON_BREAK', 'AWAY']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});

export const adminPresenceHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  from: z.string().optional(),
  to: z.string().optional()
});

export const adminOverrideAvailabilitySchema = z.object({
  isAvailable: z.boolean({ required_error: 'isAvailable is required' }),
  reason: z.string().trim().min(3, 'An administrative reason of at least 3 characters is required').max(255),
  forceOffline: z.boolean().optional().default(false)
});
