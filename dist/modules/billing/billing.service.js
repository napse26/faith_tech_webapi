"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.consultationBillingService = exports.ConsultationBillingService = void 0;
const client_1 = require("@prisma/client");
const database_1 = require("../../config/database");
const wallet_service_1 = require("../wallet/wallet.service");
const app_error_1 = require("../../common/errors/app-error");
const logger_1 = require("../../common/utils/logger");
const presence_service_1 = require("../astrologer-presence/services/presence.service");
const pricing_service_1 = require("../astrologer-pricing/services/pricing.service");
const platform_settings_service_1 = require("../settings/platform-settings.service");
class ConsultationBillingService {
    /**
     * Enforces strict participant ownership on consultation billing endpoints (G-09):
     * Only the session's customer, the session's assigned astrologer, or an authenticated Admin may access/mutate.
     */
    assertParticipantAccess(session, actor) {
        if (actor.tokenType === 'ADMIN_ACCESS') {
            return;
        }
        if (session.customer_user_id === actor.userId) {
            return;
        }
        if (session.astrologers?.user_id === actor.userId) {
            return;
        }
        logger_1.logger.warn({ actorUserId: actor.userId.toString(), customerUserId: session.customer_user_id.toString() }, 'Blocked unauthorized access attempt on consultation billing session');
        throw new app_error_1.ForbiddenError('You are not a participant of this consultation billing session', 'BILLING_ACCESS_DENIED');
    }
    /**
     * 1. Start billing for a consultation session
     */
    async startBilling(sessionId, params) {
        const existing = await database_1.prisma.consultation_billing_sessions.findUnique({
            where: { session_id: sessionId }
        });
        if (existing && existing.customer_user_id !== params.customerUserId) {
            throw new app_error_1.ForbiddenError('Billing session belongs to a different customer', 'BILLING_ACCESS_DENIED');
        }
        if (existing && existing.status === 'ACTIVE') {
            throw new app_error_1.ConflictError('Billing session is already active', 'BILLING_ALREADY_ACTIVE');
        }
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: params.astrologerId }
        });
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
        }
        const now = new Date();
        const consultType = (params.consultationType || 'CHAT').toUpperCase();
        // Authoritatively resolve approved active pricing (ALWAYS uses approved offer price when active; NEVER trusts frontend price)
        const pricingSnapshot = await pricing_service_1.astrologerPricingService.resolveActiveRateForConsultation(params.astrologerId, consultType);
        const rate = pricingSnapshot.chargedPrice;
        const reserveMinutes = params.reserveMinutes || 5;
        const holdAmount = Number((rate * reserveMinutes).toFixed(2));
        // Create hold reservation on customer wallet using authoritative approved rate
        const holdRef = `CONS_HOLD_${sessionId}_${Date.now()}`;
        const holdResult = await wallet_service_1.walletService.createHold(params.customerUserId, {
            amount: holdAmount,
            consultationId: sessionId,
            holdReference: holdRef,
            reason: `Initial ${reserveMinutes}-min reservation for ${consultType} consultation (${pricingSnapshot.pricingType})`,
            expiresInMinutes: 120
        });
        // Atomically lock astrologer row & create active billing session (prevents concurrent double-booking)
        let session;
        try {
            session = await database_1.prisma.$transaction(async (tx) => {
                await presence_service_1.presenceService.assertAstrologerBookableInTransaction(params.astrologerId, tx, {
                    allowWhenNoDeviceInLegacy: true
                });
                const created = await tx.consultation_billing_sessions.upsert({
                    where: { session_id: sessionId },
                    create: {
                        session_id: sessionId,
                        consultation_type: consultType,
                        customer_user_id: params.customerUserId,
                        astrologer_id: params.astrologerId,
                        rate_per_minute: rate,
                        base_rate_per_minute: pricingSnapshot.basePrice,
                        offer_rate_per_minute: pricingSnapshot.offerPrice,
                        pricing_request_id: pricingSnapshot.pricingRequestId,
                        pricing_snapshot: pricingSnapshot,
                        hold_reference: holdRef,
                        status: 'ACTIVE',
                        billing_started_at: now
                    },
                    update: {
                        status: 'ACTIVE',
                        consultation_type: consultType,
                        rate_per_minute: rate,
                        base_rate_per_minute: pricingSnapshot.basePrice,
                        offer_rate_per_minute: pricingSnapshot.offerPrice,
                        pricing_request_id: pricingSnapshot.pricingRequestId,
                        pricing_snapshot: pricingSnapshot,
                        billing_started_at: now,
                        hold_reference: holdRef,
                        updated_at: now
                    }
                });
                await tx.astrologers.update({
                    where: { astrologer_id: params.astrologerId },
                    data: { is_busy: true }
                });
                return created;
            });
        }
        catch (txError) {
            // Automatically release pre-authorization hold if booking lock/validation fails
            await wallet_service_1.walletService
                .releaseHold(params.customerUserId, holdRef, 'Booking rejected due to astrologer unavailability or concurrency lock')
                .catch(() => { });
            throw txError;
        }
        // Synchronize real-time presence to ON_CHAT / ON_CALL / BUSY and broadcast
        await presence_service_1.presenceService.onConsultationStarted({
            astrologerId: params.astrologerId,
            consultationId: sessionId,
            consultationType: consultType
        });
        logger_1.logger.info({ sessionId, holdRef, holdAmount, rate }, 'Started consultation billing session');
        return {
            session_id: session.session_id,
            status: session.status,
            rate_per_minute: Number(session.rate_per_minute),
            pricing_snapshot: pricingSnapshot,
            hold_reference: session.hold_reference,
            reserved_amount: holdAmount,
            billing_started_at: session.billing_started_at
        };
    }
    /**
     * 2. Pause billing
     */
    async pauseBilling(sessionId, actor) {
        const session = await database_1.prisma.consultation_billing_sessions.findUnique({
            where: { session_id: sessionId },
            include: { astrologers: { select: { user_id: true } } }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Billing session not found', 'BILLING_SESSION_NOT_FOUND');
        }
        this.assertParticipantAccess(session, actor);
        if (session.status !== 'ACTIVE') {
            throw new app_error_1.BadRequestError(`Cannot pause session in ${session.status} state`, 'INVALID_SESSION_STATE');
        }
        const now = new Date();
        const updated = await database_1.prisma.consultation_billing_sessions.update({
            where: { session_id: sessionId },
            data: {
                status: 'PAUSED',
                billing_paused_at: now,
                updated_at: now
            }
        });
        return {
            session_id: updated.session_id,
            status: updated.status,
            billing_paused_at: updated.billing_paused_at
        };
    }
    /**
     * 3. Resume billing
     */
    async resumeBilling(sessionId, actor) {
        const session = await database_1.prisma.consultation_billing_sessions.findUnique({
            where: { session_id: sessionId },
            include: { astrologers: { select: { user_id: true } } }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Billing session not found', 'BILLING_SESSION_NOT_FOUND');
        }
        this.assertParticipantAccess(session, actor);
        if (session.status !== 'PAUSED' || !session.billing_paused_at) {
            throw new app_error_1.BadRequestError('Session is not paused', 'SESSION_NOT_PAUSED');
        }
        const now = new Date();
        const pausedSeconds = Math.max(0, Math.floor((now.getTime() - session.billing_paused_at.getTime()) / 1000));
        const totalPaused = (session.total_paused_seconds || 0) + pausedSeconds;
        const updated = await database_1.prisma.consultation_billing_sessions.update({
            where: { session_id: sessionId },
            data: {
                status: 'ACTIVE',
                billing_paused_at: null,
                total_paused_seconds: totalPaused,
                updated_at: now
            }
        });
        return {
            session_id: updated.session_id,
            status: updated.status,
            total_paused_seconds: updated.total_paused_seconds
        };
    }
    /**
     * 4. Stop billing, settle charges & release unused holds
     */
    async stopBilling(sessionId, actor, params) {
        const session = await database_1.prisma.consultation_billing_sessions.findUnique({
            where: { session_id: sessionId },
            include: { astrologers: true }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Billing session not found', 'BILLING_SESSION_NOT_FOUND');
        }
        this.assertParticipantAccess(session, actor);
        if (session.status === 'COMPLETED') {
            return this.getBillingSummary(sessionId, actor);
        }
        const now = new Date();
        const startedAt = session.billing_started_at || session.created_at || now;
        // Calculate elapsed duration
        let pausedSeconds = session.total_paused_seconds || 0;
        if (session.status === 'PAUSED' && session.billing_paused_at) {
            pausedSeconds += Math.max(0, Math.floor((now.getTime() - session.billing_paused_at.getTime()) / 1000));
        }
        const rawSeconds = Math.max(0, Math.floor((now.getTime() - startedAt.getTime()) / 1000));
        const billableSeconds = Math.max(0, rawSeconds - pausedSeconds);
        const billableMinutes = Math.max(1, Math.ceil(billableSeconds / 60));
        const rateDec = new client_1.Prisma.Decimal(session.rate_per_minute);
        const totalChargeDec = rateDec.mul(billableMinutes).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        const commissionDec = await platform_settings_service_1.platformSettingsService.resolveEffectiveCommissionPercentage(session.astrologers.commission_percentage);
        const split = platform_settings_service_1.platformSettingsService.computeCommissionSplit(totalChargeDec, commissionDec);
        const totalCharge = split.grossAmount.toNumber();
        const platformCommission = split.platformCommission.toNumber();
        const astrologerEarning = split.astrologerEarning.toNumber();
        // Capture from hold if hold exists
        if (session.hold_reference) {
            await wallet_service_1.walletService.captureHold(session.customer_user_id, session.hold_reference, {
                actualAmount: totalCharge,
                reason: `Final settlement for consultation ${sessionId}`
            });
        }
        else {
            await wallet_service_1.walletService.debit({
                userId: session.customer_user_id,
                amount: totalCharge,
                transactionType: 'CONSULTATION_DEBIT',
                referenceNo: `CONS_${sessionId}`,
                remarks: `Consultation charge for ${billableMinutes} min`
            });
        }
        // Update billing session
        const updated = await database_1.prisma.consultation_billing_sessions.update({
            where: { session_id: sessionId },
            data: {
                status: 'COMPLETED',
                ended_at: now,
                billable_seconds: billableSeconds,
                billable_minutes: billableMinutes,
                total_charge: totalCharge,
                astrologer_earning: astrologerEarning,
                platform_commission: platformCommission,
                updated_at: now
            }
        });
        // Record single breakdown entry
        await database_1.prisma.consultation_billing_entries.create({
            data: {
                session_id: sessionId,
                interval_index: 1,
                interval_start_seconds: 0,
                interval_end_seconds: billableSeconds,
                amount: totalCharge,
                status: 'CHARGED'
            }
        });
        // Synchronize presence after consultation ends (recalculates ONLINE / AWAY / OFFLINE)
        try {
            await presence_service_1.presenceService.onConsultationEnded({
                astrologerId: session.astrologer_id,
                consultationId: sessionId,
                reason: params?.reason || 'Consultation billing stopped'
            });
        }
        catch (presErr) {
            logger_1.logger.warn({ err: presErr?.message, sessionId }, 'Non-fatal error syncing presence after billing stop');
        }
        return {
            session_id: updated.session_id,
            status: updated.status,
            billable_seconds: updated.billable_seconds,
            billable_minutes: updated.billable_minutes,
            rate_per_minute: Number(updated.rate_per_minute),
            total_charge: Number(updated.total_charge),
            astrologer_earning: Number(updated.astrologer_earning),
            platform_commission: Number(updated.platform_commission),
            ended_at: updated.ended_at
        };
    }
    /**
     * 5. GET billing summary
     */
    async getBillingSummary(sessionId, actor) {
        const session = await database_1.prisma.consultation_billing_sessions.findUnique({
            where: { session_id: sessionId },
            include: { astrologers: { select: { user_id: true } } }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Billing session not found', 'BILLING_SESSION_NOT_FOUND');
        }
        this.assertParticipantAccess(session, actor);
        const now = new Date();
        const startedAt = session.billing_started_at || session.created_at || now;
        const endedAt = session.ended_at || now;
        let pausedSeconds = session.total_paused_seconds || 0;
        if (session.status === 'PAUSED' && session.billing_paused_at) {
            pausedSeconds += Math.max(0, Math.floor((now.getTime() - session.billing_paused_at.getTime()) / 1000));
        }
        const rawSeconds = Math.max(0, Math.floor((endedAt.getTime() - startedAt.getTime()) / 1000));
        const billableSeconds = session.billable_seconds || Math.max(0, rawSeconds - pausedSeconds);
        const billableMinutes = session.billable_minutes || Math.max(1, Math.ceil(billableSeconds / 60));
        const rate = Number(session.rate_per_minute);
        const currentCharge = session.total_charge ? Number(session.total_charge) : Number((billableMinutes * rate).toFixed(2));
        return {
            session_id: session.session_id,
            consultation_type: session.consultation_type,
            status: session.status,
            rate_per_minute: rate,
            billable_seconds: billableSeconds,
            billable_minutes: billableMinutes,
            total_charge: currentCharge,
            hold_reference: session.hold_reference,
            total_paused_seconds: pausedSeconds,
            billing_started_at: session.billing_started_at,
            ended_at: session.ended_at
        };
    }
    /**
     * 6. GET billing breakdown entries
     */
    async getBillingEntries(sessionId, actor) {
        const session = await database_1.prisma.consultation_billing_sessions.findUnique({
            where: { session_id: sessionId },
            include: { astrologers: { select: { user_id: true } } }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Billing session not found', 'BILLING_SESSION_NOT_FOUND');
        }
        this.assertParticipantAccess(session, actor);
        const entries = await database_1.prisma.consultation_billing_entries.findMany({
            where: { session_id: sessionId },
            orderBy: { interval_index: 'asc' }
        });
        return entries.map(e => ({
            entry_id: e.entry_id,
            interval_index: e.interval_index,
            interval_start_seconds: e.interval_start_seconds,
            interval_end_seconds: e.interval_end_seconds,
            amount: Number(e.amount),
            status: e.status,
            billed_at: e.billed_at
        }));
    }
}
exports.ConsultationBillingService = ConsultationBillingService;
exports.consultationBillingService = new ConsultationBillingService();
