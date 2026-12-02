"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminOverrideAvailabilitySchema = exports.adminPresenceHistoryQuerySchema = exports.adminPresenceQuerySchema = exports.bulkPresenceBodySchema = exports.bulkPresenceQuerySchema = exports.onlineAstrologersQuerySchema = exports.resumeBreakSchema = exports.startBreakSchema = exports.updateAvailabilitySchema = exports.heartbeatSchema = exports.goOfflineSchema = exports.goOnlineSchema = void 0;
const zod_1 = require("zod");
exports.goOnlineSchema = zod_1.z.object({
    deviceId: zod_1.z.string().trim().min(1, 'deviceId is required').max(255).optional(),
    socketSessionId: zod_1.z.string().trim().max(255).optional()
});
exports.goOfflineSchema = zod_1.z.object({
    deviceId: zod_1.z.string().trim().min(1).max(255).optional(),
    allDevices: zod_1.z.boolean().optional().default(false)
});
exports.heartbeatSchema = zod_1.z.object({
    deviceId: zod_1.z.string().trim().min(1, 'deviceId is required').max(255)
});
exports.updateAvailabilitySchema = zod_1.z.object({
    isAvailable: zod_1.z.boolean({ required_error: 'isAvailable boolean is required' }),
    deviceId: zod_1.z.string().trim().min(1).max(255).optional()
});
exports.startBreakSchema = zod_1.z.object({
    reason: zod_1.z.string().trim().min(1).max(255).optional().default('Personal break'),
    durationMinutes: zod_1.z.coerce.number().int().min(1).max(480).optional(),
    deviceId: zod_1.z.string().trim().min(1).max(255).optional()
});
exports.resumeBreakSchema = zod_1.z.object({
    deviceId: zod_1.z.string().trim().min(1).max(255).optional()
});
exports.onlineAstrologersQuerySchema = zod_1.z.object({
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(50).default(20),
    sortBy: zod_1.z.enum(['rating', 'experience', 'price_asc', 'price_desc', 'default']).default('default'),
    minRating: zod_1.z.coerce.number().min(0).max(5).optional(),
    specializationId: zod_1.z.coerce.number().int().positive().optional(),
    languageId: zod_1.z.coerce.number().int().positive().optional(),
    consultationType: zod_1.z.enum(['CHAT', 'CALL', 'VIDEO']).optional(),
    search: zod_1.z.string().trim().max(100).optional()
});
exports.bulkPresenceQuerySchema = zod_1.z.object({
    ids: zod_1.z.string().optional(),
    astrologerIds: zod_1.z.union([zod_1.z.string(), zod_1.z.array(zod_1.z.union([zod_1.z.string(), zod_1.z.number()]))]).optional()
});
exports.bulkPresenceBodySchema = zod_1.z.object({
    astrologerIds: zod_1.z.array(zod_1.z.union([zod_1.z.string(), zod_1.z.number()])).min(1).max(100)
});
exports.adminPresenceQuerySchema = zod_1.z.object({
    status: zod_1.z.enum(['ONLINE', 'OFFLINE', 'BUSY', 'ON_CHAT', 'ON_CALL', 'ON_BREAK', 'AWAY']).optional(),
    search: zod_1.z.string().trim().max(100).optional(),
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(20)
});
exports.adminPresenceHistoryQuerySchema = zod_1.z.object({
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(20),
    from: zod_1.z.string().optional(),
    to: zod_1.z.string().optional()
});
exports.adminOverrideAvailabilitySchema = zod_1.z.object({
    isAvailable: zod_1.z.boolean({ required_error: 'isAvailable is required' }),
    reason: zod_1.z.string().trim().min(3, 'An administrative reason of at least 3 characters is required').max(255),
    forceOffline: zod_1.z.boolean().optional().default(false)
});
