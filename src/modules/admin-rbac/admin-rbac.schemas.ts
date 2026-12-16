import { z } from 'zod';

export const groupIdParamSchema = z.object({
  groupId: z.string().uuid('groupId must be a valid UUID'),
});

export const listGroupsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

const slugRegex = /^[a-z0-9][a-z0-9-_]{1,78}[a-z0-9]$/;

export const createGroupSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(slugRegex, 'Slug must be 3-80 chars of lowercase letters, digits, - or _')
    .optional(),
  description: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().optional().default(true),
  permissionKeys: z.array(z.string().trim().min(1)).max(500).optional().default([]),
});

export const updateGroupSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(slugRegex, 'Slug must be 3-80 chars of lowercase letters, digits, - or _')
      .optional(),
    description: z.string().trim().max(500).optional().nullable(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
  });

export const replaceGroupPermissionsSchema = z.object({
  permissionKeys: z.array(z.string().trim().min(1)).max(500),
});
