"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminPoojaReviewRoutes = void 0;
const express_1 = require("express");
const zod_1 = require("zod");
const database_1 = require("../../config/database");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const admin_audit_middleware_1 = require("../../common/middleware/admin-audit.middleware");
const validate_1 = require("../../common/middleware/validate");
const api_response_1 = require("../../common/types/api-response");
const app_error_1 = require("../../common/errors/app-error");
const REVIEW_META_KEY = 'pooja_review_meta';
function maskCustomerName(name) {
    const clean = (name || 'Devotee').trim();
    if (!clean)
        return 'Devotee';
    return clean
        .split(/\s+/)
        .map((part) => (part.length <= 1 ? part : `${part[0]}${'*'.repeat(Math.min(3, part.length - 1))}`))
        .join(' ');
}
function mapActionToStatus(action) {
    if (action === 'APPROVE' || action === 'RESTORE')
        return 'APPROVED';
    if (action === 'HIDE')
        return 'HIDDEN';
    return 'FLAGGED';
}
function normalizeReviewStatus(raw) {
    const upper = String(raw || 'APPROVED').toUpperCase();
    if (upper === 'PENDING' || upper === 'APPROVED' || upper === 'HIDDEN' || upper === 'FLAGGED') {
        return upper;
    }
    return 'APPROVED';
}
async function getReviewMeta() {
    const row = await database_1.prisma.platform_settings.findUnique({ where: { key: REVIEW_META_KEY } });
    const val = row?.value_json;
    return val && typeof val === 'object' ? val : {};
}
async function saveReviewMeta(meta, userId) {
    await database_1.prisma.platform_settings.upsert({
        where: { key: REVIEW_META_KEY },
        update: { value_json: meta, updated_by: userId, updated_at: new Date() },
        create: {
            key: REVIEW_META_KEY,
            value_json: meta,
            description: 'Admin replies and moderation reasons for pooja reviews',
            updated_by: userId,
        },
    });
}
const moderateSchema = zod_1.z.object({
    action: zod_1.z.enum(['APPROVE', 'HIDE', 'FLAG', 'RESTORE']),
    reason: zod_1.z.string().max(500).optional(),
});
const replySchema = zod_1.z.object({
    replyText: zod_1.z.string().min(1).max(1000),
});
const bulkModerateSchema = zod_1.z.object({
    reviewIds: zod_1.z.array(zod_1.z.string().uuid()).min(1),
    action: zod_1.z.enum(['APPROVE', 'HIDE', 'RESTORE']),
    reason: zod_1.z.string().max(500).optional(),
});
exports.adminPoojaReviewRoutes = (0, express_1.Router)();
exports.adminPoojaReviewRoutes.use(auth_middleware_1.authenticateAdmin, (0, admin_audit_middleware_1.auditAdminWrites)('poojas'));
/**
 * GET /api/v1/admin/pooja-reviews
 */
exports.adminPoojaReviewRoutes.get('/', (0, auth_middleware_1.requirePermission)('poojas.read'), async (req, res, next) => {
    try {
        const page = Math.max(1, Number(req.query.page ?? 1));
        const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 30)));
        const poojaId = typeof req.query.poojaId === 'string' && req.query.poojaId ? req.query.poojaId : undefined;
        const ratingFilter = req.query.rating ? Number(req.query.rating) : undefined;
        const statusFilter = typeof req.query.status === 'string' && req.query.status ? req.query.status.toUpperCase() : undefined;
        const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
        const sort = typeof req.query.sort === 'string' ? req.query.sort : 'newest';
        const where = {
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
        const orderBy = sort === 'highest'
            ? { rating: 'desc' }
            : sort === 'lowest'
                ? { rating: 'asc' }
                : { created_at: 'desc' };
        const [rows, total, allRatings, metaMap] = await Promise.all([
            database_1.prisma.common_reviews.findMany({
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
            database_1.prisma.common_reviews.count({ where }),
            database_1.prisma.common_reviews.groupBy({
                by: ['rating'],
                where: {
                    review_type: 'POOJA',
                    ...(poojaId ? { pooja_id: poojaId } : {}),
                },
                _count: { rating: true },
            }),
            getReviewMeta(),
        ]);
        const counts = {
            '5': 0,
            '4': 0,
            '3': 0,
            '2': 0,
            '1': 0,
        };
        let ratingSum = 0;
        let ratingTotal = 0;
        for (const g of allRatings) {
            const key = String(Math.min(5, Math.max(1, g.rating)));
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
        res.status(200).json((0, api_response_1.createSuccessResponse)({
            items,
            total,
            summary: {
                average: ratingTotal > 0 ? Number((ratingSum / ratingTotal).toFixed(2)) : 0,
                total: ratingTotal,
                counts,
            },
        }, 'Pooja reviews retrieved successfully', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
/**
 * POST /api/v1/admin/pooja-reviews/:reviewId/moderate
 */
exports.adminPoojaReviewRoutes.post('/:reviewId/moderate', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: moderateSchema }), async (req, res, next) => {
    try {
        const reviewId = String(req.params.reviewId);
        const body = req.body;
        if (body.action === 'HIDE' && !body.reason?.trim()) {
            throw new app_error_1.BadRequestError('A moderation reason is required to hide a review.', 'REASON_REQUIRED');
        }
        const existing = await database_1.prisma.common_reviews.findUnique({ where: { review_id: reviewId } });
        if (!existing)
            throw new app_error_1.NotFoundError('Review not found', 'REVIEW_NOT_FOUND');
        const nextStatus = mapActionToStatus(body.action);
        await database_1.prisma.common_reviews.update({
            where: { review_id: reviewId },
            data: { review_status: nextStatus, updated_at: new Date() },
        });
        if (body.reason !== undefined) {
            const meta = await getReviewMeta();
            meta[reviewId] = { ...meta[reviewId], moderationReason: body.reason.trim() || null };
            await saveReviewMeta(meta, req.user?.userId ?? null);
        }
        res.status(200).json((0, api_response_1.createSuccessResponse)({ reviewId, status: nextStatus }, 'Review moderation updated', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
/**
 * POST /api/v1/admin/pooja-reviews/:reviewId/reply
 */
exports.adminPoojaReviewRoutes.post('/:reviewId/reply', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: replySchema }), async (req, res, next) => {
    try {
        const reviewId = String(req.params.reviewId);
        const body = req.body;
        const existing = await database_1.prisma.common_reviews.findUnique({ where: { review_id: reviewId } });
        if (!existing)
            throw new app_error_1.NotFoundError('Review not found', 'REVIEW_NOT_FOUND');
        const meta = await getReviewMeta();
        meta[reviewId] = { ...meta[reviewId], adminReply: body.replyText.trim() };
        await saveReviewMeta(meta, req.user?.userId ?? null);
        res.status(200).json((0, api_response_1.createSuccessResponse)({ reviewId, adminReply: body.replyText.trim() }, 'Admin reply saved', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
/**
 * POST /api/v1/admin/pooja-reviews/bulk-moderate
 */
exports.adminPoojaReviewRoutes.post('/bulk-moderate', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: bulkModerateSchema }), async (req, res, next) => {
    try {
        const body = req.body;
        const nextStatus = mapActionToStatus(body.action);
        await database_1.prisma.common_reviews.updateMany({
            where: { review_id: { in: body.reviewIds } },
            data: { review_status: nextStatus, updated_at: new Date() },
        });
        res.status(200).json((0, api_response_1.createSuccessResponse)({ count: body.reviewIds.length, status: nextStatus }, 'Bulk review moderation applied', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
