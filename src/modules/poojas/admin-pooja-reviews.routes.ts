import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { authenticateAdmin, requirePermission } from '../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../common/middleware/admin-audit.middleware';
import { validate } from '../../common/middleware/validate';
import { createSuccessResponse } from '../../common/types/api-response';
import { BadRequestError, NotFoundError } from '../../common/errors/app-error';

const REVIEW_META_KEY = 'pooja_review_meta';

type ReviewMetaMap = Record<
  string,
  { adminReply?: string | null; moderationReason?: string | null }
>;

function maskCustomerName(name: string | null | undefined): string {
  const clean = (name || 'Devotee').trim();
  if (!clean) return 'Devotee';
  return clean
    .split(/\s+/)
    .map((part) => (part.length <= 1 ? part : `${part[0]}${'*'.repeat(Math.min(3, part.length - 1))}`))
    .join(' ');
}

function mapActionToStatus(action: 'APPROVE' | 'HIDE' | 'FLAG' | 'RESTORE'): string {
  if (action === 'APPROVE' || action === 'RESTORE') return 'APPROVED';
  if (action === 'HIDE') return 'HIDDEN';
  return 'FLAGGED';
}

function normalizeReviewStatus(raw: string | null | undefined): 'PENDING' | 'APPROVED' | 'HIDDEN' | 'FLAGGED' {
  const upper = String(raw || 'APPROVED').toUpperCase();
  if (upper === 'PENDING' || upper === 'APPROVED' || upper === 'HIDDEN' || upper === 'FLAGGED') {
    return upper;
  }
  return 'APPROVED';
}

async function getReviewMeta(): Promise<ReviewMetaMap> {
  const row = await prisma.platform_settings.findUnique({ where: { key: REVIEW_META_KEY } });
  const val = row?.value_json as ReviewMetaMap | null;
  return val && typeof val === 'object' ? val : {};
}

async function saveReviewMeta(meta: ReviewMetaMap, userId: bigint | number | null) {
  await prisma.platform_settings.upsert({
    where: { key: REVIEW_META_KEY },
    update: { value_json: meta as any, updated_by: userId, updated_at: new Date() },
    create: {
      key: REVIEW_META_KEY,
      value_json: meta as any,
      description: 'Admin replies and moderation reasons for pooja reviews',
      updated_by: userId,
    },
  });
}

const moderateSchema = z.object({
  action: z.enum(['APPROVE', 'HIDE', 'FLAG', 'RESTORE']),
  reason: z.string().max(500).optional(),
});

const replySchema = z.object({
  replyText: z.string().min(1).max(1000),
});

const bulkModerateSchema = z.object({
  reviewIds: z.array(z.string().uuid()).min(1),
  action: z.enum(['APPROVE', 'HIDE', 'RESTORE']),
  reason: z.string().max(500).optional(),
});

export const adminPoojaReviewRoutes = Router();
adminPoojaReviewRoutes.use(authenticateAdmin, auditAdminWrites('poojas'));

/**
 * GET /api/v1/admin/pooja-reviews
 */
adminPoojaReviewRoutes.get(
  '/',
  requirePermission('poojas.read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 30)));
      const poojaId = typeof req.query.poojaId === 'string' && req.query.poojaId ? req.query.poojaId : undefined;
      const ratingFilter = req.query.rating ? Number(req.query.rating) : undefined;
      const statusFilter = typeof req.query.status === 'string' && req.query.status ? req.query.status.toUpperCase() : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const sort = typeof req.query.sort === 'string' ? req.query.sort : 'newest';

      const where: any = {
        review_type: 'POOJA',
        ...(poojaId ? { pooja_id: poojaId } : {}),
        ...(ratingFilter ? { rating: ratingFilter } : {}),
        ...(statusFilter ? { review_status: statusFilter } : {}),
        ...(search
          ? {
              OR: [
                { review_text: { contains: search, mode: 'insensitive' } },
                { reviewer_name: { contains: search, mode: 'insensitive' } },
                { booking_id: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      };

      const orderBy =
        sort === 'highest'
          ? { rating: 'desc' as const }
          : sort === 'lowest'
            ? { rating: 'asc' as const }
            : { created_at: 'desc' as const };

      const [rows, total, allRatings, metaMap] = await Promise.all([
        prisma.common_reviews.findMany({
          where,
          orderBy,
          skip: (page - 1) * limit,
          take: limit,
          include: {
            poojas: {
              select: {
                pooja_id: true,
                title: true,
                primary_priest_id: true,
              },
            },
            users: {
              select: { full_name: true },
            },
          },
        }),
        prisma.common_reviews.count({ where }),
        prisma.common_reviews.groupBy({
          by: ['rating'],
          where: {
            review_type: 'POOJA',
            ...(poojaId ? { pooja_id: poojaId } : {}),
          },
          _count: { rating: true },
        }),
        getReviewMeta(),
      ]);

      const counts: Record<'5' | '4' | '3' | '2' | '1', number> = {
        '5': 0,
        '4': 0,
        '3': 0,
        '2': 0,
        '1': 0,
      };
      let ratingSum = 0;
      let ratingTotal = 0;
      for (const g of allRatings) {
        const key = String(Math.min(5, Math.max(1, g.rating))) as keyof typeof counts;
        counts[key] += g._count.rating;
        ratingSum += g.rating * g._count.rating;
        ratingTotal += g._count.rating;
      }

      const items = rows.map((r) => {
        const meta = metaMap[r.review_id] ?? {};
        return {
          reviewId: r.review_id,
          customerNameMasked: r.is_anonymous
            ? 'Anonymous Devotee'
            : maskCustomerName(r.reviewer_name || r.users?.full_name),
          rating: r.rating,
          reviewText: r.review_text ?? '',
          photos: [],
          poojaId: r.pooja_id ?? null,
          poojaTitle: r.poojas?.title ?? null,
          priestId: r.poojas?.primary_priest_id ?? null,
          priestName: null,
          bookingId: r.booking_id,
          status: normalizeReviewStatus(r.review_status),
          adminReply: meta.adminReply ?? null,
          moderationReason: meta.moderationReason ?? null,
          createdAt: r.created_at.toISOString(),
        };
      });

      res.status(200).json(
        createSuccessResponse(
          {
            items,
            total,
            summary: {
              average: ratingTotal > 0 ? Number((ratingSum / ratingTotal).toFixed(2)) : 0,
              total: ratingTotal,
              counts,
            },
          },
          'Pooja reviews retrieved successfully',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/v1/admin/pooja-reviews/:reviewId/moderate
 */
adminPoojaReviewRoutes.post(
  '/:reviewId/moderate',
  requirePermission('poojas.manage'),
  validate({ body: moderateSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const reviewId = String(req.params.reviewId);
      const body = req.body as z.infer<typeof moderateSchema>;
      if (body.action === 'HIDE' && !body.reason?.trim()) {
        throw new BadRequestError('A moderation reason is required to hide a review.', 'REASON_REQUIRED');
      }

      const existing = await prisma.common_reviews.findUnique({ where: { review_id: reviewId } });
      if (!existing) throw new NotFoundError('Review not found', 'REVIEW_NOT_FOUND');

      const nextStatus = mapActionToStatus(body.action);
      await prisma.common_reviews.update({
        where: { review_id: reviewId },
        data: { review_status: nextStatus, updated_at: new Date() },
      });

      if (body.reason !== undefined) {
        const meta = await getReviewMeta();
        meta[reviewId] = { ...meta[reviewId], moderationReason: body.reason.trim() || null };
        await saveReviewMeta(meta, req.user?.userId ?? null);
      }

      res.status(200).json(
        createSuccessResponse({ reviewId, status: nextStatus }, 'Review moderation updated', req.traceId)
      );
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/v1/admin/pooja-reviews/:reviewId/reply
 */
adminPoojaReviewRoutes.post(
  '/:reviewId/reply',
  requirePermission('poojas.manage'),
  validate({ body: replySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const reviewId = String(req.params.reviewId);
      const body = req.body as z.infer<typeof replySchema>;
      const existing = await prisma.common_reviews.findUnique({ where: { review_id: reviewId } });
      if (!existing) throw new NotFoundError('Review not found', 'REVIEW_NOT_FOUND');

      const meta = await getReviewMeta();
      meta[reviewId] = { ...meta[reviewId], adminReply: body.replyText.trim() };
      await saveReviewMeta(meta, req.user?.userId ?? null);

      res.status(200).json(
        createSuccessResponse(
          { reviewId, adminReply: body.replyText.trim() },
          'Admin reply saved',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/v1/admin/pooja-reviews/bulk-moderate
 */
adminPoojaReviewRoutes.post(
  '/bulk-moderate',
  requirePermission('poojas.manage'),
  validate({ body: bulkModerateSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as z.infer<typeof bulkModerateSchema>;
      const nextStatus = mapActionToStatus(body.action);
      await prisma.common_reviews.updateMany({
        where: { review_id: { in: body.reviewIds } },
        data: { review_status: nextStatus, updated_at: new Date() },
      });

      res.status(200).json(
        createSuccessResponse(
          { count: body.reviewIds.length, status: nextStatus },
          'Bulk review moderation applied',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);
