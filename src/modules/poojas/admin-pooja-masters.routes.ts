import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { authenticateAdmin, requirePermission } from '../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../common/middleware/admin-audit.middleware';
import { validate } from '../../common/middleware/validate';
import { createSuccessResponse } from '../../common/types/api-response';
import { NotFoundError } from '../../common/errors/app-error';

const categoryBodySchema = z.object({
  name: z.string().min(2).max(100),
  code: z.string().min(2).max(50).optional(),
  description: z.string().max(1000).nullable().optional(),
  imageUrl: z.string().url().max(500).nullable().optional(),
  sortOrder: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});

const categoryStatusSchema = z.object({
  isActive: z.boolean(),
});

const priestBodySchema = z.object({
  name: z.string().min(2).max(150),
  phone: z.string().min(6).max(20).nullable().optional(),
  email: z.string().email().max(100).nullable().optional(),
  qualification: z.string().max(200).nullable().optional(),
  templeAffiliation: z.string().max(200).nullable().optional(),
  city: z.string().max(120).nullable().optional(),
  experienceYears: z.number().int().min(0).max(100).optional(),
  isVerified: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

const priestStatusSchema = z.object({
  isActive: z.boolean().optional(),
  isVerified: z.boolean().optional(),
});

// 1. Puja Categories Router (/api/v1/admin/pooja-categories)
export const adminPoojaCategoryRoutes = Router();
adminPoojaCategoryRoutes.use(authenticateAdmin, auditAdminWrites('poojas'));

adminPoojaCategoryRoutes.get(
  '/',
  requirePermission('poojas.read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rows = await prisma.pooja_categories.findMany({
        orderBy: [{ sort_order: 'asc' }, { category_id: 'asc' }],
        include: { _count: { select: { poojas: true } } },
      });
      const items = rows.map((c) => ({
        categoryId: String(c.category_id),
        name: c.name,
        code: c.code,
        slug: c.code.toLowerCase().replace(/_/g, '-'),
        description: c.description,
        imageUrl: c.image_url,
        sortOrder: c.sort_order ?? 0,
        isActive: c.is_active ?? true,
        poojasCount: c._count.poojas,
        createdAt: c.created_at,
      }));
      res.status(200).json(
        createSuccessResponse({ items, total: items.length }, 'Puja categories retrieved', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }
);

adminPoojaCategoryRoutes.post(
  '/',
  requirePermission('poojas.manage'),
  validate({ body: categoryBodySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as z.infer<typeof categoryBodySchema>;
      const code = (body.code || body.name)
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
      const created = await prisma.pooja_categories.create({
        data: {
          name: body.name.trim(),
          code,
          description: body.description ?? null,
          image_url: body.imageUrl ?? null,
          sort_order: body.sortOrder ?? 0,
          is_active: body.isActive ?? true,
        },
      });
      res.status(201).json(
        createSuccessResponse(
          {
            categoryId: String(created.category_id),
            name: created.name,
            code: created.code,
            slug: created.code.toLowerCase().replace(/_/g, '-'),
            isActive: created.is_active ?? true,
          },
          'Puja category created',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);

adminPoojaCategoryRoutes.put(
  '/:categoryId',
  requirePermission('poojas.manage'),
  validate({ body: categoryBodySchema.partial() }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const categoryId = parseInt(req.params.categoryId as string, 10);
      const existing = await prisma.pooja_categories.findUnique({ where: { category_id: categoryId } });
      if (!existing) throw new NotFoundError('Puja category not found', 'CATEGORY_NOT_FOUND');

      const body = req.body as Partial<z.infer<typeof categoryBodySchema>>;
      const updated = await prisma.pooja_categories.update({
        where: { category_id: categoryId },
        data: {
          ...(body.name !== undefined ? { name: body.name.trim() } : {}),
          ...(body.code !== undefined ? { code: body.code.trim().toUpperCase() } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.imageUrl !== undefined ? { image_url: body.imageUrl } : {}),
          ...(body.sortOrder !== undefined ? { sort_order: body.sortOrder } : {}),
          ...(body.isActive !== undefined ? { is_active: body.isActive } : {}),
        },
      });
      res.status(200).json(
        createSuccessResponse(
          {
            categoryId: String(updated.category_id),
            name: updated.name,
            code: updated.code,
            isActive: updated.is_active ?? true,
          },
          'Puja category updated',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);

adminPoojaCategoryRoutes.patch(
  '/:categoryId/status',
  requirePermission('poojas.manage'),
  validate({ body: categoryStatusSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const categoryId = parseInt(req.params.categoryId as string, 10);
      const existing = await prisma.pooja_categories.findUnique({ where: { category_id: categoryId } });
      if (!existing) throw new NotFoundError('Puja category not found', 'CATEGORY_NOT_FOUND');

      const updated = await prisma.pooja_categories.update({
        where: { category_id: categoryId },
        data: { is_active: (req.body as z.infer<typeof categoryStatusSchema>).isActive },
      });
      res.status(200).json(
        createSuccessResponse(
          { categoryId: String(updated.category_id), isActive: updated.is_active ?? true },
          'Puja category status updated',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);

// 2. Priests Directory Router (/api/v1/admin/priests)
export const adminPriestRoutes = Router();
adminPriestRoutes.use(authenticateAdmin, auditAdminWrites('poojas'));

adminPriestRoutes.get(
  '/',
  requirePermission('poojas.read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const where = search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { phone: { contains: search } },
              { city: { contains: search, mode: 'insensitive' as const } },
              { temple_affiliation: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : undefined;

      const rows = await prisma.priests.findMany({
        where,
        orderBy: { created_at: 'desc' },
      });
      const items = rows.map((p) => ({
        priestId: p.priest_id,
        fullName: p.name,
        mobileNo: p.phone ?? '—',
        email: p.email ?? null,
        qualification: p.qualification ?? null,
        templeAffiliation: p.temple_affiliation ?? null,
        city: p.city ?? null,
        experienceYears: p.experience_years ?? 0,
        totalPujasPerformed: p.total_pujas_performed ?? 0,
        rating: Number(p.rating ?? 5),
        isVerified: p.is_verified ?? true,
        isActive: p.is_active ?? true,
      }));
      res.status(200).json(
        createSuccessResponse({ items, total: items.length }, 'Priests directory retrieved', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }
);

adminPriestRoutes.post(
  '/',
  requirePermission('poojas.manage'),
  validate({ body: priestBodySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as z.infer<typeof priestBodySchema>;
      const created = await prisma.priests.create({
        data: {
          name: body.name.trim(),
          phone: body.phone ?? null,
          email: body.email ?? null,
          qualification: body.qualification ?? null,
          temple_affiliation: body.templeAffiliation ?? null,
          city: body.city ?? null,
          experience_years: body.experienceYears ?? 5,
          is_verified: body.isVerified ?? true,
          is_active: body.isActive ?? true,
        },
      });
      res.status(201).json(
        createSuccessResponse(
          {
            priestId: created.priest_id,
            fullName: created.name,
            mobileNo: created.phone ?? '—',
            isVerified: created.is_verified ?? true,
            isActive: created.is_active ?? true,
          },
          'Priest created',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);

adminPriestRoutes.put(
  '/:priestId',
  requirePermission('poojas.manage'),
  validate({ body: priestBodySchema.partial() }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const priestId = req.params.priestId as string;
      const existing = await prisma.priests.findUnique({ where: { priest_id: priestId } });
      if (!existing) throw new NotFoundError('Priest not found', 'PRIEST_NOT_FOUND');

      const body = req.body as Partial<z.infer<typeof priestBodySchema>>;
      const updated = await prisma.priests.update({
        where: { priest_id: priestId },
        data: {
          ...(body.name !== undefined ? { name: body.name.trim() } : {}),
          ...(body.phone !== undefined ? { phone: body.phone } : {}),
          ...(body.email !== undefined ? { email: body.email } : {}),
          ...(body.qualification !== undefined ? { qualification: body.qualification } : {}),
          ...(body.templeAffiliation !== undefined
            ? { temple_affiliation: body.templeAffiliation }
            : {}),
          ...(body.city !== undefined ? { city: body.city } : {}),
          ...(body.experienceYears !== undefined
            ? { experience_years: body.experienceYears }
            : {}),
          ...(body.isVerified !== undefined ? { is_verified: body.isVerified } : {}),
          ...(body.isActive !== undefined ? { is_active: body.isActive } : {}),
        },
      });
      res.status(200).json(
        createSuccessResponse(
          {
            priestId: updated.priest_id,
            fullName: updated.name,
            isVerified: updated.is_verified ?? true,
            isActive: updated.is_active ?? true,
          },
          'Priest updated',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);

adminPriestRoutes.patch(
  '/:priestId/status',
  requirePermission('poojas.manage'),
  validate({ body: priestStatusSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const priestId = req.params.priestId as string;
      const existing = await prisma.priests.findUnique({ where: { priest_id: priestId } });
      if (!existing) throw new NotFoundError('Priest not found', 'PRIEST_NOT_FOUND');

      const body = req.body as z.infer<typeof priestStatusSchema>;
      const updated = await prisma.priests.update({
        where: { priest_id: priestId },
        data: {
          ...(body.isActive !== undefined ? { is_active: body.isActive } : {}),
          ...(body.isVerified !== undefined ? { is_verified: body.isVerified } : {}),
        },
      });
      res.status(200).json(
        createSuccessResponse(
          {
            priestId: updated.priest_id,
            isActive: updated.is_active ?? true,
            isVerified: updated.is_verified ?? true,
          },
          'Priest status updated',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);
