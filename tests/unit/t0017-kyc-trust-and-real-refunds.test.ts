import { Prisma } from '@prisma/client';
import { partnerService } from '../../src/modules/partner/partner.service';
import { paymentGatewayRefundService } from '../../src/modules/refunds/services/payment-gateway-refund.service';
import { refundService } from '../../src/modules/refunds/services/refund.service';
import { poojaService } from '../../src/modules/poojas/pooja.service';
import { prisma } from '../../src/config/database';
import { env } from '../../src/config/env';
import * as razorpayClientModule from '../../src/integrations/razorpay/razorpay.client';

describe('T-0017: Reject Client-Forged KYC Flag & Real Pooja/Gateway Refund Execution (G-07, G-08)', () => {
  const origKeyId = env.RAZORPAY_KEY_ID;
  const origKeySecret = env.RAZORPAY_KEY_SECRET;

  afterEach(() => {
    jest.restoreAllMocks();
    (env as any).RAZORPAY_KEY_ID = origKeyId;
    (env as any).RAZORPAY_KEY_SECRET = origKeySecret;
  });

  describe('G-08: Reject Client-Forged digilockerVerified Flag', () => {
    it('ignores client-submitted digilockerVerified: true and forces verification_status = PENDING', async () => {
      jest.spyOn(prisma.astrologers, 'findUnique').mockResolvedValue({
        astrologer_id: 55n,
        user_id: 505n,
        astrologer_kyc: []
      } as any);

      const kycCreateSpy = jest.spyOn(prisma.astrologer_kyc, 'create').mockImplementation(
        ((args: any) =>
          Promise.resolve({
            astrologer_kyc_id: 900n,
            ...args.data,
            digilocker_verified: false
          })) as any
      );

      const res = await partnerService.updateKycAndBank(505n, {
        panNumber: 'ABCPS1234F',
        aadhaarMasked: 'XXXX-XXXX-9999',
        digilockerVerified: true
      } as any);

      const createPayload = kycCreateSpy.mock.calls[0][0].data as any;
      expect(createPayload.digilocker_verified).toBeUndefined();
      expect(createPayload.digilocker_verified_at).toBeUndefined();
      expect(createPayload.verification_status).toBe('PENDING');
      expect(res.digilockerVerified).toBe(false);
      expect(res.verificationStatus).toBe('PENDING');
    });
  });

  describe('G-07: Real Razorpay Refunds SDK & Pooja Admin Refund Delegation', () => {
    it('fails closed when Razorpay is unconfigured or paymentId is not a real pay_* ID (zero fabricated rfnd_*)', async () => {
      jest.spyOn(razorpayClientModule, 'isRazorpayConfigured').mockReturnValue(false);

      const resUnconfigured = await paymentGatewayRefundService.submitRefundToOriginalSource({
        paymentId: 'pay_real12345',
        amount: 250,
        currency: 'INR',
        idempotencyKey: 'idem-1',
        bookingId: 'bk-1'
      });

      expect(resUnconfigured.submitted).toBe(false);
      expect(resUnconfigured.gatewayRefundId).toBeNull();
      expect(resUnconfigured.status).toBe('FAILED');

      jest.spyOn(razorpayClientModule, 'isRazorpayConfigured').mockReturnValue(true);
      const resInvalidId = await paymentGatewayRefundService.submitRefundToOriginalSource({
        paymentId: 'WALLET_TXN_123',
        amount: 250,
        currency: 'INR',
        idempotencyKey: 'idem-2',
        bookingId: 'bk-1'
      });
      expect(resInvalidId.submitted).toBe(false);
      expect(resInvalidId.gatewayRefundId).toBeNull();
      expect(resInvalidId.status).toBe('FAILED');
    });

    it('calls real razorpay.payments.refund(paymentId, { amount: paise }) and returns real gateway refund ID', async () => {
      const rzpRefundMock = jest.fn().mockResolvedValue({
        id: 'rfnd_LiveRzp987654',
        status: 'processed'
      });
      jest.spyOn(razorpayClientModule, 'isRazorpayConfigured').mockReturnValue(true);
      jest.spyOn(razorpayClientModule, 'getRazorpayClient').mockReturnValue({
        payments: { refund: rzpRefundMock }
      } as any);

      const res = await paymentGatewayRefundService.submitRefundToOriginalSource({
        paymentId: 'pay_LiveOrder123',
        amount: 501.5,
        currency: 'INR',
        idempotencyKey: 'idem-3',
        bookingId: 'bk-501',
        reason: 'Temple priest unavailable'
      });

      expect(rzpRefundMock).toHaveBeenCalledWith('pay_LiveOrder123', {
        amount: 50150,
        notes: expect.objectContaining({
          bookingId: 'bk-501',
          idempotencyKey: 'idem-3'
        })
      });
      expect(res.submitted).toBe(true);
      expect(res.gatewayRefundId).toBe('rfnd_LiveRzp987654');
      expect(res.status).toBe('PROCESSING');
    });

    it('delegates poojaService.adminProcessRefund into refundService.initiateAdminBookingRefund', async () => {
      const delegateSpy = jest
        .spyOn(refundService, 'initiateAdminBookingRefund')
        .mockResolvedValue({
          bookingId: 'bk-99',
          refundId: 'ref-uuid-99',
          refundMethod: 'WALLET',
          refundAmount: 500,
          processedAmount: 500,
          remainingAmount: 0,
          refundStatus: 'SUCCESS',
          paymentGatewayRefundId: null,
          walletTransactionId: 444,
          message: 'Booking refund credited to customer wallet'
        });

      const res = await poojaService.adminProcessRefund('bk-99', 500, 1n, 'Admin refund');

      expect(delegateSpy).toHaveBeenCalledWith({
        bookingId: 'bk-99',
        refundAmount: 500,
        adminUserId: 1n,
        reason: 'Admin refund'
      });
      expect(res.refundStatus).toBe('SUCCESS');
      expect(res.walletTransactionId).toBe(444);
    });

    it('handleGatewayRefundWebhook transitions PROCESSING refund to SUCCESS idempotently', async () => {
      const bookingUpdateMock = jest.fn().mockResolvedValue({ count: 1 });
      const auditCreateMock = jest.fn().mockResolvedValue({});

      const refundRow = {
        id: 'ref-uuid-1',
        booking_id: 'bk-1',
        customer_id: 22n,
        status: 'PROCESSING',
        eligible_refund_amount: new Prisma.Decimal('500.00'),
        processed_amount: new Prisma.Decimal('0.00'),
        remaining_amount: new Prisma.Decimal('500.00'),
        currency: 'INR',
        refund_method: 'BANK_ACCOUNT'
      };

      jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        return cb({
          $queryRaw: jest.fn().mockResolvedValue([{ id: 'ref-uuid-1' }]),
          booking_refund_requests: {
            findFirst: jest.fn().mockResolvedValue(refundRow),
            findUnique: jest.fn().mockResolvedValue(refundRow),
            update: jest.fn().mockResolvedValue({
              ...refundRow,
              status: 'SUCCESS',
              processed_amount: new Prisma.Decimal('500.00'),
              remaining_amount: new Prisma.Decimal('0.00')
            })
          },
          pooja_bookings: { updateMany: bookingUpdateMock },
          refund_audit_logs: { create: auditCreateMock }
        });
      });

      const res = await refundService.handleGatewayRefundWebhook({
        gatewayRefundId: 'rfnd_LiveRzp987654',
        eventType: 'refund.processed',
        amountRupees: 500
      });

      expect(res).toMatchObject({
        matched: true,
        alreadyFinalized: false,
        refund: expect.objectContaining({
          status: 'SUCCESS'
        })
      });
      expect(bookingUpdateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'REFUNDED', refund_status: 'SUCCESS' })
        })
      );
      expect(auditCreateMock).toHaveBeenCalledTimes(1);
    });
  });
});
