"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resetAdminPasswordSchema = exports.assignUserGroupsSchema = exports.updateAdminUserSchema = exports.createAdminUserSchema = exports.listAdminUsersQuerySchema = exports.staffUserIdParamSchema = exports.replaceGroupPermissionsSchema = exports.updateGroupSchema = exports.createGroupSchema = exports.listGroupsQuerySchema = exports.groupIdParamSchema = void 0;
const zod_1 = require("zod");
exports.groupIdParamSchema = zod_1.z.object({
    groupId: zod_1.z.string().uuid('groupId must be a valid UUID'),
});
exports.listGroupsQuerySchema = zod_1.z.object({
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(20),
    search: zod_1.z.string().trim().max(120).optional(),
    isActive: zod_1.z
        .enum(['true', 'false'])
        .transform((v) => v === 'true')
        .optional(),
});
const slugRegex = /^[a-z0-9][a-z0-9-_]{1,78}[a-z0-9]$/;
exports.createGroupSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(2).max(120),
    slug: zod_1.z
        .string()
        .trim()
        .toLowerCase()
        .regex(slugRegex, 'Slug must be 3-80 chars of lowercase letters, digits, - or _')
        .optional(),
    description: zod_1.z.string().trim().max(500).optional().nullable(),
    isActive: zod_1.z.boolean().optional().default(true),
    permissionKeys: zod_1.z.array(zod_1.z.string().trim().min(1)).max(500).optional().default([]),
});
exports.updateGroupSchema = zod_1.z
    .object({
    name: zod_1.z.string().trim().min(2).max(120).optional(),
    slug: zod_1.z
        .string()
        .trim()
        .toLowerCase()
        .regex(slugRegex, 'Slug must be 3-80 chars of lowercase letters, digits, - or _')
        .optional(),
    description: zod_1.z.string().trim().max(500).optional().nullable(),
    isActive: zod_1.z.boolean().optional(),
})
    .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
});
exports.replaceGroupPermissionsSchema = zod_1.z.object({
    permissionKeys: zod_1.z.array(zod_1.z.string().trim().min(1)).max(500),
});
exports.staffUserIdParamSchema = zod_1.z.object({
    userId: zod_1.z.string().regex(/^\d+$/, 'userId must be a numeric ID'),
});
exports.listAdminUsersQuerySchema = zod_1.z.object({
    page: zod_1.z.coerce.number().int().min(1).default(1),
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(20),
    search: zod_1.z.string().trim().max(120).optional(),
    status: zod_1.z.enum(['ACTIVE', 'SUSPENDED', 'INACTIVE']).optional(),
    groupId: zod_1.z.string().uuid().optional(),
});
exports.createAdminUserSchema = zod_1.z.object({
    fullName: zod_1.z.string().trim().min(2).max(200),
    email: zod_1.z.string().trim().email().max(100).toLowerCase(),
    mobileNo: zod_1.z.string().trim().min(8).max(15),
    employeeCode: zod_1.z.string().trim().min(2).max(50).optional(),
    designation: zod_1.z.string().trim().max(100).optional(),
    department: zod_1.z.string().trim().max(100).optional(),
    password: zod_1.z.string().min(10).max(128),
    groupIds: zod_1.z.array(zod_1.z.string().uuid()).min(1, 'At least one group must be assigned'),
});
exports.updateAdminUserSchema = zod_1.z
    .object({
    fullName: zod_1.z.string().trim().min(2).max(200).optional(),
    email: zod_1.z.string().trim().email().max(100).toLowerCase().optional(),
    employeeCode: zod_1.z.string().trim().min(2).max(50).optional().nullable(),
    designation: zod_1.z.string().trim().max(100).optional().nullable(),
    department: zod_1.z.string().trim().max(100).optional().nullable(),
    status: zod_1.z.enum(['ACTIVE', 'SUSPENDED', 'INACTIVE']).optional(),
})
    .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
});
exports.assignUserGroupsSchema = zod_1.z.object({
    groupIds: zod_1.z.array(zod_1.z.string().uuid()).min(1, 'At least one group must be assigned'),
});
exports.resetAdminPasswordSchema = zod_1.z.object({
    newPassword: zod_1.z.string().min(10).max(128),
});
