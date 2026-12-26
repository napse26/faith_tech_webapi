import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { authenticateAdmin, requirePermission } from '../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../common/middleware/admin-audit.middleware';
import { validate } from '../../common/middleware/validate';
import { createSuccessResponse } from '../../common/types/api-response';
import { BadRequestError, ConflictError, NotFoundError } from '../../common/errors/app-error';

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

adminPoojaCategoryRoutes.delete(
  '/:categoryId',
  requirePermission('poojas.manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const categoryId = parseInt(req.params.categoryId as string, 10);
      const existing = await prisma.pooja_categories.findUnique({
        where: { category_id: categoryId },
        include: { _count: { select: { poojas: true } } },
      });
      if (!existing) throw new NotFoundError('Puja category not found', 'CATEGORY_NOT_FOUND');

      if (existing._count.poojas > 0) {
        throw new BadRequestError(
          `Cannot delete category "${existing.name}" because ${existing._count.poojas} pooja(s) belong to it.`,
          'CATEGORY_IN_USE'
        );
      }

      await prisma.pooja_categories.delete({ where: { category_id: categoryId } });
      res.status(200).json(
        createSuccessResponse(
          { categoryId: String(categoryId), deleted: true },
          'Puja category deleted',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);

const priestMakeAstrologerSchema = z.object({
  mode: z.enum(['DIRECT_LIVE', 'INVITE_POST_SELECTION']).default('DIRECT_LIVE'),
  mobileNumber: z.string().min(10).max(20).optional(),
  chatRate: z.number().min(0).optional(),
  callRate: z.number().min(0).optional(),
  videoRate: z.number().min(0).optional(),
  commissionPercentage: z.number().min(0).max(100).optional(),
});

// 2. Priests Directory Router (/api/v1/admin/priests)
export const adminPriestRoutes = Router();
adminPriestRoutes.use(authenticateAdmin, auditAdminWrites('poojas'));

adminPriestRoutes.get(
  '/',
  requirePermission('poojas.read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const filter =
        typeof req.query.filter === 'string' ? req.query.filter.trim().toUpperCase() : 'ALL';

      const andConditions: any[] = [];
      if (search) {
        andConditions.push({
          OR: [
            { name: { contains: search, mode: 'insensitive' as const } },
            { phone: { contains: search } },
            { city: { contains: search, mode: 'insensitive' as const } },
            { temple_affiliation: { contains: search, mode: 'insensitive' as const } },
          ],
        });
      }
      if (filter === 'ACTIVE') andConditions.push({ is_active: true });
      else if (filter === 'INACTIVE') andConditions.push({ is_active: false });
      else if (filter === 'DUAL_ROLE') andConditions.push({ astrologer_id: { not: null } });
      else if (filter === 'PRIEST_ONLY') andConditions.push({ astrologer_id: null });

      const where = andConditions.length > 0 ? { AND: andConditions } : undefined;

      const [rows, allPriests] = await Promise.all([
        prisma.priests.findMany({
          where,
          orderBy: { created_at: 'desc' },
        }),
        prisma.priests.findMany({
          select: { is_active: true, astrologer_id: true },
        }),
      ]);

      const counts = {
        ALL: allPriests.length,
        ACTIVE: allPriests.filter((p) => p.is_active !== false).length,
        INACTIVE: allPriests.filter((p) => p.is_active === false).length,
        DUAL_ROLE: allPriests.filter((p) => p.astrologer_id !== null).length,
        PRIEST_ONLY: allPriests.filter((p) => p.astrologer_id === null).length,
      };

      const items = rows.map((p) => ({
        priestId: p.priest_id,
        userId: p.user_id ? String(p.user_id) : null,
        astrologerId: p.astrologer_id ? String(p.astrologer_id) : null,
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
        createSuccessResponse(
          { items, counts, total: items.length },
          'Priests directory retrieved',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);

adminPriestRoutes.get(
  '/:priestId',
  requirePermission('poojas.read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const priestId = req.params.priestId as string;
      const priest = await prisma.priests.findUnique({
        where: { priest_id: priestId },
        include: {
          poojas: {
            select: { pooja_id: true, title: true },
            take: 25,
          },
          pooja_bookings: {
            select: {
              booking_id: true,
              booking_number: true,
              status: true,
              scheduled_date: true,
              poojas: { select: { title: true } },
            },
            orderBy: { created_at: 'desc' },
            take: 20,
          },
        },
      });
      if (!priest) throw new NotFoundError('Priest not found', 'PRIEST_NOT_FOUND');

      let linkedAstrologer: {
        astrologerId: string;
        displayName: string;
        onboardingStatus: string;
        goLiveApproved: boolean;
        isOnline: boolean;
      } | null = null;

      if (priest.astrologer_id || priest.user_id) {
        const astro = await prisma.astrologers.findFirst({
          where: priest.astrologer_id
            ? { astrologer_id: priest.astrologer_id }
            : { user_id: priest.user_id! },
          select: {
            astrologer_id: true,
            display_name: true,
            onboarding_status: true,
            go_live_approved: true,
            is_online: true,
          },
        });
        if (astro) {
          linkedAstrologer = {
            astrologerId: String(astro.astrologer_id),
            displayName: astro.display_name,
            onboardingStatus: astro.onboarding_status ?? 'DRAFT',
            goLiveApproved: Boolean(astro.go_live_approved),
            isOnline: Boolean(astro.is_online),
          };
        }
      }

      res.status(200).json(
        createSuccessResponse(
          {
            priestId: priest.priest_id,
            userId: priest.user_id ? String(priest.user_id) : null,
            astrologerId: priest.astrologer_id ? String(priest.astrologer_id) : null,
            linkedAstrologer,
            fullName: priest.name,
            mobileNo: priest.phone ?? '—',
            email: priest.email ?? null,
            qualification: priest.qualification ?? null,
            templeAffiliation: priest.temple_affiliation ?? null,
            city: priest.city ?? null,
            experienceYears: priest.experience_years ?? 0,
            totalPujasPerformed: priest.total_pujas_performed ?? 0,
            rating: Number(priest.rating ?? 5),
            reviewCount: 0,
            isVerified: priest.is_verified ?? true,
            isActive: priest.is_active ?? true,
            assignedPoojas: priest.poojas.map((po) => ({
              poojaId: String(po.pooja_id),
              title: po.title,
            })),
            recentBookings: priest.pooja_bookings.map((b) => ({
              bookingId: b.booking_id,
              bookingNumber: b.booking_number,
              poojaName: b.poojas?.title ?? 'Pooja',
              status: b.status ?? 'PENDING',
              scheduledAt: b.scheduled_date ? b.scheduled_date.toISOString() : null,
            })),
          },
          'Priest profile retrieved',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);

adminPriestRoutes.post(
  '/:priestId/make-astrologer',
  requirePermission('poojas.manage'),
  validate({ body: priestMakeAstrologerSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const priestId = req.params.priestId as string;
      const priest = await prisma.priests.findUnique({ where: { priest_id: priestId } });
      if (!priest) throw new NotFoundError('Priest not found', 'PRIEST_NOT_FOUND');

      const body = req.body as z.infer<typeof priestMakeAstrologerSchema>;
      const phoneInput = body.mobileNumber?.trim() || priest.phone?.trim();
      if (!phoneInput) {
        throw new BadRequestError(
          'A valid mobile number is required to enable this priest as an astrologer',
          'MOBILE_REQUIRED'
        );
      }

      const rawDigits = phoneInput.replace(/\D/g, '');
      if (rawDigits.length < 10 || rawDigits.length > 15) {
        throw new BadRequestError('Enter a valid 10 to 15 digit mobile number', 'INVALID_MOBILE');
      }
      const e164 = phoneInput.startsWith('+')
        ? `+${rawDigits}`
        : rawDigits.length === 10
          ? `+91${rawDigits}`
          : `+${rawDigits}`;
      const candidates = Array.from(new Set([e164, rawDigits, rawDigits.slice(-10)]));

      const isDirectLive = body.mode === 'DIRECT_LIVE';
      const now = new Date();
      const adminUserId = req.user!.userId;

      const result = await prisma.$transaction(async (tx) => {
        let user = priest.user_id
          ? await tx.users.findUnique({
              where: { user_id: priest.user_id },
              include: { astrologers_astrologers_user_idTousers: true },
            })
          : await tx.users.findFirst({
              where: { mobile_no: { in: candidates } },
              include: { astrologers_astrologers_user_idTousers: true },
            });

        if (!user) {
          user = await tx.users.create({
            data: {
              mobile_no: e164,
              email: priest.email ?? null,
              full_name: priest.name,
              status: 'ACTIVE',
              is_mobile_verified: true,
            },
            include: { astrologers_astrologers_user_idTousers: true },
          });
        }

        const existingRole = await tx.user_roles.findFirst({
          where: { user_id: user.user_id, role_id: 2 },
        });
        if (!existingRole) {
          await tx.user_roles.create({
            data: { user_id: user.user_id, role_id: 2 },
          });
        }

        let astro = user.astrologers_astrologers_user_idTousers;
        if (astro && priest.astrologer_id && astro.astrologer_id !== priest.astrologer_id) {
          throw new ConflictError(
            'This mobile number is already linked to another astrologer profile',
            'ASTROLOGER_CONFLICT'
          );
        }

        if (!astro) {
          const tokenSuffix = Math.random().toString(36).substring(2, 8).toUpperCase();
          astro = await tx.astrologers.create({
            data: {
              user_id: user.user_id,
              display_name: priest.name,
              legal_name: priest.name,
              city: priest.city ?? null,
              experience_years: priest.experience_years ?? 5,
              qualification: priest.qualification ?? 'Vedic Acharya',
              profile_image: priest.avatar_url ?? null,
              chat_rate: body.chatRate ?? 0,
              call_rate: body.callRate ?? 0,
              video_rate: body.videoRate ?? 0,
              commission_percentage: body.commissionPercentage ?? null,
              onboarding_status: 'SELECTED',
              is_verified: true,
              verification_date: now,
              submitted_at: now,
              reviewed_at: now,
              reviewed_by: adminUserId,
              application_token: `PRS-${tokenSuffix}`,
              draft_step: 5,
              live_welcome_acknowledged: isDirectLive,
              go_live_approved: isDirectLive,
              go_live_approved_at: isDirectLive ? now : null,
              admin_notes: 'Enabled as Astrologer from Priest Directory',
              created_on: now,
              updated_on: now,
            },
          });

          await tx.astrologer_status_history.create({
            data: {
              astrologer_id: astro.astrologer_id,
              from_status: null,
              to_status: 'SELECTED',
              actor_id: adminUserId,
              actor_role: 'ADMIN',
              reason: isDirectLive
                ? 'Enabled from Priest Directory and approved for Go-Live'
                : 'Enabled from Priest Directory; awaiting KYC & rates setup',
            },
          });
        }

        await tx.priests.update({
          where: { priest_id: priestId },
          data: {
            user_id: user.user_id,
            astrologer_id: astro.astrologer_id,
            ...(priest.phone ? {} : { phone: e164 }),
          },
        });

        return { astro, user };
      });

      res.status(200).json(
        createSuccessResponse(
          {
            priestId,
            astrologerId: String(result.astro.astrologer_id),
            displayName: result.astro.display_name,
            goLiveApproved: Boolean(result.astro.go_live_approved),
            message: isDirectLive
              ? 'Priest enabled as Astrologer and approved for Go-Live'
              : 'Priest enabled as Astrologer; awaiting KYC & rates setup',
          },
          'Priest enabled as Astrologer',
          req.traceId
        )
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
