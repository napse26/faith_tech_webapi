import { refundCalculationService } from '../../src/modules/refunds/services/refund-calculation.service';
import { RefundConfigurationView } from '../../src/modules/refunds/types/refund.types';

function makeConfig(overrides?: Partial<{
  bankEnabled: boolean;
  bankMin: number;
  bankMax: number;
  bankPolicy: 'REJECT_METHOD' | 'SPLIT_REFUND' | 'ADMIN_REVIEW';
  walletEnabled: boolean;
  walletMin: number;
  walletMax: number;
  walletPolicy: 'REJECT_METHOD' | 'SPLIT_REFUND' | 'ADMIN_REVIEW';
}>): RefundConfigurationView {
  return {
    id: 'cfg-1',
    currency: 'INR',
    updatedBy: 1,
    updatedAt: '2026-12-03T10:00:00.000Z',
    bankRefund: {
      enabled: overrides?.bankEnabled ?? true,
      minimumAmount: overrides?.bankMin ?? 100,
      maximumAmount: overrides?.bankMax ?? 10000,
      maximumPolicy: overrides?.bankPolicy ?? 'ADMIN_REVIEW',
      processingMode: 'GATEWAY_ORIGINAL_SOURCE',
      processingDays: 5,
      currency: 'INR'
    },
    walletRefund: {
      enabled: overrides?.walletEnabled ?? true,
      minimumAmount: overrides?.walletMin ?? 10,
      maximumAmount: overrides?.walletMax ?? 20000,
      maximumPolicy: overrides?.walletPolicy ?? 'ADMIN_REVIEW',
      processingMode: 'INSTANT_WALLET_CREDIT',
      currency: 'INR'
    }
  };
}

describe('RefundCalculationService (Unit - Dynamic Limit & Policy Evaluation)', () => {
  const now = new Date('2026-12-03T10:00:00.000Z');
  const futureSlot = new Date('2026-12-05T10:00:00.000Z'); // 48h out (> 24h cutoff)
  const lateSlot = new Date('2026-12-03T18:00:00.000Z'); // 8h out (< 24h cutoff -> 25% fee)

  it('1. Bank refund below minimum (₹50 < ₹100) marks BANK ineligible while WALLET remains eligible', () => {
    const res = refundCalculationService.calculateBookingRefund(
      { bookingId: 'b1', bookingNumber: 'BK1', bookingStatus: 'CONFIRMED', paidAmount: 50, cutoffHours: 24, slotDateTime: futureSlot, now },
      makeConfig()
    );
    const bank = res.refundOptions.find((o) => o.method === 'BANK_ACCOUNT')!;
    const wallet = res.refundOptions.find((o) => o.method === 'WALLET')!;

    expect(bank.eligible).toBe(false);
    expect(bank.reasonCode).toBe('BELOW_MINIMUM_REFUND_AMOUNT');
    expect(wallet.eligible).toBe(true);
    expect(wallet.refundAmount).toBe(50);
  });

  it('2 & 3 & 4. Bank refund at minimum (₹100), within range (₹500), and at maximum (₹10000) are eligible', () => {
    for (const amt of [100, 500, 10000]) {
      const res = refundCalculationService.calculateBookingRefund(
        { bookingId: 'b', bookingNumber: 'BK', bookingStatus: 'CONFIRMED', paidAmount: amt, cutoffHours: 24, slotDateTime: futureSlot, now },
        makeConfig()
      );
      const bank = res.refundOptions.find((o) => o.method === 'BANK_ACCOUNT')!;
      expect(bank.eligible).toBe(true);
      expect(bank.refundAmount).toBe(amt);
      expect(bank.requiresAdminReview).toBe(false);
    }
  });

  it('5. Bank refund above maximum preserves full entitlement under ADMIN_REVIEW, SPLIT_REFUND, and blocks under REJECT_METHOD', () => {
    const adminReview = refundCalculationService.calculateBookingRefund(
      { bookingId: 'b', bookingNumber: 'BK', bookingStatus: 'CONFIRMED', paidAmount: 15000, cutoffHours: 24, slotDateTime: futureSlot, now },
      makeConfig({ bankPolicy: 'ADMIN_REVIEW' })
    );
    const bankAR = adminReview.refundOptions.find((o) => o.method === 'BANK_ACCOUNT')!;
    expect(bankAR.eligible).toBe(true);
    expect(bankAR.requiresAdminReview).toBe(true);
    expect(bankAR.refundAmount).toBe(15000);
    expect(bankAR.remainingAmount).toBe(15000);

    const splitRes = refundCalculationService.calculateBookingRefund(
      { bookingId: 'b', bookingNumber: 'BK', bookingStatus: 'CONFIRMED', paidAmount: 15000, cutoffHours: 24, slotDateTime: futureSlot, now },
      makeConfig({ bankPolicy: 'SPLIT_REFUND' })
    );
    const bankSplit = splitRes.refundOptions.find((o) => o.method === 'BANK_ACCOUNT')!;
    expect(bankSplit.eligible).toBe(true);
    expect(bankSplit.isSplitRefund).toBe(true);
    expect(bankSplit.immediateAmount).toBe(10000);
    expect(bankSplit.remainingAmount).toBe(5000);

    const rejectRes = refundCalculationService.calculateBookingRefund(
      { bookingId: 'b', bookingNumber: 'BK', bookingStatus: 'CONFIRMED', paidAmount: 15000, cutoffHours: 24, slotDateTime: futureSlot, now },
      makeConfig({ bankPolicy: 'REJECT_METHOD' })
    );
    const bankRej = rejectRes.refundOptions.find((o) => o.method === 'BANK_ACCOUNT')!;
    expect(bankRej.eligible).toBe(false);
    expect(bankRej.reasonCode).toBe('EXCEEDS_MAXIMUM_REFUND_AMOUNT');
  });

  it('6, 7, 8. Wallet refund below min (₹5), within range (₹500), and above max (₹25000) behave accurately', () => {
    const low = refundCalculationService.calculateBookingRefund(
      { bookingId: 'b', bookingNumber: 'BK', bookingStatus: 'CONFIRMED', paidAmount: 5, cutoffHours: 24, slotDateTime: futureSlot, now },
      makeConfig()
    );
    expect(low.refundOptions.find((o) => o.method === 'WALLET')!.eligible).toBe(false);
    expect(low.refundOptions.find((o) => o.method === 'WALLET')!.reasonCode).toBe('BELOW_MINIMUM_REFUND_AMOUNT');

    const mid = refundCalculationService.calculateBookingRefund(
      { bookingId: 'b', bookingNumber: 'BK', bookingStatus: 'CONFIRMED', paidAmount: 500, cutoffHours: 24, slotDateTime: futureSlot, now },
      makeConfig()
    );
    expect(mid.refundOptions.find((o) => o.method === 'WALLET')!.eligible).toBe(true);

    const high = refundCalculationService.calculateBookingRefund(
      { bookingId: 'b', bookingNumber: 'BK', bookingStatus: 'CONFIRMED', paidAmount: 25000, cutoffHours: 24, slotDateTime: futureSlot, now },
      makeConfig({ walletPolicy: 'SPLIT_REFUND' })
    );
    const walletHigh = high.refundOptions.find((o) => o.method === 'WALLET')!;
    expect(walletHigh.eligible).toBe(true);
    expect(walletHigh.immediateAmount).toBe(20000);
    expect(walletHigh.remainingAmount).toBe(5000);
  });

  it('9, 10, 11. Respects bank disabled, wallet disabled, and both disabled', () => {
    const bankOff = refundCalculationService.calculateBookingRefund(
      { bookingId: 'b', bookingNumber: 'BK', bookingStatus: 'CONFIRMED', paidAmount: 500, cutoffHours: 24, slotDateTime: futureSlot, now },
      makeConfig({ bankEnabled: false, walletEnabled: true })
    );
    expect(bankOff.refundOptions.find((o) => o.method === 'BANK_ACCOUNT')!.reasonCode).toBe('METHOD_DISABLED');
    expect(bankOff.refundOptions.find((o) => o.method === 'WALLET')!.eligible).toBe(true);

    const walletOff = refundCalculationService.calculateBookingRefund(
      { bookingId: 'b', bookingNumber: 'BK', bookingStatus: 'CONFIRMED', paidAmount: 500, cutoffHours: 24, slotDateTime: futureSlot, now },
      makeConfig({ bankEnabled: true, walletEnabled: false })
    );
    expect(walletOff.refundOptions.find((o) => o.method === 'WALLET')!.reasonCode).toBe('METHOD_DISABLED');
    expect(walletOff.refundOptions.find((o) => o.method === 'BANK_ACCOUNT')!.eligible).toBe(true);

    const bothOff = refundCalculationService.calculateBookingRefund(
      { bookingId: 'b', bookingNumber: 'BK', bookingStatus: 'CONFIRMED', paidAmount: 500, cutoffHours: 24, slotDateTime: futureSlot, now },
      makeConfig({ bankEnabled: false, walletEnabled: false })
    );
    expect(bothOff.refundOptions.every((o) => !o.eligible)).toBe(true);
  });

  it('applies existing 25% cancellation fee inside cutoff window and ₹0 refund for unpaid bookings', () => {
    const late = refundCalculationService.calculateBookingRefund(
      { bookingId: 'b', bookingNumber: 'BK', bookingStatus: 'CONFIRMED', paidAmount: 1000, cutoffHours: 24, slotDateTime: lateSlot, now },
      makeConfig()
    );
    expect(late.cancellationFee).toBe(250);
    expect(late.eligibleRefundAmount).toBe(750);

    const unpaid = refundCalculationService.calculateBookingRefund(
      { bookingId: 'b', bookingNumber: 'BK', bookingStatus: 'PENDING_PAYMENT', paidAmount: 1000, cutoffHours: 24, slotDateTime: futureSlot, now },
      makeConfig()
    );
    expect(unpaid.paidAmount).toBe(0);
    expect(unpaid.eligibleRefundAmount).toBe(0);
  });
});
