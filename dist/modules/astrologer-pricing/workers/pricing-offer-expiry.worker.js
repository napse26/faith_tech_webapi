"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runPricingOfferExpirySweep = runPricingOfferExpirySweep;
exports.startPricingOfferExpiryWorker = startPricingOfferExpiryWorker;
exports.stopPricingOfferExpiryWorker = stopPricingOfferExpiryWorker;
const client_1 = require("@prisma/client");
const database_1 = require("../../../config/database");
const logger_1 = require("../../../common/utils/logger");
const pricing_calculator_service_1 = require("../services/pricing-calculator.service");
const pricing_events_1 = require("../sockets/pricing.events");
let timer = null;
let isRunning = false;
/**
 * Automatically expires approved offers whose effective_until timestamp has passed.
 * - Clears offer_price, discount_amount, discount_percentage so base_price becomes active again.
 * - Records OFFER_EXPIRED audit entry in astrologer_pricing_history.
 * - Emits customer:pricing:updated with the restored base pricing.
 */
async function runPricingOfferExpirySweep() {
    if (isRunning)
        return 0;
    isRunning = true;
    let expiredCount = 0;
    try {
        const now = new Date();
        const expiredOffers = await database_1.prisma.astrologer_service_pricing.findMany({
            where: {
                offer_price: { not: null },
                effective_until: { lte: now }
            },
            include: {
                astrologers: { select: { user_id: true } },
                service_master: true
            },
            take: 100
        });
        for (const row of expiredOffers) {
            try {
                const updated = await database_1.prisma.$transaction(async (tx) => {
                    const cleared = await tx.astrologer_service_pricing.update({
                        where: { id: row.id },
                        data: {
                            offer_price: null,
                            discount_amount: new client_1.Prisma.Decimal(0),
                            discount_percentage: new client_1.Prisma.Decimal(0),
                            effective_from: null,
                            effective_until: null,
                            active_request_id: null,
                            updated_at: now
                        },
                        include: { service_master: true }
                    });
                    if (row.active_request_id) {
                        await tx.astrologer_pricing_requests.updateMany({
                            where: { id: row.active_request_id, status: 'APPROVED' },
                            data: { status: 'EXPIRED', updated_at: now }
                        });
                    }
                    await tx.astrologer_pricing_history.create({
                        data: {
                            astrologer_id: row.astrologer_id,
                            service_master_id: row.service_master_id,
                            service_type: row.service_type,
                            old_base_price: row.base_price,
                            new_base_price: row.base_price,
                            old_offer_price: row.offer_price,
                            new_offer_price: null,
                            request_id: row.active_request_id,
                            changed_by_user_id: row.astrologers.user_id,
                            action: 'OFFER_EXPIRED',
                            remarks: `Approved offer expired automatically at ${row.effective_until?.toISOString()}`
                        }
                    });
                    return cleared;
                });
                const publicView = pricing_calculator_service_1.pricingCalculatorService.resolveCustomerServicePricing(updated, now);
                pricing_events_1.pricingEventsEmitter.emitCustomerPricingUpdated(Number(row.astrologer_id), publicView);
                expiredCount += 1;
            }
            catch (rowErr) {
                logger_1.logger.error({ err: rowErr?.message, pricingId: row.id }, 'Failed to expire astrologer pricing offer');
            }
        }
        if (expiredCount > 0) {
            logger_1.logger.info({ expiredCount }, 'Expired astrologer service offers cleaned up');
        }
    }
    catch (err) {
        logger_1.logger.error({ err: err?.message }, 'Error during pricing offer expiry sweep');
    }
    finally {
        isRunning = false;
    }
    return expiredCount;
}
function startPricingOfferExpiryWorker(intervalMs = 60000) {
    if (timer)
        return;
    logger_1.logger.info(`Starting Pricing Offer Expiry Worker (interval: ${intervalMs}ms)...`);
    timer = setInterval(() => {
        runPricingOfferExpirySweep().catch((err) => {
            logger_1.logger.error({ err: err?.message }, 'Pricing Offer Expiry Worker tick error');
        });
    }, intervalMs);
    timer.unref();
}
function stopPricingOfferExpiryWorker() {
    if (timer) {
        clearInterval(timer);
        timer = null;
        logger_1.logger.info('Pricing Offer Expiry Worker stopped.');
    }
}
