import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { topupOrderSchema } from '../../src/modules/wallet/wallet.schemas';
import { simulatePaymentSchema } from '../../src/modules/poojas/pooja.schemas';
import { walletService } from '../../src/modules/wallet/wallet.service';
import { walletLedgerService } from '../../src/modules/wallet/wallet-ledger.service';
import { paymentController } from '../../src/modules/payments/payment.controller';
import { poojaService } from '../../src/modules/poojas/pooja.service';
import { prisma } from '../../src/config/database';
import { env } from '../../src/config/env';
import * as razorpayClientModule from '../../src/integrations/razorpay/razorpay.client';

describe('T-0012: Payment Gateway Security, Webhook HMAC, 18% GST-on-Top & Pooja Payment Verification', () => {
  const originalKeyId = env.RAZORPAY_KEY_ID;
  const originalKeySecret = env.RAZORPAY_KEY_SECRET;
  const originalWebhookSecret = env.RAZORPAY_WEBHOOK_SECRET;

  afterEach(() => {
    jest.restoreAllMocks();
    (env as any).RAZORPAY_KEY_ID = originalKeyId;
    (env as any).RAZORPAY_KEY_SECRET = originalKeySecret;
    (env as any).RAZORPAY_WEBHOOK_SECRET = originalWebhookSecret;
  });

  describe('G-01: Gateway Restriction & Fail-Closed Razorpay Order Creation + 18% GST on Top (D-0005)', () => {
    it('rejects CASHFREE and PAYTM at schema validation boundary', () => {
      expect(() =>
        topupOrderSchema.parse({ amount: 100, paymentGateway: 'PAYTM' })
      ).toThrow();
      expect(() =>
        topupOrderSchema.parse({ amount: 100, payment_gateway: 'CASHFREE' })
      ).toThrow();
      const valid = topupOrderSchema.parse({ amount: 100, paymentGateway: 'RAZORPAY' });
      expect(valid.paymentGateway).toBe('RAZORPAY');
    });

    it('fails closed (503) in createTopupOrder when Razorpay credentials are not configured', async () => {
      jest.spyOn(razorpayClientModule, 'isRazorpayConfigured').mockReturnValue(false);

      await expect(
        walletService.createTopupOrder(1n, { amount: 100, paymentGateway: 'RAZORPAY' })
      ).rejects.toMatchObject({
        statusCode: 503,
        errorCode: 'PAYMENT_GATEWAY_NOT_CONFIGURED'
      });
    });

    it('computes 18% GST ON TOP (₹100 base -> ₹118 payable / 11800 paise Razorpay order) and persists GST split', async () => {
      (env as any).RAZORPAY_KEY_ID = 'rzp_test_key';
      (env as any).RAZORPAY_KEY_SECRET = 'rzp_test_secret';

      jest.spyOn(razorpayClientModule, 'isRazorpayConfigured').mockReturnValue(true);
      const rzpCreateMock = jest.fn().mockResolvedValue({ id: 'order_RzpTest118' });
      jest.spyOn(razorpayClientModule, 'getRazorpayClient').mockReturnValue({
        orders: { create: rzpCreateMock }
      } as any);

      jest.spyOn(walletService, 'getOrCreateWallet').mockResolvedValue({
        wallet_id: 10n,
        user_id: 1n,
        status: 'ACTIVE',
        balance: new Prisma.Decimal(0)
      } as any);
      jest.spyOn(walletService, 'getLimits').mockResolvedValue({
        min_recharge_amount: 10,
        max_recharge_amount: 50000
      } as any);
      jest.spyOn(prisma, '$queryRaw').mockResolvedValue([]);

      const orderCreateSpy = jest.spyOn(prisma.payment_orders, 'create').mockImplementation(
        ((args: any) =>
          Promise.resolve({
            ...args.data,
            created_at: new Date(),
            updated_at: new Date()
          })) as any
      );

      const res = await walletService.createTopupOrder(1n, { amount: 100, paymentGateway: 'RAZORPAY' });

      expect(rzpCreateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 11800,
          currency: 'INR'
        })
      );
      expect(orderCreateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            amount: new Prisma.Decimal('100.00'),
            base_amount: new Prisma.Decimal('100.00'),
            gst_percentage: new Prisma.Decimal('18.00'),
            gst_amount: new Prisma.Decimal('18.00'),
            total_payable: new Prisma.Decimal('118.00'),
            gateway_order_id: 'order_RzpTest118'
          })
        })
      );
      expect(res.base_amount).toBe(100);
      expect(res.gst_percentage).toBe(18);
      expect(res.gst_amount).toBe(18);
      expect(res.total_payable).toBe(118);
      expect(res.amount).toBe(118);
    });

    it('ignores forged client skipSignatureCheck in verifyTopupPayment and rejects invalid HMAC signature', async () => {
      (env as any).RAZORPAY_KEY_ID = 'rzp_test_key';
      (env as any).RAZORPAY_KEY_SECRET = 'rzp_test_secret';

      jest.spyOn(prisma.payment_orders, 'findFirst').mockResolvedValue({
        order_id: 'ORDER_1',
        user_id: 1n,
        wallet_id: 10n,
        amount: new Prisma.Decimal('100.00'),
        base_amount: new Prisma.Decimal('100.00'),
        gst_percentage: new Prisma.Decimal('18.00'),
        gst_amount: new Prisma.Decimal('18.00'),
        total_payable: new Prisma.Decimal('118.00'),
        bonus_amount: new Prisma.Decimal('0.00'),
        payment_gateway: 'RAZORPAY',
        gateway_order_id: 'order_RzpTest118',
        status: 'CREATED',
        currency: 'INR',
        notes: {}
      } as any);

      // Even if a malicious caller injects skipSignatureCheck: true into dto, signature check MUST still run and fail
      await expect(
        walletService.verifyTopupPayment(1n, {
          orderId: 'ORDER_1',
          paymentId: 'pay_fake123',
          skipSignatureCheck: true
        } as any)
      ).rejects.toMatchObject({
        statusCode: 400,
        errorCode: 'INVALID_PAYMENT_SIGNATURE'
      });
    });

    it('credits ONLY ₹100 base amount to wallet and books ₹18 to GST_PAYABLE liability on valid ₹118 capture', async () => {
      (env as any).RAZORPAY_KEY_ID = 'rzp_test_key';
      (env as any).RAZORPAY_KEY_SECRET = 'rzp_secret_for_hmac';

      const gatewayOrderId = 'order_Rzp118';
      const paymentId = 'pay_Rzp118';
      const validSig = crypto
        .createHmac('sha256', 'rzp_secret_for_hmac')
        .update(`${gatewayOrderId}|${paymentId}`)
        .digest('hex');

      jest.spyOn(prisma.payment_orders, 'findFirst').mockResolvedValue({
        order_id: 'ORDER_GST_100',
        user_id: 5n,
        wallet_id: 50n,
        amount: new Prisma.Decimal('100.00'),
        base_amount: new Prisma.Decimal('100.00'),
        gst_percentage: new Prisma.Decimal('18.00'),
        gst_amount: new Prisma.Decimal('18.00'),
        total_payable: new Prisma.Decimal('118.00'),
        bonus_amount: new Prisma.Decimal('0.00'),
        payment_gateway: 'RAZORPAY',
        gateway_order_id: gatewayOrderId,
        status: 'CREATED',
        currency: 'INR',
        notes: {}
      } as any);

      jest.spyOn(walletService, 'getOrCreateWallet').mockResolvedValue({
        wallet_id: 50n,
        user_id: 5n,
        status: 'ACTIVE',
        balance: new Prisma.Decimal('25.00')
      } as any);

      const walletUpdateMock = jest.fn().mockResolvedValue({});
      const walletTxnCreateMock = jest.fn().mockResolvedValue({ wallet_transaction_id: 901n });
      const paymentTxnCreateMock = jest.fn().mockResolvedValue({ payment_transaction_id: 701n });
      const ledgerSpy = jest.spyOn(walletLedgerService, 'recordJournal').mockResolvedValue({ count: 3 } as any);

      jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        const fakeTx = {
          payment_orders: {
            updateMany: jest.fn().mockResolvedValue({ count: 1 }),
            update: jest.fn().mockResolvedValue({})
          },
          wallets: {
            findUniqueOrThrow: jest.fn().mockResolvedValue({ wallet_id: 50n, balance: new Prisma.Decimal('25.00') }),
            update: walletUpdateMock
          },
          wallet_accounts: {
            findMany: jest.fn().mockResolvedValue([
              { account_id: 1n, account_type: 'REAL', balance: new Prisma.Decimal('25.00') }
            ]),
            update: jest.fn().mockResolvedValue({})
          },
          users: { update: jest.fn().mockResolvedValue({}) },
          wallet_transactions: { create: walletTxnCreateMock },
          payment_transactions: { create: paymentTxnCreateMock },
          wallet_transaction_allocations: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
          wallet_idempotency_records: { upsert: jest.fn().mockResolvedValue({}) },
          wallet_credit_lots: { create: jest.fn().mockResolvedValue({}) }
        };
        return cb(fakeTx);
      });

      const outcome = await walletService.verifyTopupPayment(5n, {
        orderId: 'ORDER_GST_100',
        paymentId,
        signature: validSig,
        amount: 118
      });

      // Wallet increases by ₹100 (25 -> 125), NOT ₹118!
      expect(outcome.amount).toBe(100);
      expect((outcome as any).gst_amount).toBe(18);
      expect((outcome as any).total_payable).toBe(118);
      expect(outcome.balance_after).toBe(125);
      expect(walletUpdateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ balance: new Prisma.Decimal('125.00') })
        })
      );
      expect(walletTxnCreateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ amount: new Prisma.Decimal('100.00') })
        })
      );
      expect(paymentTxnCreateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ amount: new Prisma.Decimal('118.00') })
        })
      );
      expect(ledgerSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          entries: [
            expect.objectContaining({ accountCode: 'GATEWAY_CLEARING', entryType: 'DEBIT', amount: 118 }),
            expect.objectContaining({ accountCode: 'CUSTOMER_REAL_WALLET', entryType: 'CREDIT', amount: 100 }),
            expect.objectContaining({ accountCode: 'GST_PAYABLE', entryType: 'CREDIT', amount: 18 })
          ]
        })
      );
    });
  });

  describe('G-02: Webhook Fail-Closed Provider & HMAC Signature Enforcement', () => {
    const buildMockRes = () => {
      const res: any = {};
      res.status = jest.fn().mockReturnValue(res);
      res.json = jest.fn().mockReturnValue(res);
      return res;
    };

    it('rejects unknown webhook providers with 400', async () => {
      const req: any = { params: { provider: 'paytm' }, headers: {}, body: {}, traceId: 'tr-1' };
      const res = buildMockRes();
      await paymentController.handleWebhook(req, res, jest.fn());
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ errorCode: 'UNSUPPORTED_WEBHOOK_PROVIDER' })
      );
    });

    it('fails closed with 503 when RAZORPAY_WEBHOOK_SECRET is unset', async () => {
      (env as any).RAZORPAY_WEBHOOK_SECRET = '';
      const req: any = { params: { provider: 'razorpay' }, headers: {}, body: {}, traceId: 'tr-2' };
      const res = buildMockRes();
      await paymentController.handleWebhook(req, res, jest.fn());
      expect(res.status).toHaveBeenCalledWith(503);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ errorCode: 'WEBHOOK_SECRET_NOT_CONFIGURED' })
      );
    });

    it('rejects missing or forged x-razorpay-signature with 401', async () => {
      (env as any).RAZORPAY_WEBHOOK_SECRET = 'whsec_live_secret';
      const bodyObj = { event: 'payment.captured', payload: {} };
      const req: any = {
        params: { provider: 'razorpay' },
        headers: { 'x-razorpay-signature': 'deadbeef_forged' },
        body: bodyObj,
        rawBody: Buffer.from(JSON.stringify(bodyObj)),
        traceId: 'tr-3'
      };
      const res = buildMockRes();
      await paymentController.handleWebhook(req, res, jest.fn());
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ errorCode: 'INVALID_WEBHOOK_SIGNATURE' })
      );
    });
  });

  describe('G-03: Pooja Booking Non-Wallet Free Confirmation Prevention', () => {
    it('defaults simulatePaymentSchema to WALLET and rejects UPI/CASH simulation', () => {
      expect(simulatePaymentSchema.parse({}).paymentMethod).toBe('WALLET');
      expect(() => simulatePaymentSchema.parse({ paymentMethod: 'UPI' })).toThrow();
      expect(() => simulatePaymentSchema.parse({ paymentMethod: 'CASH' })).toThrow();
    });

    it('rejects unverified UPI or unsigned RAZORPAY payment in poojaService.initiatePayment', async () => {
      jest.spyOn(prisma.pooja_bookings, 'findUnique').mockResolvedValue({
        booking_id: 'b-1',
        booking_number: 'BK-1001',
        user_id: 7n,
        status: 'PENDING_PAYMENT',
        price_snapshot: { totalPrice: 501 }
      } as any);

      await expect(
        poojaService.initiatePayment(7n, 'b-1', { paymentMethod: 'UPI' })
      ).rejects.toMatchObject({
        statusCode: 400,
        errorCode: 'UNVERIFIED_PAYMENT_METHOD'
      });

      (env as any).RAZORPAY_KEY_ID = 'rzp_test_key';
      (env as any).RAZORPAY_KEY_SECRET = 'rzp_test_secret';

      await expect(
        poojaService.initiatePayment(7n, 'b-1', { paymentMethod: 'RAZORPAY' })
      ).rejects.toMatchObject({
        statusCode: 400,
        errorCode: 'UNVERIFIED_PAYMENT_METHOD'
      });
    });
  });
});
