"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.pricingCalculatorService = exports.PricingCalculatorService = void 0;
const client_1 = require("@prisma/client");
const app_error_1 = require("../../../common/errors/app-error");
const SERVICE_ALIASES = {
    CHAT: 'CHAT',
    CHAT_CONSULTATION: 'CHAT',
    CALL: 'VOICE_CALL',
    AUDIO: 'VOICE_CALL',
    AUDIO_CALL: 'VOICE_CALL',
    VOICE: 'VOICE_CALL',
    VOICE_CALL: 'VOICE_CALL',
    VIDEO: 'VIDEO_CALL',
    VIDEO_CALL: 'VIDEO_CALL',
    LIVE: 'LIVE_CONSULTATION',
    LIVE_CONSULTATION: 'LIVE_CONSULTATION'
};
/**
 * Pure Decimal-based financial calculation service for astrologer service pricing.
 * Avoids IEEE-754 floating-point errors by using Prisma.Decimal throughout.
 */
class PricingCalculatorService {
    /**
     * Normalizes service type aliases (e.g., CALL -> VOICE_CALL, VIDEO -> VIDEO_CALL).
     */
    normalizeServiceType(input) {
        const cleaned = input.trim().toUpperCase().replace(/[\s-]+/g, '_');
        return SERVICE_ALIASES[cleaned] || cleaned;
    }
    /**
     * Validates a proposed offer price against base price and configured service rules,
     * then computes exact discount amount and discount percentage using Decimal arithmetic.
     *
     * Formulas:
     *   Discount Amount     = Base Price - Offer Price
     *   Discount Percentage = (Discount Amount / Base Price) * 100
     */
    calculateOfferMetrics(basePriceInput, proposedOfferPriceInput, rules = {}) {
        const basePrice = new client_1.Prisma.Decimal(basePriceInput);
        const offerPrice = new client_1.Prisma.Decimal(proposedOfferPriceInput);
        if (basePrice.lte(0)) {
            throw new app_error_1.BadRequestError('Base price must be greater than zero', 'INVALID_BASE_PRICE');
        }
        if (offerPrice.lte(0)) {
            throw new app_error_1.BadRequestError('Proposed offer price must be greater than zero', 'INVALID_OFFER_PRICE');
        }
        if (offerPrice.decimalPlaces() > 2) {
            throw new app_error_1.BadRequestError('Proposed offer price cannot have more than 2 decimal places', 'EXCESSIVE_DECIMAL_PRECISION');
        }
        if (offerPrice.gt(basePrice)) {
            throw new app_error_1.BadRequestError(`Proposed offer price (₹${offerPrice.toFixed(2)}) cannot exceed approved base price (₹${basePrice.toFixed(2)})`, 'OFFER_EXCEEDS_BASE_PRICE');
        }
        const minAllowed = new client_1.Prisma.Decimal(rules.minAllowedPrice ?? 5);
        if (offerPrice.lt(minAllowed)) {
            throw new app_error_1.BadRequestError(`Proposed offer price (₹${offerPrice.toFixed(2)}) is below the minimum permitted service price of ₹${minAllowed.toFixed(2)}`, 'BELOW_MINIMUM_PRICE');
        }
        const discountAmount = basePrice.minus(offerPrice).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        const discountPercentage = discountAmount
            .div(basePrice)
            .mul(100)
            .toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        const maxDiscount = new client_1.Prisma.Decimal(rules.maxDiscountPercentage ?? 80);
        if (discountPercentage.gt(maxDiscount)) {
            throw new app_error_1.BadRequestError(`Discount of ${discountPercentage.toFixed(2)}% exceeds maximum permitted discount of ${maxDiscount.toFixed(2)}%`, 'DISCOUNT_EXCEEDS_MAXIMUM');
        }
        return {
            basePrice: basePrice.toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP),
            offerPrice: offerPrice.toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP),
            discountAmount,
            discountPercentage
        };
    }
    /**
     * Determines whether an approved offer is currently effective based on effectiveFrom/effectiveUntil.
     */
    isOfferCurrentlyEffective(params) {
        if (params.isActive === false)
            return false;
        if (params.offerPrice === null || params.offerPrice === undefined)
            return false;
        const offerDec = new client_1.Prisma.Decimal(params.offerPrice);
        if (offerDec.lte(0))
            return false;
        const now = params.now || new Date();
        if (params.effectiveFrom && params.effectiveFrom.getTime() > now.getTime()) {
            return false;
        }
        if (params.effectiveUntil && params.effectiveUntil.getTime() <= now.getTime()) {
            return false;
        }
        return true;
    }
    /**
     * Resolves the customer-facing pricing view from an approved astrologer_service_pricing row.
     * Automatically hides expired or future-dated offers.
     */
    resolveCustomerServicePricing(row, now = new Date()) {
        const baseDec = new client_1.Prisma.Decimal(row.base_price).toDecimalPlaces(2);
        const offerEffective = this.isOfferCurrentlyEffective({
            offerPrice: row.offer_price,
            isActive: row.is_active,
            effectiveFrom: row.effective_from,
            effectiveUntil: row.effective_until,
            now
        });
        let offerDec = null;
        let discountAmountDec = new client_1.Prisma.Decimal(0);
        let discountPercentDec = new client_1.Prisma.Decimal(0);
        let displayDec = baseDec;
        if (offerEffective && row.offer_price !== null && row.offer_price !== undefined) {
            offerDec = new client_1.Prisma.Decimal(row.offer_price).toDecimalPlaces(2);
            if (offerDec.lt(baseDec)) {
                discountAmountDec = baseDec.minus(offerDec).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
                discountPercentDec = discountAmountDec
                    .div(baseDec)
                    .mul(100)
                    .toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
            }
            displayDec = offerDec;
        }
        const defaultNames = {
            CHAT: 'Chat Consultation',
            VOICE_CALL: 'Voice Call Consultation',
            VIDEO_CALL: 'Video Call Consultation',
            LIVE_CONSULTATION: 'Live Consultation'
        };
        return {
            serviceType: row.service_type,
            serviceCode: row.service_master?.service_code || row.service_type,
            serviceName: row.service_master?.service_name || defaultNames[row.service_type] || row.service_type,
            serviceMasterId: row.service_master_id ?? null,
            currency: row.currency || 'INR',
            pricingUnit: row.pricing_unit || 'PER_MINUTE',
            basePrice: Number(baseDec.toFixed(2)),
            offerPrice: offerDec ? Number(offerDec.toFixed(2)) : null,
            discountAmount: Number(discountAmountDec.toFixed(2)),
            discountPercentage: Number(discountPercentDec.toFixed(2)),
            isOfferActive: offerEffective,
            displayPrice: Number(displayDec.toFixed(2)),
            isActive: row.is_active,
            effectiveFrom: row.effective_from ? row.effective_from.toISOString() : null,
            effectiveUntil: row.effective_until ? row.effective_until.toISOString() : null
        };
    }
    /**
     * Produces an authoritative immutable ConsultationPricingSnapshot to lock on booking/consultation start.
     * Always charges approved active offerPrice when effective; otherwise basePrice.
     */
    buildConsultationPricingSnapshot(row, now = new Date()) {
        const view = this.resolveCustomerServicePricing(row, now);
        const usingOffer = view.isOfferActive && view.offerPrice !== null;
        return {
            serviceType: view.serviceType,
            basePrice: view.basePrice,
            offerPrice: usingOffer ? view.offerPrice : null,
            chargedPrice: view.displayPrice,
            discountAmount: usingOffer ? view.discountAmount : 0,
            discountPercentage: usingOffer ? view.discountPercentage : 0,
            currency: view.currency,
            pricingUnit: view.pricingUnit,
            pricingType: usingOffer ? 'APPROVED_OFFER' : 'BASE_PRICE',
            pricingRequestId: usingOffer ? (row.active_request_id ?? null) : null,
            lockedAt: now.toISOString()
        };
    }
}
exports.PricingCalculatorService = PricingCalculatorService;
exports.pricingCalculatorService = new PricingCalculatorService();
