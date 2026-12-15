"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.astrologerPricingService = exports.AstrologerPricingService = void 0;
const client_1 = require("@prisma/client");
const database_1 = require("../../../config/database");
const app_error_1 = require("../../../common/errors/app-error");
const pricing_calculator_service_1 = require("./pricing-calculator.service");
const pricing_events_1 = require("../sockets/pricing.events");
class AstrologerPricingService {
    /**
     * Resolves a service from service_master by canonical serviceType (e.g. CHAT, VOICE_CALL, VIDEO_CALL, LIVE_CONSULTATION).
     * Does not hardcode services — dynamically reads active rows from service_master.
     */
    async resolveServiceMaster(serviceTypeInput) {
        const normalized = pricing_calculator_service_1.pricingCalculatorService.normalizeServiceType(serviceTypeInput);
        const service = await database_1.prisma.service_master.findFirst({
            where: {
                service_code: normalized,
                status: 1
            }
        });
        if (!service) {
            throw new app_error_1.BadRequestError(`Unsupported or inactive serviceType '${serviceTypeInput}'. Check available services in service_master.`, 'INVALID_SERVICE_TYPE');
        }
        return {
            serviceMasterId: service.service_master_id,
            serviceType: service.service_code || normalized,
            serviceName: service.service_name,
            pricingUnit: service.pricing_unit || 'PER_MINUTE',
            minAllowedPrice: Number(service.min_allowed_price ?? 5),
            maxDiscountPercentage: Number(service.max_discount_percentage ?? 80)
        };
    }
    /**
     * Resolves approved astrologer from authenticated JWT userId.
     */
    async resolveAstrologerByUserId(userId) {
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId }
        });
        if (!astro) {
            throw new app_error_1.ForbiddenError('Authenticated user is not a registered astrologer', 'NOT_AN_ASTROLOGER');
        }
        if (astro.onboarding_status !== 'APPROVED' && astro.onboarding_status !== 'SELECTED') {
            throw new app_error_1.ForbiddenError('Only approved astrologers can manage service pricing', 'ASTROLOGER_NOT_APPROVED');
        }
        return astro;
    }
    /**
     * Ensures baseline approved service pricing rows exist for an astrologer from legacy rates if not yet created.
     */
    async ensureDefaultServicePricing(astrologerId) {
        const existing = await database_1.prisma.astrologer_service_pricing.findMany({
            where: { astrologer_id: astrologerId },
            include: { service_master: true },
            orderBy: { service_type: 'asc' }
        });
        if (existing.length > 0)
            return existing;
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId }
        });
        if (!astro)
            return [];
        const masters = await database_1.prisma.service_master.findMany({
            where: { service_code: { in: ['CHAT', 'VOICE_CALL', 'VIDEO_CALL'] }, status: 1 }
        });
        const masterMap = new Map(masters.map((m) => [m.service_code || '', m]));
        const defaults = [
            { type: 'CHAT', rate: Number(astro.chat_rate || 0) > 0 ? Number(astro.chat_rate) : 20 },
            { type: 'VOICE_CALL', rate: Number(astro.call_rate || 0) > 0 ? Number(astro.call_rate) : 25 },
            { type: 'VIDEO_CALL', rate: Number(astro.video_rate || 0) > 0 ? Number(astro.video_rate) : 40 }
        ];
        for (const def of defaults) {
            const m = masterMap.get(def.type);
            await database_1.prisma.astrologer_service_pricing.upsert({
                where: {
                    astrologer_id_service_type: {
                        astrologer_id: astrologerId,
                        service_type: def.type
                    }
                },
                create: {
                    astrologer_id: astrologerId,
                    service_master_id: m?.service_master_id ?? null,
                    service_type: def.type,
                    base_price: new client_1.Prisma.Decimal(def.rate),
                    offer_price: null,
                    discount_amount: new client_1.Prisma.Decimal(0),
                    discount_percentage: new client_1.Prisma.Decimal(0),
                    currency: 'INR',
                    pricing_unit: m?.pricing_unit || 'PER_MINUTE',
                    approval_status: 'APPROVED',
                    is_active: true
                },
                update: {}
            });
        }
        return database_1.prisma.astrologer_service_pricing.findMany({
            where: { astrologer_id: astrologerId },
            include: { service_master: true },
            orderBy: { service_type: 'asc' }
        });
    }
    /**
     * Synchronizes base prices when an astrologer updates base rates during onboarding / profile setup.
     * Preserves existing approved offers only if still <= new base price; otherwise clears stale offer.
     */
    async syncBaseRatesFromProfile(astrologerId, changedByUserId, rates) {
        const entries = [
            { serviceType: 'CHAT', rate: rates.chatRate },
            { serviceType: 'VOICE_CALL', rate: rates.callRate },
            { serviceType: 'VIDEO_CALL', rate: rates.videoRate }
        ];
        for (const entry of entries) {
            if (entry.rate === undefined || entry.rate <= 0)
                continue;
            const master = await database_1.prisma.service_master.findFirst({
                where: { service_code: entry.serviceType }
            });
            const existing = await database_1.prisma.astrologer_service_pricing.findUnique({
                where: {
                    astrologer_id_service_type: {
                        astrologer_id: astrologerId,
                        service_type: entry.serviceType
                    }
                }
            });
            const newBase = new client_1.Prisma.Decimal(entry.rate).toDecimalPlaces(2);
            const keepOffer = existing?.offer_price !== null &&
                existing?.offer_price !== undefined &&
                new client_1.Prisma.Decimal(existing.offer_price).lte(newBase);
            const newOffer = keepOffer ? existing.offer_price : null;
            let discAmt = new client_1.Prisma.Decimal(0);
            let discPct = new client_1.Prisma.Decimal(0);
            if (newOffer) {
                discAmt = newBase.minus(newOffer).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
                discPct = discAmt.div(newBase).mul(100).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
            }
            await database_1.prisma.astrologer_service_pricing.upsert({
                where: {
                    astrologer_id_service_type: {
                        astrologer_id: astrologerId,
                        service_type: entry.serviceType
                    }
                },
                create: {
                    astrologer_id: astrologerId,
                    service_master_id: master?.service_master_id ?? null,
                    service_type: entry.serviceType,
                    base_price: newBase,
                    offer_price: null,
                    discount_amount: new client_1.Prisma.Decimal(0),
                    discount_percentage: new client_1.Prisma.Decimal(0),
                    currency: 'INR',
                    pricing_unit: master?.pricing_unit || 'PER_MINUTE',
                    approval_status: 'APPROVED',
                    is_active: true
                },
                update: {
                    base_price: newBase,
                    offer_price: newOffer,
                    discount_amount: discAmt,
                    discount_percentage: discPct,
                    updated_at: new Date()
                }
            });
            await database_1.prisma.astrologer_pricing_history.create({
                data: {
                    astrologer_id: astrologerId,
                    service_master_id: master?.service_master_id ?? null,
                    service_type: entry.serviceType,
                    old_base_price: existing?.base_price ?? null,
                    new_base_price: newBase,
                    old_offer_price: existing?.offer_price ?? null,
                    new_offer_price: newOffer,
                    changed_by_user_id: changedByUserId,
                    action: 'BASE_PRICE_UPDATED',
                    remarks: 'Base service rate synchronized from astrologer pricing settings'
                }
            });
        }
    }
    // =========================================================================
    // 4. ASTROLOGER MAKER APIs
    // =========================================================================
    /**
     * API 1: GET /api/v1/astrologer/pricing
     * Returns current approved pricing for all services + any pending request info (visible to astrologer only).
     */
    async getAstrologerCurrentPricing(userId) {
        const astro = await this.resolveAstrologerByUserId(userId);
        const rows = await this.ensureDefaultServicePricing(astro.astrologer_id);
        const pendingRequests = await database_1.prisma.astrologer_pricing_requests.findMany({
            where: {
                astrologer_id: astro.astrologer_id,
                status: 'PENDING'
            }
        });
        const pendingByService = new Map(pendingRequests.map((r) => [r.service_type, r]));
        const now = new Date();
        return rows.map((row) => {
            const view = pricing_calculator_service_1.pricingCalculatorService.resolveCustomerServicePricing(row, now);
            const pending = pendingByService.get(row.service_type);
            return {
                id: row.id,
                ...view,
                approvalStatus: row.approval_status,
                activeRequestId: row.active_request_id,
                pendingRequest: pending
                    ? {
                        requestId: pending.id,
                        proposedOfferPrice: Number(pending.proposed_offer_price),
                        discountAmount: Number(pending.discount_amount),
                        discountPercentage: Number(pending.discount_percentage),
                        status: pending.status,
                        submittedAt: pending.submitted_at.toISOString(),
                        reason: pending.reason
                    }
                    : null
            };
        });
    }
    /**
     * API 2 & 3: POST /api/v1/astrologer/pricing/submit & PUT /api/v1/astrologer/pricing/:serviceType
     * Maker submits a new or revised offer price for a specific service.
     *
     * Rules:
     * - Never activates proposed pricing automatically.
     * - If an earlier PENDING request exists for the same (astrologer, serviceType):
     *   - In `supersedeExisting=true` mode (PUT update or revised submission), marks old PENDING as SUPERSEDED cleanly inside a row-locked transaction.
     *   - Existing approved active pricing remains untouched until Checker approves.
     */
    async submitOfferPrice(userId, dto, options = { supersedeExisting: true }) {
        const astro = await this.resolveAstrologerByUserId(userId);
        const service = await this.resolveServiceMaster(dto.serviceType);
        await this.ensureDefaultServicePricing(astro.astrologer_id);
        const now = new Date();
        const effectiveFrom = dto.effectiveFrom ? new Date(dto.effectiveFrom) : null;
        const effectiveUntil = dto.effectiveUntil ? new Date(dto.effectiveUntil) : null;
        const result = await database_1.prisma.$transaction(async (tx) => {
            // Acquire row-level lock on astrologer to serialize concurrent submissions for the same astrologer
            await tx.$queryRaw `SELECT astrologer_id FROM astrologers WHERE astrologer_id = ${astro.astrologer_id} FOR UPDATE`;
            // Fetch or initialize base price row for this service
            let activePricing = await tx.astrologer_service_pricing.findUnique({
                where: {
                    astrologer_id_service_type: {
                        astrologer_id: astro.astrologer_id,
                        service_type: service.serviceType
                    }
                }
            });
            if (!activePricing) {
                // Fallback base price from astrologer profile for LIVE_CONSULTATION / other catalog services
                const fallbackBase = service.serviceType === 'CHAT'
                    ? Number(astro.chat_rate || 20)
                    : service.serviceType === 'VOICE_CALL'
                        ? Number(astro.call_rate || 25)
                        : service.serviceType === 'VIDEO_CALL'
                            ? Number(astro.video_rate || 40)
                            : Number(astro.video_rate || astro.call_rate || 50);
                activePricing = await tx.astrologer_service_pricing.create({
                    data: {
                        astrologer_id: astro.astrologer_id,
                        service_master_id: service.serviceMasterId,
                        service_type: service.serviceType,
                        base_price: new client_1.Prisma.Decimal(fallbackBase > 0 ? fallbackBase : 50),
                        offer_price: null,
                        discount_amount: new client_1.Prisma.Decimal(0),
                        discount_percentage: new client_1.Prisma.Decimal(0),
                        currency: 'INR',
                        pricing_unit: service.pricingUnit,
                        approval_status: 'APPROVED',
                        is_active: true
                    }
                });
            }
            // Validate proposed offer price and compute exact Decimal discount metrics
            const metrics = pricing_calculator_service_1.pricingCalculatorService.calculateOfferMetrics(activePricing.base_price, dto.proposedOfferPrice, {
                minAllowedPrice: service.minAllowedPrice,
                maxDiscountPercentage: service.maxDiscountPercentage
            });
            // Handle existing PENDING request for this service (Versioning / Superseding)
            const existingPending = await tx.astrologer_pricing_requests.findFirst({
                where: {
                    astrologer_id: astro.astrologer_id,
                    service_type: service.serviceType,
                    status: 'PENDING'
                }
            });
            let supersededRequestId = null;
            if (existingPending) {
                if (!options.supersedeExisting) {
                    throw new app_error_1.ConflictError('An active pending pricing request already exists for this service', 'PRICING_REQUEST_PENDING');
                }
                await tx.astrologer_pricing_requests.update({
                    where: { id: existingPending.id },
                    data: {
                        status: 'SUPERSEDED',
                        updated_at: now
                    }
                });
                await tx.astrologer_pricing_history.create({
                    data: {
                        astrologer_id: astro.astrologer_id,
                        service_master_id: service.serviceMasterId,
                        service_type: service.serviceType,
                        old_base_price: activePricing.base_price,
                        new_base_price: activePricing.base_price,
                        old_offer_price: existingPending.proposed_offer_price,
                        new_offer_price: metrics.offerPrice,
                        request_id: existingPending.id,
                        changed_by_user_id: userId,
                        action: 'SUPERSEDED',
                        remarks: 'Superseded by a newer revised pricing proposal from astrologer'
                    }
                });
                supersededRequestId = existingPending.id;
            }
            // Create new PENDING request (activePricing is NOT modified!)
            const request = await tx.astrologer_pricing_requests.create({
                data: {
                    astrologer_id: astro.astrologer_id,
                    service_master_id: service.serviceMasterId,
                    service_type: service.serviceType,
                    current_base_price: metrics.basePrice,
                    current_offer_price: activePricing.offer_price,
                    proposed_offer_price: metrics.offerPrice,
                    discount_amount: metrics.discountAmount,
                    discount_percentage: metrics.discountPercentage,
                    currency: activePricing.currency || 'INR',
                    reason: dto.reason || null,
                    status: 'PENDING',
                    maker_user_id: userId,
                    submitted_at: now,
                    effective_from: effectiveFrom,
                    effective_until: effectiveUntil
                }
            });
            // Record submission audit log
            await tx.astrologer_pricing_history.create({
                data: {
                    astrologer_id: astro.astrologer_id,
                    service_master_id: service.serviceMasterId,
                    service_type: service.serviceType,
                    old_base_price: activePricing.base_price,
                    new_base_price: activePricing.base_price,
                    old_offer_price: activePricing.offer_price,
                    new_offer_price: metrics.offerPrice,
                    request_id: request.id,
                    changed_by_user_id: userId,
                    action: 'SUBMITTED',
                    remarks: dto.reason || 'Submitted service offer price for admin approval',
                    metadata: supersededRequestId ? { supersededRequestId } : client_1.Prisma.JsonNull
                }
            });
            return { request, supersededRequestId };
        });
        // Notify astrologer & admins via Socket.IO (NEVER broadcast pending prices to customers!)
        pricing_events_1.pricingEventsEmitter.emitPricingSubmitted({
            requestId: result.request.id,
            astrologerId: Number(astro.astrologer_id),
            astrologerName: astro.display_name,
            serviceType: result.request.service_type,
            currentBasePrice: Number(result.request.current_base_price),
            proposedOfferPrice: Number(result.request.proposed_offer_price),
            discountPercentage: Number(result.request.discount_percentage),
            reason: result.request.reason
        });
        return {
            requestId: result.request.id,
            astrologerId: Number(result.request.astrologer_id),
            serviceType: result.request.service_type,
            currentBasePrice: Number(result.request.current_base_price),
            currentOfferPrice: result.request.current_offer_price
                ? Number(result.request.current_offer_price)
                : null,
            proposedOfferPrice: Number(result.request.proposed_offer_price),
            discountAmount: Number(result.request.discount_amount),
            discountPercentage: Number(result.request.discount_percentage),
            currency: result.request.currency,
            reason: result.request.reason,
            status: result.request.status,
            supersededRequestId: result.supersededRequestId,
            effectiveFrom: result.request.effective_from ? result.request.effective_from.toISOString() : null,
            effectiveUntil: result.request.effective_until ? result.request.effective_until.toISOString() : null,
            submittedAt: result.request.submitted_at.toISOString()
        };
    }
    /**
     * API 4: GET /api/v1/astrologer/pricing/requests
     */
    async getMyPricingRequests(userId, filter) {
        const astro = await this.resolveAstrologerByUserId(userId);
        const page = Math.max(1, filter.page || 1);
        const limit = Math.min(50, Math.max(1, filter.limit || 20));
        const skip = (page - 1) * limit;
        const where = {
            astrologer_id: astro.astrologer_id
        };
        if (filter.status) {
            where.status = filter.status;
        }
        if (filter.serviceType) {
            where.service_type = pricing_calculator_service_1.pricingCalculatorService.normalizeServiceType(filter.serviceType);
        }
        const [total, items] = await Promise.all([
            database_1.prisma.astrologer_pricing_requests.count({ where }),
            database_1.prisma.astrologer_pricing_requests.findMany({
                where,
                skip,
                take: limit,
                orderBy: { submitted_at: 'desc' },
                include: {
                    service_master: { select: { service_name: true, service_code: true } }
                }
            })
        ]);
        return {
            requests: items.map((r) => ({
                requestId: r.id,
                serviceType: r.service_type,
                serviceName: r.service_master?.service_name || r.service_type,
                currentBasePrice: Number(r.current_base_price),
                previousApprovedOfferPrice: r.current_offer_price ? Number(r.current_offer_price) : null,
                proposedOfferPrice: Number(r.proposed_offer_price),
                discountAmount: Number(r.discount_amount),
                discountPercentage: Number(r.discount_percentage),
                currency: r.currency,
                reason: r.reason,
                status: r.status,
                submittedAt: r.submitted_at.toISOString(),
                approvedAt: r.approved_at ? r.approved_at.toISOString() : null,
                rejectedAt: r.rejected_at ? r.rejected_at.toISOString() : null,
                cancelledAt: r.cancelled_at ? r.cancelled_at.toISOString() : null,
                effectiveFrom: r.effective_from ? r.effective_from.toISOString() : null,
                effectiveUntil: r.effective_until ? r.effective_until.toISOString() : null,
                adminRemarks: r.admin_remarks,
                rejectionReason: r.rejection_reason
            })),
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit)
            }
        };
    }
    /**
     * API 5: GET /api/v1/astrologer/pricing/requests/:requestId
     */
    async getMyPricingRequestDetails(userId, requestId) {
        const astro = await this.resolveAstrologerByUserId(userId);
        const req = await database_1.prisma.astrologer_pricing_requests.findUnique({
            where: { id: requestId },
            include: {
                service_master: { select: { service_name: true, service_code: true } },
                pricing_history: { orderBy: { created_at: 'desc' } }
            }
        });
        if (!req) {
            throw new app_error_1.NotFoundError('Pricing request not found', 'PRICING_REQUEST_NOT_FOUND');
        }
        if (req.astrologer_id !== astro.astrologer_id) {
            throw new app_error_1.ForbiddenError('You can only view your own pricing requests', 'FORBIDDEN');
        }
        return {
            requestId: req.id,
            astrologerId: Number(req.astrologer_id),
            serviceType: req.service_type,
            serviceName: req.service_master?.service_name || req.service_type,
            currentBasePrice: Number(req.current_base_price),
            previousApprovedOfferPrice: req.current_offer_price ? Number(req.current_offer_price) : null,
            proposedOfferPrice: Number(req.proposed_offer_price),
            discountAmount: Number(req.discount_amount),
            discountPercentage: Number(req.discount_percentage),
            currency: req.currency,
            reason: req.reason,
            status: req.status,
            submittedAt: req.submitted_at.toISOString(),
            approvedAt: req.approved_at ? req.approved_at.toISOString() : null,
            rejectedAt: req.rejected_at ? req.rejected_at.toISOString() : null,
            cancelledAt: req.cancelled_at ? req.cancelled_at.toISOString() : null,
            effectiveFrom: req.effective_from ? req.effective_from.toISOString() : null,
            effectiveUntil: req.effective_until ? req.effective_until.toISOString() : null,
            adminRemarks: req.admin_remarks,
            rejectionReason: req.rejection_reason,
            history: req.pricing_history.map((h) => ({
                id: h.id,
                action: h.action,
                oldBasePrice: h.old_base_price ? Number(h.old_base_price) : null,
                newBasePrice: h.new_base_price ? Number(h.new_base_price) : null,
                oldOfferPrice: h.old_offer_price ? Number(h.old_offer_price) : null,
                newOfferPrice: h.new_offer_price ? Number(h.new_offer_price) : null,
                remarks: h.remarks,
                createdAt: h.created_at.toISOString()
            }))
        };
    }
    /**
     * API 6: POST /api/v1/astrologer/pricing/requests/:requestId/cancel
     */
    async cancelPendingRequest(userId, requestId, reason) {
        const astro = await this.resolveAstrologerByUserId(userId);
        const now = new Date();
        const updated = await database_1.prisma.$transaction(async (tx) => {
            await tx.$queryRaw `SELECT id FROM astrologer_pricing_requests WHERE id = ${requestId}::uuid FOR UPDATE`;
            const req = await tx.astrologer_pricing_requests.findUnique({
                where: { id: requestId }
            });
            if (!req) {
                throw new app_error_1.NotFoundError('Pricing request not found', 'PRICING_REQUEST_NOT_FOUND');
            }
            if (req.astrologer_id !== astro.astrologer_id) {
                throw new app_error_1.ForbiddenError('You can only cancel your own pricing requests', 'FORBIDDEN');
            }
            if (req.status !== 'PENDING') {
                throw new app_error_1.ConflictError(`Cannot cancel pricing request in ${req.status} state. Only PENDING requests can be cancelled.`, 'PRICING_REQUEST_NOT_CANCELLABLE');
            }
            const cancelled = await tx.astrologer_pricing_requests.update({
                where: { id: requestId },
                data: {
                    status: 'CANCELLED',
                    cancelled_at: now,
                    updated_at: now
                }
            });
            await tx.astrologer_pricing_history.create({
                data: {
                    astrologer_id: req.astrologer_id,
                    service_master_id: req.service_master_id,
                    service_type: req.service_type,
                    old_base_price: req.current_base_price,
                    new_base_price: req.current_base_price,
                    old_offer_price: req.current_offer_price,
                    new_offer_price: req.current_offer_price,
                    request_id: req.id,
                    changed_by_user_id: userId,
                    action: 'CANCELLED',
                    remarks: reason || 'Cancelled by astrologer before admin review'
                }
            });
            return cancelled;
        });
        return {
            requestId: updated.id,
            serviceType: updated.service_type,
            status: updated.status,
            cancelledAt: updated.cancelled_at?.toISOString() || now.toISOString()
        };
    }
    // =========================================================================
    // 5. ADMIN MAKER-CHECKER CHECKER APIs
    // =========================================================================
    /**
     * Admin API 1: GET /api/v1/admin/pricing/requests
     */
    async getAdminPricingRequests(filter) {
        const page = Math.max(1, filter.page || 1);
        const limit = Math.min(100, Math.max(1, filter.limit || 20));
        const skip = (page - 1) * limit;
        const where = {};
        if (filter.status)
            where.status = filter.status;
        if (filter.astrologerId)
            where.astrologer_id = BigInt(filter.astrologerId);
        if (filter.serviceType) {
            where.service_type = pricing_calculator_service_1.pricingCalculatorService.normalizeServiceType(filter.serviceType);
        }
        if (filter.from || filter.to) {
            where.submitted_at = {};
            if (filter.from)
                where.submitted_at.gte = new Date(filter.from);
            if (filter.to)
                where.submitted_at.lte = new Date(filter.to);
        }
        let orderBy = { submitted_at: 'desc' };
        if (filter.sortBy === 'submittedAt_asc')
            orderBy = { submitted_at: 'asc' };
        if (filter.sortBy === 'discount_desc')
            orderBy = { discount_percentage: 'desc' };
        const [total, list] = await Promise.all([
            database_1.prisma.astrologer_pricing_requests.count({ where }),
            database_1.prisma.astrologer_pricing_requests.findMany({
                where,
                skip,
                take: limit,
                orderBy,
                include: {
                    astrologers: {
                        select: { astrologer_id: true, display_name: true, profile_image: true }
                    },
                    service_master: {
                        select: { service_master_id: true, service_name: true, service_code: true }
                    },
                    maker: { select: { user_id: true, full_name: true, mobile_no: true } },
                    checker: { select: { user_id: true, full_name: true, mobile_no: true } }
                }
            })
        ]);
        return {
            requests: list.map((r) => ({
                requestId: r.id,
                astrologer: {
                    astrologerId: Number(r.astrologers.astrologer_id),
                    displayName: r.astrologers.display_name,
                    profileImage: r.astrologers.profile_image
                },
                serviceType: r.service_type,
                serviceName: r.service_master?.service_name || r.service_type,
                existingBasePrice: Number(r.current_base_price),
                existingApprovedOfferPrice: r.current_offer_price ? Number(r.current_offer_price) : null,
                proposedOfferPrice: Number(r.proposed_offer_price),
                discountAmount: Number(r.discount_amount),
                discountPercentage: Number(r.discount_percentage),
                currency: r.currency,
                reason: r.reason,
                status: r.status,
                maker: {
                    userId: Number(r.maker.user_id),
                    name: r.maker.full_name || r.astrologers.display_name
                },
                checker: r.checker
                    ? {
                        userId: Number(r.checker.user_id),
                        name: r.checker.full_name || 'Admin'
                    }
                    : null,
                submittedAt: r.submitted_at.toISOString(),
                approvedAt: r.approved_at ? r.approved_at.toISOString() : null,
                rejectedAt: r.rejected_at ? r.rejected_at.toISOString() : null,
                effectiveFrom: r.effective_from ? r.effective_from.toISOString() : null,
                effectiveUntil: r.effective_until ? r.effective_until.toISOString() : null,
                adminRemarks: r.admin_remarks,
                rejectionReason: r.rejection_reason
            })),
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit)
            }
        };
    }
    /**
     * Admin API 2: GET /api/v1/admin/pricing/requests/:requestId
     */
    async getAdminPricingRequestDetails(requestId) {
        const req = await database_1.prisma.astrologer_pricing_requests.findUnique({
            where: { id: requestId },
            include: {
                astrologers: {
                    select: { astrologer_id: true, display_name: true, profile_image: true, avg_rating: true }
                },
                service_master: true,
                maker: { select: { user_id: true, full_name: true, mobile_no: true } },
                checker: { select: { user_id: true, full_name: true, mobile_no: true } }
            }
        });
        if (!req) {
            throw new app_error_1.NotFoundError('Pricing request not found', 'PRICING_REQUEST_NOT_FOUND');
        }
        const [currentActive, serviceHistory] = await Promise.all([
            database_1.prisma.astrologer_service_pricing.findUnique({
                where: {
                    astrologer_id_service_type: {
                        astrologer_id: req.astrologer_id,
                        service_type: req.service_type
                    }
                },
                include: { service_master: true }
            }),
            database_1.prisma.astrologer_pricing_history.findMany({
                where: {
                    astrologer_id: req.astrologer_id,
                    service_type: req.service_type
                },
                orderBy: { created_at: 'desc' },
                take: 30,
                include: {
                    changed_by: { select: { user_id: true, full_name: true } }
                }
            })
        ]);
        return {
            requestId: req.id,
            astrologer: {
                astrologerId: Number(req.astrologers.astrologer_id),
                displayName: req.astrologers.display_name,
                profileImage: req.astrologers.profile_image,
                avgRating: Number(req.astrologers.avg_rating ?? 0)
            },
            serviceType: req.service_type,
            serviceName: req.service_master?.service_name || req.service_type,
            existingBasePrice: Number(req.current_base_price),
            existingApprovedOfferPrice: req.current_offer_price ? Number(req.current_offer_price) : null,
            proposedOfferPrice: Number(req.proposed_offer_price),
            discountAmount: Number(req.discount_amount),
            discountPercentage: Number(req.discount_percentage),
            currency: req.currency,
            reason: req.reason,
            status: req.status,
            maker: {
                userId: Number(req.maker.user_id),
                name: req.maker.full_name || req.astrologers.display_name
            },
            checker: req.checker
                ? { userId: Number(req.checker.user_id), name: req.checker.full_name || 'Admin' }
                : null,
            submittedAt: req.submitted_at.toISOString(),
            approvedAt: req.approved_at ? req.approved_at.toISOString() : null,
            rejectedAt: req.rejected_at ? req.rejected_at.toISOString() : null,
            effectiveFrom: req.effective_from ? req.effective_from.toISOString() : null,
            effectiveUntil: req.effective_until ? req.effective_until.toISOString() : null,
            adminRemarks: req.admin_remarks,
            rejectionReason: req.rejection_reason,
            currentActivePricing: currentActive
                ? pricing_calculator_service_1.pricingCalculatorService.resolveCustomerServicePricing(currentActive)
                : null,
            history: serviceHistory.map((h) => ({
                id: h.id,
                action: h.action,
                requestId: h.request_id,
                oldBasePrice: h.old_base_price ? Number(h.old_base_price) : null,
                newBasePrice: h.new_base_price ? Number(h.new_base_price) : null,
                oldOfferPrice: h.old_offer_price ? Number(h.old_offer_price) : null,
                newOfferPrice: h.new_offer_price ? Number(h.new_offer_price) : null,
                changedBy: {
                    userId: Number(h.changed_by.user_id),
                    name: h.changed_by.full_name || 'User'
                },
                remarks: h.remarks,
                createdAt: h.created_at.toISOString()
            }))
        };
    }
    /**
     * Admin API 3: POST /api/v1/admin/pricing/requests/:requestId/approve
     * Transactional Maker-Checker Approval with row-level FOR UPDATE locking.
     *
     * Security & Concurrency Guarantees:
     * - Maker and Checker MUST be distinct users (`checkerUserId !== makerUserId`).
     * - Locks both `astrologer_pricing_requests` row AND `astrologer_service_pricing` row with `FOR UPDATE`.
     * - Rejects duplicate approval, already-rejected, cancelled, or superseded requests (409).
     * - Re-validates proposed price against CURRENT active base price & service rules.
     * - Activates offer ONLY for this specific serviceType (independent per service).
     * - Publishes `astrologer:pricing:approved` and `customer:pricing:updated` AFTER transaction commit!
     */
    async approvePricingRequest(checkerUserId, requestId, dto) {
        const now = new Date();
        const committed = await database_1.prisma.$transaction(async (tx) => {
            // 1. Row-level exclusive lock on the request to serialize concurrent approval attempts
            await tx.$queryRaw `SELECT id FROM astrologer_pricing_requests WHERE id = ${requestId}::uuid FOR UPDATE`;
            const req = await tx.astrologer_pricing_requests.findUnique({
                where: { id: requestId },
                include: { service_master: true }
            });
            if (!req) {
                throw new app_error_1.NotFoundError('Pricing request not found', 'PRICING_REQUEST_NOT_FOUND');
            }
            // 2. Strict Maker-Checker Segregation of Duties
            if (req.maker_user_id === checkerUserId) {
                throw new app_error_1.ForbiddenError('Maker-Checker violation: You cannot approve a pricing request that you submitted.', 'MAKER_CHECKER_SELF_APPROVAL_FORBIDDEN');
            }
            // 3. Verify request is still PENDING (rejects duplicate approvals, superseded, rejected, cancelled)
            if (req.status !== 'PENDING') {
                throw new app_error_1.ConflictError(`Pricing request cannot be approved because its status is already ${req.status}`, 'PRICING_REQUEST_ALREADY_PROCESSED');
            }
            // 4. Verify effectiveUntil has not already passed
            const effectiveFrom = dto.effectiveFrom !== undefined
                ? dto.effectiveFrom
                    ? new Date(dto.effectiveFrom)
                    : null
                : req.effective_from;
            const effectiveUntil = dto.effectiveUntil !== undefined
                ? dto.effectiveUntil
                    ? new Date(dto.effectiveUntil)
                    : null
                : req.effective_until;
            if (effectiveUntil && effectiveUntil.getTime() <= now.getTime()) {
                throw new app_error_1.BadRequestError('Cannot approve a pricing offer whose effectiveUntil timestamp is already in the past', 'OFFER_ALREADY_EXPIRED');
            }
            if (effectiveFrom && effectiveUntil && effectiveUntil.getTime() <= effectiveFrom.getTime()) {
                throw new app_error_1.BadRequestError('effectiveUntil must be after effectiveFrom', 'INVALID_EFFECTIVE_RANGE');
            }
            // 5. Lock active pricing row for this (astrologer, serviceType)
            await tx.$queryRaw `
        SELECT id FROM astrologer_service_pricing
        WHERE astrologer_id = ${req.astrologer_id} AND service_type = ${req.service_type}
        FOR UPDATE
      `;
            const activePricing = await tx.astrologer_service_pricing.findUnique({
                where: {
                    astrologer_id_service_type: {
                        astrologer_id: req.astrologer_id,
                        service_type: req.service_type
                    }
                },
                include: { service_master: true }
            });
            const currentBasePrice = activePricing ? activePricing.base_price : req.current_base_price;
            // 6. Re-validate proposed offer price against current base price & service rules
            const metrics = pricing_calculator_service_1.pricingCalculatorService.calculateOfferMetrics(currentBasePrice, req.proposed_offer_price, {
                minAllowedPrice: Number(req.service_master?.min_allowed_price ?? 5),
                maxDiscountPercentage: Number(req.service_master?.max_discount_percentage ?? 80)
            });
            // 7. Mark request APPROVED (conditional on still PENDING)
            const approvedReq = await tx.astrologer_pricing_requests.update({
                where: { id: requestId },
                data: {
                    status: 'APPROVED',
                    checker_user_id: checkerUserId,
                    approved_at: now,
                    effective_from: effectiveFrom,
                    effective_until: effectiveUntil,
                    admin_remarks: dto.remarks || null,
                    discount_amount: metrics.discountAmount,
                    discount_percentage: metrics.discountPercentage,
                    updated_at: now
                }
            });
            // 8. Activate approved offer price for ONLY this specific serviceType
            const updatedPricing = await tx.astrologer_service_pricing.upsert({
                where: {
                    astrologer_id_service_type: {
                        astrologer_id: req.astrologer_id,
                        service_type: req.service_type
                    }
                },
                create: {
                    astrologer_id: req.astrologer_id,
                    service_master_id: req.service_master_id,
                    service_type: req.service_type,
                    base_price: metrics.basePrice,
                    offer_price: metrics.offerPrice,
                    discount_amount: metrics.discountAmount,
                    discount_percentage: metrics.discountPercentage,
                    currency: req.currency || 'INR',
                    pricing_unit: req.service_master?.pricing_unit || 'PER_MINUTE',
                    approval_status: 'APPROVED',
                    is_active: true,
                    effective_from: effectiveFrom,
                    effective_until: effectiveUntil,
                    active_request_id: req.id,
                    updated_at: now
                },
                update: {
                    offer_price: metrics.offerPrice,
                    discount_amount: metrics.discountAmount,
                    discount_percentage: metrics.discountPercentage,
                    approval_status: 'APPROVED',
                    is_active: true,
                    effective_from: effectiveFrom,
                    effective_until: effectiveUntil,
                    active_request_id: req.id,
                    updated_at: now
                },
                include: { service_master: true }
            });
            // 9. Write immutable audit history
            await tx.astrologer_pricing_history.create({
                data: {
                    astrologer_id: req.astrologer_id,
                    service_master_id: req.service_master_id,
                    service_type: req.service_type,
                    old_base_price: activePricing?.base_price ?? req.current_base_price,
                    new_base_price: updatedPricing.base_price,
                    old_offer_price: activePricing?.offer_price ?? null,
                    new_offer_price: updatedPricing.offer_price,
                    request_id: req.id,
                    changed_by_user_id: checkerUserId,
                    action: 'APPROVED',
                    remarks: dto.remarks || 'Approved by admin checker',
                    metadata: {
                        effectiveFrom: effectiveFrom ? effectiveFrom.toISOString() : null,
                        effectiveUntil: effectiveUntil ? effectiveUntil.toISOString() : null,
                        discountPercentage: Number(metrics.discountPercentage)
                    }
                }
            });
            return { approvedReq, updatedPricing };
        });
        const customerPricingView = pricing_calculator_service_1.pricingCalculatorService.resolveCustomerServicePricing(committed.updatedPricing, now);
        // 10. Broadcast live approval & customer pricing update AFTER DB commit
        pricing_events_1.pricingEventsEmitter.emitPricingApproved({
            requestId: committed.approvedReq.id,
            astrologerId: Number(committed.approvedReq.astrologer_id),
            serviceType: committed.approvedReq.service_type,
            pricing: customerPricingView,
            adminRemarks: committed.approvedReq.admin_remarks
        });
        return {
            requestId: committed.approvedReq.id,
            astrologerId: Number(committed.approvedReq.astrologer_id),
            serviceType: committed.approvedReq.service_type,
            status: committed.approvedReq.status,
            checkerUserId: Number(checkerUserId),
            approvedAt: committed.approvedReq.approved_at?.toISOString(),
            adminRemarks: committed.approvedReq.admin_remarks,
            activePricing: customerPricingView
        };
    }
    /**
     * Admin API 4: POST /api/v1/admin/pricing/requests/:requestId/reject
     * Transactional rejection; preserves existing approved active pricing untouched.
     */
    async rejectPricingRequest(checkerUserId, requestId, dto) {
        const now = new Date();
        const rejectedReq = await database_1.prisma.$transaction(async (tx) => {
            await tx.$queryRaw `SELECT id FROM astrologer_pricing_requests WHERE id = ${requestId}::uuid FOR UPDATE`;
            const req = await tx.astrologer_pricing_requests.findUnique({
                where: { id: requestId }
            });
            if (!req) {
                throw new app_error_1.NotFoundError('Pricing request not found', 'PRICING_REQUEST_NOT_FOUND');
            }
            if (req.maker_user_id === checkerUserId) {
                throw new app_error_1.ForbiddenError('Maker-Checker violation: You cannot review your own pricing request.', 'MAKER_CHECKER_SELF_REVIEW_FORBIDDEN');
            }
            if (req.status !== 'PENDING') {
                throw new app_error_1.ConflictError(`Pricing request cannot be rejected because its status is already ${req.status}`, 'PRICING_REQUEST_ALREADY_PROCESSED');
            }
            const updated = await tx.astrologer_pricing_requests.update({
                where: { id: requestId },
                data: {
                    status: 'REJECTED',
                    checker_user_id: checkerUserId,
                    rejected_at: now,
                    rejection_reason: dto.rejectionReason,
                    updated_at: now
                }
            });
            await tx.astrologer_pricing_history.create({
                data: {
                    astrologer_id: req.astrologer_id,
                    service_master_id: req.service_master_id,
                    service_type: req.service_type,
                    old_base_price: req.current_base_price,
                    new_base_price: req.current_base_price,
                    old_offer_price: req.current_offer_price,
                    new_offer_price: req.current_offer_price,
                    request_id: req.id,
                    changed_by_user_id: checkerUserId,
                    action: 'REJECTED',
                    remarks: dto.rejectionReason,
                    metadata: {
                        rejectedProposedPrice: Number(req.proposed_offer_price)
                    }
                }
            });
            return updated;
        });
        // Notify ONLY astrologer & admins — NEVER publish customer update on rejection
        pricing_events_1.pricingEventsEmitter.emitPricingRejected({
            requestId: rejectedReq.id,
            astrologerId: Number(rejectedReq.astrologer_id),
            serviceType: rejectedReq.service_type,
            rejectionReason: rejectedReq.rejection_reason || dto.rejectionReason
        });
        return {
            requestId: rejectedReq.id,
            astrologerId: Number(rejectedReq.astrologer_id),
            serviceType: rejectedReq.service_type,
            status: rejectedReq.status,
            checkerUserId: Number(checkerUserId),
            rejectedAt: rejectedReq.rejected_at?.toISOString(),
            rejectionReason: rejectedReq.rejection_reason
        };
    }
    /**
     * Admin API 5: GET /api/v1/admin/pricing/history
     */
    async getAdminPricingHistory(filter) {
        const page = Math.max(1, filter.page || 1);
        const limit = Math.min(100, Math.max(1, filter.limit || 20));
        const skip = (page - 1) * limit;
        const where = {};
        if (filter.astrologerId)
            where.astrologer_id = BigInt(filter.astrologerId);
        if (filter.serviceType) {
            where.service_type = pricing_calculator_service_1.pricingCalculatorService.normalizeServiceType(filter.serviceType);
        }
        if (filter.adminId)
            where.changed_by_user_id = BigInt(filter.adminId);
        if (filter.status)
            where.action = filter.status.toUpperCase();
        if (filter.from || filter.to) {
            where.created_at = {};
            if (filter.from)
                where.created_at.gte = new Date(filter.from);
            if (filter.to)
                where.created_at.lte = new Date(filter.to);
        }
        const [total, list] = await Promise.all([
            database_1.prisma.astrologer_pricing_history.count({ where }),
            database_1.prisma.astrologer_pricing_history.findMany({
                where,
                skip,
                take: limit,
                orderBy: { created_at: 'desc' },
                include: {
                    astrologers: { select: { astrologer_id: true, display_name: true } },
                    service_master: { select: { service_name: true } },
                    changed_by: { select: { user_id: true, full_name: true } },
                    request: {
                        select: {
                            id: true,
                            proposed_offer_price: true,
                            discount_percentage: true,
                            submitted_at: true,
                            approved_at: true,
                            rejected_at: true,
                            effective_from: true,
                            admin_remarks: true,
                            rejection_reason: true,
                            maker: { select: { user_id: true, full_name: true } },
                            checker: { select: { user_id: true, full_name: true } }
                        }
                    }
                }
            })
        ]);
        return {
            history: list.map((h) => ({
                id: h.id,
                astrologerId: Number(h.astrologers.astrologer_id),
                astrologerName: h.astrologers.display_name,
                serviceType: h.service_type,
                serviceName: h.service_master?.service_name || h.service_type,
                action: h.action,
                previousBasePrice: h.old_base_price ? Number(h.old_base_price) : null,
                newBasePrice: h.new_base_price ? Number(h.new_base_price) : null,
                previousOfferPrice: h.old_offer_price ? Number(h.old_offer_price) : null,
                newOfferPrice: h.new_offer_price ? Number(h.new_offer_price) : null,
                proposedOfferPrice: h.request ? Number(h.request.proposed_offer_price) : null,
                discountPercentage: h.request ? Number(h.request.discount_percentage) : null,
                requestId: h.request_id,
                requestDate: h.request?.submitted_at?.toISOString() || null,
                maker: h.request?.maker
                    ? { userId: Number(h.request.maker.user_id), name: h.request.maker.full_name }
                    : null,
                checker: h.request?.checker
                    ? { userId: Number(h.request.checker.user_id), name: h.request.checker.full_name }
                    : null,
                changedBy: {
                    userId: Number(h.changed_by.user_id),
                    name: h.changed_by.full_name
                },
                approvalOrRejectionDate: h.request?.approved_at?.toISOString() || h.request?.rejected_at?.toISOString() || null,
                adminRemarks: h.request?.admin_remarks || null,
                rejectionReason: h.request?.rejection_reason || null,
                effectiveDate: h.request?.effective_from?.toISOString() || null,
                remarks: h.remarks,
                createdAt: h.created_at.toISOString()
            })),
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit)
            }
        };
    }
    /**
     * Admin API 6: GET /api/v1/admin/pricing/overview
     */
    async getAdminPricingOverview() {
        const now = new Date();
        const [requestGroups, activeOfferRows, serviceStatsRows] = await Promise.all([
            database_1.prisma.astrologer_pricing_requests.groupBy({
                by: ['status'],
                _count: { _all: true }
            }),
            database_1.prisma.astrologer_service_pricing.findMany({
                where: {
                    is_active: true,
                    offer_price: { not: null }
                },
                select: {
                    service_type: true,
                    base_price: true,
                    offer_price: true,
                    discount_percentage: true,
                    effective_from: true,
                    effective_until: true,
                    is_active: true
                }
            }),
            database_1.prisma.astrologer_service_pricing.groupBy({
                by: ['service_type'],
                _count: { _all: true },
                _avg: { base_price: true, offer_price: true, discount_percentage: true }
            })
        ]);
        const statusCounts = {
            PENDING: 0,
            APPROVED: 0,
            REJECTED: 0,
            CANCELLED: 0,
            SUPERSEDED: 0,
            EXPIRED: 0
        };
        for (const g of requestGroups) {
            statusCounts[g.status] = g._count._all;
        }
        const totalRequests = Object.values(statusCounts).reduce((a, b) => a + b, 0);
        const activeEffectiveOffers = activeOfferRows.filter((row) => pricing_calculator_service_1.pricingCalculatorService.isOfferCurrentlyEffective({
            offerPrice: row.offer_price,
            isActive: row.is_active,
            effectiveFrom: row.effective_from,
            effectiveUntil: row.effective_until,
            now
        }));
        const activeOfferCountByService = new Map();
        for (const row of activeEffectiveOffers) {
            activeOfferCountByService.set(row.service_type, (activeOfferCountByService.get(row.service_type) || 0) + 1);
        }
        return {
            totalPricingRequests: totalRequests,
            pendingRequests: statusCounts.PENDING,
            approvedRequests: statusCounts.APPROVED,
            rejectedRequests: statusCounts.REJECTED,
            cancelledRequests: statusCounts.CANCELLED,
            supersededRequests: statusCounts.SUPERSEDED,
            expiredRequests: statusCounts.EXPIRED,
            totalActiveOffers: activeEffectiveOffers.length,
            serviceWiseStatistics: serviceStatsRows.map((s) => ({
                serviceType: s.service_type,
                configuredAstrologers: s._count._all,
                activeOffersCount: activeOfferCountByService.get(s.service_type) || 0,
                avgBasePrice: s._avg.base_price ? Number(Number(s._avg.base_price).toFixed(2)) : 0,
                avgOfferPrice: s._avg.offer_price ? Number(Number(s._avg.offer_price).toFixed(2)) : null,
                avgDiscountPercentage: s._avg.discount_percentage
                    ? Number(Number(s._avg.discount_percentage).toFixed(2))
                    : 0
            })),
            generatedAt: now.toISOString()
        };
    }
    // =========================================================================
    // 8. CUSTOMER PUBLIC PRICING APIs (ONLY APPROVED & EFFECTIVE PRICING!)
    // =========================================================================
    /**
     * GET /api/v1/astrologers/:id/services
     * Returns strictly approved and currently effective pricing per service.
     * NEVER exposes pending or rejected proposed prices!
     */
    async getPublicAstrologerServices(astrologerId) {
        const astro = await database_1.prisma.astrologers.findFirst({
            where: {
                astrologer_id: astrologerId,
                onboarding_status: { in: ['APPROVED', 'SELECTED'] }
            }
        });
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found or not approved', 'ASTROLOGER_NOT_FOUND');
        }
        const rows = await this.ensureDefaultServicePricing(astrologerId);
        const now = new Date();
        return rows
            .filter((r) => r.is_active && r.approval_status === 'APPROVED')
            .map((r) => pricing_calculator_service_1.pricingCalculatorService.resolveCustomerServicePricing(r, now));
    }
    /**
     * Batched single-query approved pricing map for GET /api/v1/astrologers & GET /api/v1/astrologers/:id.
     * Zero N+1 queries; never leaks unapproved requests.
     */
    async getApprovedPricingMapForAstrologers(astrologerIds) {
        const map = new Map();
        if (astrologerIds.length === 0)
            return map;
        const rows = await database_1.prisma.astrologer_service_pricing.findMany({
            where: {
                astrologer_id: { in: astrologerIds },
                is_active: true,
                approval_status: 'APPROVED'
            },
            include: { service_master: true },
            orderBy: { service_type: 'asc' }
        });
        const now = new Date();
        for (const row of rows) {
            const key = row.astrologer_id.toString();
            const view = pricing_calculator_service_1.pricingCalculatorService.resolveCustomerServicePricing(row, now);
            const list = map.get(key) || [];
            list.push(view);
            map.set(key, list);
        }
        return map;
    }
    // =========================================================================
    // 9. AUTHORITATIVE CONSULTATION & WALLET CHARGING RESOLVER
    // =========================================================================
    /**
     * Authoritatively resolves the approved rate & immutable snapshot for starting a consultation.
     * NEVER trusts frontend-supplied prices.
     * ALWAYS uses approved active offerPrice when effective; otherwise basePrice.
     */
    async resolveActiveRateForConsultation(astrologerId, serviceTypeInput) {
        const serviceType = pricing_calculator_service_1.pricingCalculatorService.normalizeServiceType(serviceTypeInput);
        const now = new Date();
        const pricingRow = await database_1.prisma.astrologer_service_pricing.findUnique({
            where: {
                astrologer_id_service_type: {
                    astrologer_id: astrologerId,
                    service_type: serviceType
                }
            },
            include: { service_master: true }
        });
        if (pricingRow && pricingRow.is_active && pricingRow.approval_status === 'APPROVED') {
            return pricing_calculator_service_1.pricingCalculatorService.buildConsultationPricingSnapshot(pricingRow, now);
        }
        // Fallback to approved base rate on astrologers table if no service pricing row exists yet
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId },
            select: { chat_rate: true, call_rate: true, video_rate: true }
        });
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
        }
        let baseRate = 20;
        if (serviceType === 'CHAT') {
            baseRate = Number(astro.chat_rate || 0) > 0 ? Number(astro.chat_rate) : 20;
        }
        else if (serviceType === 'VOICE_CALL') {
            baseRate = Number(astro.call_rate || 0) > 0 ? Number(astro.call_rate) : 25;
        }
        else if (serviceType === 'VIDEO_CALL') {
            baseRate = Number(astro.video_rate || 0) > 0 ? Number(astro.video_rate) : 40;
        }
        else {
            baseRate = Number(astro.call_rate || astro.chat_rate || 25);
        }
        return {
            serviceType,
            basePrice: baseRate,
            offerPrice: null,
            chargedPrice: baseRate,
            discountAmount: 0,
            discountPercentage: 0,
            currency: 'INR',
            pricingUnit: 'PER_MINUTE',
            pricingType: 'BASE_PRICE',
            pricingRequestId: null,
            lockedAt: now.toISOString()
        };
    }
}
exports.AstrologerPricingService = AstrologerPricingService;
exports.astrologerPricingService = new AstrologerPricingService();
