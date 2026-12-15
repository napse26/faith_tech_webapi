"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateFaqSchema = exports.createFaqSchema = exports.listAdminFaqsQuerySchema = exports.getPoojaFaqsQuerySchema = exports.listPublicFaqsQuerySchema = void 0;
const zod_1 = require("zod");
const booleanQueryParam = zod_1.z
    .union([zod_1.z.boolean(), zod_1.z.enum(['true', 'false', '1', '0'])])
    .optional()
    .transform((val) => {
    if (val === undefined)
        return undefined;
    if (typeof val === 'boolean')
        return val;
    return val === 'true' || val === '1';
});
exports.listPublicFaqsQuerySchema = zod_1.z.object({
    poojaId: zod_1.z.string().trim().min(1).optional(),
    poojaSlug: zod_1.z.string().trim().min(1).optional(),
    includeGlobal: booleanQueryParam
});
exports.getPoojaFaqsQuerySchema = zod_1.z.object({
    includeGlobal: booleanQueryParam
});
exports.listAdminFaqsQuerySchema = zod_1.z.object({
    poojaId: zod_1.z.string().uuid('Invalid poojaId UUID').optional(),
    globalOnly: booleanQueryParam,
    includeInactive: booleanQueryParam
});
exports.createFaqSchema = zod_1.z.object({
    poojaId: zod_1.z.string().uuid('Invalid poojaId UUID').nullable().optional(),
    question: zod_1.z.string().trim().min(5, 'Question must be at least 5 characters').max(300),
    answer: zod_1.z.string().trim().min(5, 'Answer must be at least 5 characters').max(3000),
    sortOrder: zod_1.z.number().int().min(0).max(1000).optional(),
    isActive: zod_1.z.boolean().optional()
});
exports.updateFaqSchema = zod_1.z
    .object({
    poojaId: zod_1.z.string().uuid('Invalid poojaId UUID').nullable().optional(),
    question: zod_1.z.string().trim().min(5, 'Question must be at least 5 characters').max(300).optional(),
    answer: zod_1.z.string().trim().min(5, 'Answer must be at least 5 characters').max(3000).optional(),
    sortOrder: zod_1.z.number().int().min(0).max(1000).optional(),
    isActive: zod_1.z.boolean().optional()
})
    .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update'
});
