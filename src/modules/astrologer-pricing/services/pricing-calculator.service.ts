import { Prisma } from '@prisma/client';
import { BadRequestError } from '../../../common/errors/app-error';
import {
  ConsultationPricingSnapshot,
  CustomerServicePricingView
} from '../types/pricing.types';

export interface OfferValidationRules {
  minAllowedPrice?: number;
  maxDiscountPercentage?: number;
}

export interface CalculatedOfferMetrics {
  basePrice: Prisma.Decimal;
  offerPrice: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  discountPercentage: Prisma.Decimal;
}

const SERVICE_ALIASES: Record<string, string> = {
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
export class PricingCalculatorService {
  /**
   * Normalizes service type aliases (e.g., CALL -> VOICE_CALL, VIDEO -> VIDEO_CALL).
   */
  normalizeServiceType(input: string): string {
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
  calculateOfferMetrics(
    basePriceInput: Prisma.Decimal | number | string,
    proposedOfferPriceInput: Prisma.Decimal | number | string,
    rules: OfferValidationRules = {}
  ): CalculatedOfferMetrics {
    const basePrice = new Prisma.Decimal(basePriceInput);
    const offerPrice = new Prisma.Decimal(proposedOfferPriceInput);

    if (basePrice.lte(0)) {
      throw new BadRequestError('Base price must be greater than zero', 'INVALID_BASE_PRICE');
    }

    if (offerPrice.lte(0)) {
      throw new BadRequestError('Proposed offer price must be greater than zero', 'INVALID_OFFER_PRICE');
    }

    if (offerPrice.decimalPlaces() > 2) {
      throw new BadRequestError(
        'Proposed offer price cannot have more than 2 decimal places',
        'EXCESSIVE_DECIMAL_PRECISION'
      );
    }

    if (offerPrice.gt(basePrice)) {
      throw new BadRequestError(
        `Proposed offer price (₹${offerPrice.toFixed(2)}) cannot exceed approved base price (₹${basePrice.toFixed(2)})`,
        'OFFER_EXCEEDS_BASE_PRICE'
      );
    }

    const minAllowed = new Prisma.Decimal(rules.minAllowedPrice ?? 5);
    if (offerPrice.lt(minAllowed)) {
      throw new BadRequestError(
        `Proposed offer price (₹${offerPrice.toFixed(2)}) is below the minimum permitted service price of ₹${minAllowed.toFixed(2)}`,
        'BELOW_MINIMUM_PRICE'
      );
    }

    const discountAmount = basePrice.minus(offerPrice).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const discountPercentage = discountAmount
      .div(basePrice)
      .mul(100)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    const maxDiscount = new Prisma.Decimal(rules.maxDiscountPercentage ?? 80);
    if (discountPercentage.gt(maxDiscount)) {
      throw new BadRequestError(
        `Discount of ${discountPercentage.toFixed(2)}% exceeds maximum permitted discount of ${maxDiscount.toFixed(2)}%`,
        'DISCOUNT_EXCEEDS_MAXIMUM'
      );
    }

    return {
      basePrice: basePrice.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
      offerPrice: offerPrice.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
      discountAmount,
      discountPercentage
    };
  }

  /**
   * Determines whether an approved offer is currently effective based on effectiveFrom/effectiveUntil.
   */
  isOfferCurrentlyEffective(params: {
    offerPrice: Prisma.Decimal | number | null | undefined;
    isActive?: boolean;
    effectiveFrom?: Date | null;
    effectiveUntil?: Date | null;
    now?: Date;
  }): boolean {
    if (params.isActive === false) return false;
    if (params.offerPrice === null || params.offerPrice === undefined) return false;

    const offerDec = new Prisma.Decimal(params.offerPrice);
    if (offerDec.lte(0)) return false;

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
  resolveCustomerServicePricing(
    row: {
      service_type: string;
      service_master_id?: number | null;
      base_price: Prisma.Decimal | number;
      offer_price: Prisma.Decimal | number | null;
      currency: string;
      pricing_unit?: string | null;
      is_active: boolean;
      effective_from?: Date | null;
      effective_until?: Date | null;
      service_master?: { service_name: string; service_code?: string | null } | null;
    },
    now = new Date()
  ): CustomerServicePricingView {
    const baseDec = new Prisma.Decimal(row.base_price).toDecimalPlaces(2);
    const offerEffective = this.isOfferCurrentlyEffective({
      offerPrice: row.offer_price,
      isActive: row.is_active,
      effectiveFrom: row.effective_from,
      effectiveUntil: row.effective_until,
      now
    });

    let offerDec: Prisma.Decimal | null = null;
    let discountAmountDec = new Prisma.Decimal(0);
    let discountPercentDec = new Prisma.Decimal(0);
    let displayDec = baseDec;

    if (offerEffective && row.offer_price !== null && row.offer_price !== undefined) {
      offerDec = new Prisma.Decimal(row.offer_price).toDecimalPlaces(2);
      if (offerDec.lt(baseDec)) {
        discountAmountDec = baseDec.minus(offerDec).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        discountPercentDec = discountAmountDec
          .div(baseDec)
          .mul(100)
          .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      }
      displayDec = offerDec;
    }

    const defaultNames: Record<string, string> = {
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
  buildConsultationPricingSnapshot(
    row: {
      service_type: string;
      base_price: Prisma.Decimal | number;
      offer_price: Prisma.Decimal | number | null;
      currency: string;
      pricing_unit?: string | null;
      is_active: boolean;
      effective_from?: Date | null;
      effective_until?: Date | null;
      active_request_id?: string | null;
    },
    now = new Date()
  ): ConsultationPricingSnapshot {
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

export const pricingCalculatorService = new PricingCalculatorService();
