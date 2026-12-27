"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.rejectDeletionSchema = exports.listDeletionRequestsQuerySchema = exports.revokeSessionsSchema = exports.updateCustomerProfileSchema = exports.updateCustomerStatusSchema = exports.listCustomersQuerySchema = void 0;
const zod_1 = require("zod");
exports.listCustomersQuerySchema = zod_1.z.object({
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(20),
    search: zod_1.z.string().trim().max(120).optional(),
    status: zod_1.z.enum(['ACTIVE', 'SUSPENDED', 'BLOCKED', 'DEACTIVATED', 'DELETED']).optional(),
    walletStatus: zod_1.z.enum(['ACTIVE', 'BLOCKED']).optional(),
    isMobileVerified: zod_1.z.enum(['true', 'false']).optional(),
    sortBy: zod_1.z.enum(['created_on', 'wallet_balance', 'full_name']).default('created_on'),
    sortOrder: zod_1.z.enum(['asc', 'desc']).default('desc'),
});
exports.updateCustomerStatusSchema = zod_1.z.object({
    status: zod_1.z.enum(['ACTIVE', 'SUSPENDED', 'BLOCKED']),
    reason: zod_1.z.string().trim().min(3, 'Audit reason must be at least 3 characters').max(500),
});
exports.updateCustomerProfileSchema = zod_1.z.object({
    fullName: zod_1.z.string().trim().min(1).max(200).optional(),
    email: zod_1.z.string().trim().email('Invalid email address').max(100).nullable().optional(),
    gender: zod_1.z.enum(['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY']).nullable().optional(),
    preferredLanguage: zod_1.z.string().trim().max(50).nullable().optional(),
    maritalStatus: zod_1.z.string().trim().max(20).nullable().optional(),
    occupation: zod_1.z.string().trim().max(200).nullable().optional(),
    reason: zod_1.z.string().trim().min(3, 'Audit reason must be at least 3 characters').max(500),
});
exports.revokeSessionsSchema = zod_1.z.object({
    reason: zod_1.z.string().trim().min(3, 'Audit reason must be at least 3 characters').max(500),
});
exports.listDeletionRequestsQuerySchema = zod_1.z.object({
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(20),
    search: zod_1.z.string().trim().max(120).optional(),
    status: zod_1.z.enum(['PENDING', 'EXECUTED', 'REJECTED', 'CANCELLED']).optional(),
});
exports.rejectDeletionSchema = zod_1.z.object({
    reason: zod_1.z.string().trim().min(3, 'Rejection reason must be at least 3 characters').max(500),
});
