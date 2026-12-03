import { Prisma } from '@prisma/client';
import { pricingCalculatorService } from '../../src/modules/astrologer-pricing/services/pricing-calculator.service';

describe('PricingCalculatorService (Unit - Decimal Financial Arithmetic)', () => {
  it('computes exact discount amount and percentage for ₹100 base -> ₹80 offer', () => {
    const metrics = pricingCalculatorService.calculateOfferMetrics(100, 80);
    expect(Number(metrics.basePrice)).toBe(100);
    expect(Number(metrics.offerPrice)).toBe(80);
    expect(Number(metrics.discountAmount)).toBe(20);
    expect(Number(metrics.discountPercentage)).toBe(20);
  });

  it('handles repeating decimals cleanly without IEEE-754 drift (₹30 -> ₹20 = 33.33%)', () => {
    const metrics = pricingCalculatorService.calculateOfferMetrics(30, 20);
    expect(Number(metrics.discountAmount)).toBe(10);
    expect(Number(metrics.discountPercentage)).toBe(33.33);
  });

  it('rejects offer price <= 0 or > basePrice', () => {
    expect(() => pricingCalculatorService.calculateOfferMetrics(100, 0)).toThrow();
    expect(() => pricingCalculatorService.calculateOfferMetrics(100, -10)).toThrow();
    expect(() => pricingCalculatorService.calculateOfferMetrics(100, 120)).toThrow();
  });

  it('rejects excessive decimal precision (>2 decimal places)', () => {
    expect(() => pricingCalculatorService.calculateOfferMetrics(100, 79.999)).toThrow();
  });

  it('enforces minimum allowed price and maximum discount percentage rules', () => {
    expect(() =>
      pricingCalculatorService.calculateOfferMetrics(100, 3, { minAllowedPrice: 5 })
    ).toThrow();
    expect(() =>
      pricingCalculatorService.calculateOfferMetrics(100, 10, { maxDiscountPercentage: 80 })
    ).toThrow();
  });

  it('respects effectiveFrom and effectiveUntil dates for customer pricing view', () => {
    const now = new Date('2026-12-03T12:00:00.000Z');

    // Future offer not yet active -> returns base price
    const futureView = pricingCalculatorService.resolveCustomerServicePricing(
      {
        service_type: 'CHAT',
        base_price: new Prisma.Decimal(100),
        offer_price: new Prisma.Decimal(80),
        currency: 'INR',
        is_active: true,
        effective_from: new Date('2026-12-04T00:00:00.000Z'),
        effective_until: null
      },
      now
    );
    expect(futureView.isOfferActive).toBe(false);
    expect(futureView.offerPrice).toBeNull();
    expect(futureView.displayPrice).toBe(100);
    expect(futureView.discountPercentage).toBe(0);

    // Expired offer -> returns base price
    const expiredView = pricingCalculatorService.resolveCustomerServicePricing(
      {
        service_type: 'CHAT',
        base_price: new Prisma.Decimal(100),
        offer_price: new Prisma.Decimal(80),
        currency: 'INR',
        is_active: true,
        effective_from: new Date('2026-12-01T00:00:00.000Z'),
        effective_until: new Date('2026-12-03T11:59:59.000Z')
      },
      now
    );
    expect(expiredView.isOfferActive).toBe(false);
    expect(expiredView.displayPrice).toBe(100);

    // Active approved offer -> returns offer price & 20% discount
    const activeView = pricingCalculatorService.resolveCustomerServicePricing(
      {
        service_type: 'CHAT',
        base_price: new Prisma.Decimal(100),
        offer_price: new Prisma.Decimal(80),
        currency: 'INR',
        is_active: true,
        effective_from: new Date('2026-12-01T00:00:00.000Z'),
        effective_until: new Date('2026-12-10T00:00:00.000Z')
      },
      now
    );
    expect(activeView.isOfferActive).toBe(true);
    expect(activeView.offerPrice).toBe(80);
    expect(activeView.displayPrice).toBe(80);
    expect(activeView.discountAmount).toBe(20);
    expect(activeView.discountPercentage).toBe(20);
  });

  it('builds authoritative consultation snapshot charging offerPrice when active and basePrice otherwise', () => {
    const now = new Date('2026-12-03T12:00:00.000Z');
    const offerSnap = pricingCalculatorService.buildConsultationPricingSnapshot(
      {
        service_type: 'CHAT',
        base_price: new Prisma.Decimal(100),
        offer_price: new Prisma.Decimal(80),
        currency: 'INR',
        is_active: true,
        active_request_id: 'req-uuid-1'
      },
      now
    );
    expect(offerSnap.chargedPrice).toBe(80);
    expect(offerSnap.pricingType).toBe('APPROVED_OFFER');
    expect(offerSnap.pricingRequestId).toBe('req-uuid-1');

    const baseSnap = pricingCalculatorService.buildConsultationPricingSnapshot(
      {
        service_type: 'VOICE_CALL',
        base_price: new Prisma.Decimal(150),
        offer_price: null,
        currency: 'INR',
        is_active: true
      },
      now
    );
    expect(baseSnap.chargedPrice).toBe(150);
    expect(baseSnap.pricingType).toBe('BASE_PRICE');
    expect(baseSnap.offerPrice).toBeNull();
  });
});
