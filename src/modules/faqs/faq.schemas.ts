import { z } from 'zod';

const booleanQueryParam = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (typeof val === 'boolean') return val;
    return val === 'true' || val === '1';
  });

export const listPublicFaqsQuerySchema = z.object({
  poojaId: z.string().trim().min(1).optional(),
  poojaSlug: z.string().trim().min(1).optional(),
  includeGlobal: booleanQueryParam
});

export const getPoojaFaqsQuerySchema = z.object({
  includeGlobal: booleanQueryParam
});

export const listAdminFaqsQuerySchema = z.object({
  poojaId: z.string().uuid('Invalid poojaId UUID').optional(),
  globalOnly: booleanQueryParam,
  includeInactive: booleanQueryParam
});

export const createFaqSchema = z.object({
  poojaId: z.string().uuid('Invalid poojaId UUID').nullable().optional(),
  question: z.string().trim().min(5, 'Question must be at least 5 characters').max(300),
  answer: z.string().trim().min(5, 'Answer must be at least 5 characters').max(3000),
  sortOrder: z.number().int().min(0).max(1000).optional(),
  isActive: z.boolean().optional()
});

export const updateFaqSchema = z
  .object({
    poojaId: z.string().uuid('Invalid poojaId UUID').nullable().optional(),
    question: z.string().trim().min(5, 'Question must be at least 5 characters').max(300).optional(),
    answer: z.string().trim().min(5, 'Answer must be at least 5 characters').max(3000).optional(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
    isActive: z.boolean().optional()
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update'
  });
