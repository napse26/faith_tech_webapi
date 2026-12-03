"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.reviewService = exports.ReviewService = void 0;
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const cache_1 = require("../../common/utils/cache");
class ReviewService {
    /**
     * Submit a review for a completed booking (Astrologer or Pooja).
     * Enforces one review per booking; updates if already exists.
     */
    async submitReview(userId, input) {
        // 1. Fetch user to derive default reviewer_name & reviewer_city if not supplied
        const [user, customerDetail] = await Promise.all([
            database_1.prisma.users.findUnique({ where: { user_id: userId } }),
            database_1.prisma.customer_details.findFirst({ where: { user_id: userId } })
        ]);
        const reviewerName = input.reviewer_name?.trim() || user?.full_name || 'Devotee';
        const reviewerCity = input.reviewer_city?.trim() || customerDetail?.place_of_birth || null;
        const isAnonymous = input.is_anonymous ?? false;
        let astroId = null;
        let serviceIdStr = null;
        let poojaIdStr = null;
        // 2. Validate entity & booking ownership according to review_type
        if (input.review_type === 'ASTROLOGER') {
            astroId = BigInt(input.astrologer_id);
            serviceIdStr = String(input.service_id);
            const astro = await database_1.prisma.astrologers.findUnique({
                where: { astrologer_id: astroId }
            });
            if (!astro) {
                throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
            }
            // Check booking validation if existing booking record found in DB
            let consultationSession = null;
            if (/^\d+$/.test(input.booking_id)) {
                consultationSession = await database_1.prisma.user_consultation_sessions_detail.findFirst({
                    where: { session_id: BigInt(input.booking_id) }
                });
            }
            if (consultationSession && consultationSession.user_id !== userId) {
                throw new app_error_1.ForbiddenError('You can only review your own consultation booking', 'BOOKING_USER_MISMATCH');
            }
        }
        else if (input.review_type === 'POOJA') {
            poojaIdStr = input.pooja_id;
            const pooja = await database_1.prisma.poojas.findUnique({
                where: { pooja_id: poojaIdStr }
            });
            if (!pooja) {
                throw new app_error_1.NotFoundError('Pooja not found', 'POOJA_NOT_FOUND');
            }
            // Check pooja booking validation if existing booking record found in DB
            const isBookingUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.booking_id);
            const poojaBooking = await database_1.prisma.pooja_bookings.findFirst({
                where: isBookingUuid
                    ? { OR: [{ booking_id: input.booking_id }, { booking_number: input.booking_id }] }
                    : { booking_number: input.booking_id }
            });
            if (poojaBooking && poojaBooking.user_id !== userId) {
                throw new app_error_1.ForbiddenError('You can only review your own pooja booking', 'BOOKING_USER_MISMATCH');
            }
        }
        // 3. Upsert or update review enforcing one review per booking
        const now = new Date();
        const existing = await database_1.prisma.common_reviews.findUnique({
            where: {
                review_type_booking_id: {
                    review_type: input.review_type,
                    booking_id: input.booking_id
                }
            }
        });
        let review;
        if (existing) {
            if (existing.customer_id !== userId) {
                throw new app_error_1.ForbiddenError('You do not own this review', 'REVIEW_OWNERSHIP_ERROR');
            }
            review = await database_1.prisma.common_reviews.update({
                where: { review_id: existing.review_id },
                data: {
                    rating: input.rating,
                    review_text: input.review_text?.trim() || null,
                    reviewer_name: reviewerName,
                    reviewer_city: reviewerCity,
                    is_anonymous: isAnonymous,
                    review_status: 'APPROVED',
                    updated_at: now
                }
            });
        }
        else {
            review = await database_1.prisma.common_reviews.create({
                data: {
                    customer_id: userId,
                    review_type: input.review_type,
                    astrologer_id: astroId,
                    service_id: serviceIdStr,
                    pooja_id: poojaIdStr,
                    booking_id: input.booking_id,
                    rating: input.rating,
                    review_text: input.review_text?.trim() || null,
                    reviewer_name: reviewerName,
                    reviewer_city: reviewerCity,
                    is_anonymous: isAnonymous,
                    is_verified_purchase: true,
                    review_status: 'APPROVED',
                    created_at: now,
                    updated_at: now
                }
            });
        }
        // 4. Update parent aggregate rating & invalidate review/entity caches
        if (astroId) {
            await Promise.all([
                this.updateAstrologerRating(astroId),
                cache_1.appCache.invalidatePrefix(`reviews:astro:${astroId.toString()}:`),
                cache_1.appCache.invalidatePrefix('astrologers:public:')
            ]);
        }
        else if (poojaIdStr) {
            await Promise.all([
                this.updatePoojaRating(poojaIdStr),
                cache_1.appCache.invalidatePrefix('reviews:pooja:'),
                cache_1.appCache.invalidatePrefix('poojas:public:')
            ]);
        }
        // 5. Construct response object matching Section 3.3
        const responseData = {
            review_id: review.review_id,
            review_type: review.review_type,
            booking_id: review.booking_id,
            rating: review.rating,
            review_text: review.review_text,
            reviewer_name: review.reviewer_name,
            reviewer_city: review.reviewer_city,
            is_anonymous: review.is_anonymous,
            review_status: review.review_status,
            created_at: review.created_at.toISOString()
        };
        if (review.review_type === 'ASTROLOGER') {
            responseData.astrologer_id = review.astrologer_id?.toString();
            responseData.service_id = review.service_id || undefined;
        }
        else if (review.review_type === 'POOJA') {
            responseData.pooja_id = review.pooja_id || undefined;
        }
        return responseData;
    }
    /**
     * Retrieve reviews for an astrologer, with optional service_id filtering.
     * Optimized: uses SQL GROUP BY aggregation + parallel queries + short-TTL cache.
     */
    async getAstrologerReviews(astrologerId, serviceId, page = 1, limit = 10) {
        const safePage = Math.max(1, page);
        const safeLimit = Math.max(1, Math.min(100, limit));
        const cacheKey = `reviews:astro:${astrologerId.toString()}:${serviceId || 'all'}:p${safePage}:l${safeLimit}`;
        return cache_1.appCache.getOrSet(cacheKey, 30, async () => {
            const whereClause = {
                review_type: 'ASTROLOGER',
                astrologer_id: astrologerId,
                review_status: 'APPROVED'
            };
            if (serviceId) {
                whereClause.service_id = serviceId;
            }
            const skip = (safePage - 1) * safeLimit;
            const [astro, groupedRatings, items] = await Promise.all([
                database_1.prisma.astrologers.findUnique({
                    where: { astrologer_id: astrologerId },
                    select: { astrologer_id: true, avg_rating: true }
                }),
                database_1.prisma.common_reviews.groupBy({
                    by: ['rating'],
                    where: whereClause,
                    _count: { rating: true }
                }),
                database_1.prisma.common_reviews.findMany({
                    where: whereClause,
                    orderBy: { created_at: 'desc' },
                    skip,
                    take: safeLimit,
                    select: {
                        review_id: true,
                        rating: true,
                        review_text: true,
                        reviewer_name: true,
                        reviewer_city: true,
                        is_anonymous: true,
                        service_id: true,
                        is_verified_purchase: true,
                        created_at: true
                    }
                })
            ]);
            if (!astro) {
                throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
            }
            const ratingSummary = { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 };
            let total = 0;
            let sum = 0;
            for (const bucket of groupedRatings) {
                const count = bucket._count.rating;
                total += count;
                sum += bucket.rating * count;
                const key = String(bucket.rating);
                if (key in ratingSummary) {
                    ratingSummary[key] = count;
                }
            }
            const avgRating = total > 0 ? Number((sum / total).toFixed(2)) : Number(astro.avg_rating ?? 5.0);
            const reviews = items.map((r) => {
                let serviceName = 'Astrology Consultation';
                if (r.service_id === '1' || r.service_id?.toLowerCase().includes('call')) {
                    serviceName = 'Audio Call Consultation';
                }
                else if (r.service_id === '2' || r.service_id?.toLowerCase().includes('video')) {
                    serviceName = 'Video Call Consultation';
                }
                else if (r.service_id === '3' || r.service_id?.toLowerCase().includes('chat')) {
                    serviceName = 'Chat Consultation';
                }
                return {
                    review_id: r.review_id,
                    rating: r.rating,
                    review_text: r.review_text,
                    reviewer_name: r.is_anonymous ? 'Anonymous Devotee' : (r.reviewer_name || 'Devotee'),
                    reviewer_city: r.is_anonymous ? null : r.reviewer_city,
                    is_anonymous: r.is_anonymous,
                    service_name: serviceName,
                    is_verified_purchase: r.is_verified_purchase,
                    created_at: r.created_at.toISOString()
                };
            });
            return {
                entity_type: 'ASTROLOGER',
                entity_id: astrologerId.toString(),
                service_id: serviceId || null,
                average_rating: avgRating,
                total_reviews: total,
                rating_summary: ratingSummary,
                reviews,
                pagination: {
                    total,
                    page: safePage,
                    limit: safeLimit,
                    total_pages: Math.ceil(total / safeLimit) || 1
                }
            };
        });
    }
    /**
     * Retrieve reviews for a pooja.
     * Optimized: SQL GROUP BY aggregation + lean select + parallel queries + short-TTL cache.
     */
    async getPoojaReviews(poojaIdOrSlug, page = 1, limit = 10) {
        const safePage = Math.max(1, page);
        const safeLimit = Math.max(1, Math.min(100, limit));
        const cacheKey = `reviews:pooja:${poojaIdOrSlug}:p${safePage}:l${safeLimit}`;
        return cache_1.appCache.getOrSet(cacheKey, 30, async () => {
            const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(poojaIdOrSlug);
            const pooja = await database_1.prisma.poojas.findFirst({
                where: isUuid ? { pooja_id: poojaIdOrSlug } : { slug: poojaIdOrSlug },
                select: { pooja_id: true, rating: true }
            });
            if (!pooja) {
                throw new app_error_1.NotFoundError('Pooja not found', 'POOJA_NOT_FOUND');
            }
            const skip = (safePage - 1) * safeLimit;
            const whereClause = {
                review_type: 'POOJA',
                pooja_id: pooja.pooja_id,
                review_status: 'APPROVED'
            };
            const [groupedRatings, items] = await Promise.all([
                database_1.prisma.common_reviews.groupBy({
                    by: ['rating'],
                    where: whereClause,
                    _count: { rating: true }
                }),
                database_1.prisma.common_reviews.findMany({
                    where: whereClause,
                    orderBy: { created_at: 'desc' },
                    skip,
                    take: safeLimit,
                    select: {
                        review_id: true,
                        rating: true,
                        review_text: true,
                        reviewer_name: true,
                        reviewer_city: true,
                        is_anonymous: true,
                        is_verified_purchase: true,
                        created_at: true
                    }
                })
            ]);
            const ratingSummary = { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 };
            let total = 0;
            let sum = 0;
            for (const bucket of groupedRatings) {
                const count = bucket._count.rating;
                total += count;
                sum += bucket.rating * count;
                const key = String(bucket.rating);
                if (key in ratingSummary) {
                    ratingSummary[key] = count;
                }
            }
            const avgRating = total > 0 ? Number((sum / total).toFixed(2)) : Number(pooja.rating ?? 4.9);
            const reviews = items.map((r) => ({
                review_id: r.review_id,
                rating: r.rating,
                review_text: r.review_text,
                reviewer_name: r.is_anonymous ? 'Anonymous Devotee' : (r.reviewer_name || 'Devotee'),
                reviewer_city: r.is_anonymous ? null : r.reviewer_city,
                is_anonymous: r.is_anonymous,
                service_name: null,
                is_verified_purchase: r.is_verified_purchase,
                created_at: r.created_at.toISOString()
            }));
            return {
                entity_type: 'POOJA',
                entity_id: pooja.pooja_id,
                service_id: null,
                average_rating: avgRating,
                total_reviews: total,
                rating_summary: ratingSummary,
                reviews,
                pagination: {
                    total,
                    page: safePage,
                    limit: safeLimit,
                    total_pages: Math.ceil(total / safeLimit) || 1
                }
            };
        });
    }
    async updateAstrologerRating(astrologerId) {
        const agg = await database_1.prisma.common_reviews.aggregate({
            where: { astrologer_id: astrologerId, review_type: 'ASTROLOGER', review_status: 'APPROVED' },
            _avg: { rating: true },
            _count: { rating: true }
        });
        if (agg._count.rating > 0 && agg._avg.rating !== null) {
            await database_1.prisma.astrologers.update({
                where: { astrologer_id: astrologerId },
                data: {
                    avg_rating: Number(agg._avg.rating.toFixed(2)),
                    total_reviews: agg._count.rating
                }
            });
        }
    }
    async updatePoojaRating(poojaId) {
        const agg = await database_1.prisma.common_reviews.aggregate({
            where: { pooja_id: poojaId, review_type: 'POOJA', review_status: 'APPROVED' },
            _avg: { rating: true },
            _count: { rating: true }
        });
        if (agg._count.rating > 0 && agg._avg.rating !== null) {
            await database_1.prisma.poojas.update({
                where: { pooja_id: poojaId },
                data: {
                    rating: Number(agg._avg.rating.toFixed(2)),
                    total_reviews: agg._count.rating
                }
            });
        }
    }
}
exports.ReviewService = ReviewService;
exports.reviewService = new ReviewService();
