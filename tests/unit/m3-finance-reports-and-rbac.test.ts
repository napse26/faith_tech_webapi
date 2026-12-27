import express from 'express';
import request from 'supertest';
import { prisma } from '../../src/config/database';
import { adminFinanceRoutes } from '../../src/modules/admin-wallet/admin-finance.routes';
import { walletService } from '../../src/modules/wallet/wallet.service';
import { errorHandler } from '../../src/common/middleware/error-handler';

jest.mock('../../src/common/middleware/auth.middleware', () => ({
  authenticateAdmin: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    const permsHeader = req.headers['x-test-perms'];
    const perms = typeof permsHeader === 'string' && permsHeader ? permsHeader.split(',') : [];
    req.user = {
      userId: 542n,
      role: 'ADMIN',
      permissions: perms,
      groups: [],
      isSuperAdmin: false,
    } as never;
    next();
  },
  requirePermission:
    (perm: string) =>
    (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const perms = req.user?.permissions ?? [];
      if (!perms.includes(perm)) {
        res.status(403).json({ success: false, message: `Missing ${perm}` });
        return;
      }
      next();
    },
}));

describe('M3: Finance Payouts, Payment Orders, GST vs Revenue, & Idempotency', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/admin', adminFinanceRoutes);
  app.use(errorHandler);

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('GET /payouts enforces payouts.read and returns read-only withdrawal rows + paise summary', async () => {
    jest.spyOn(prisma.astrologer_withdrawals, 'count').mockResolvedValue(1 as never);
    jest.spyOn(prisma.astrologer_withdrawals, 'findMany').mockResolvedValue([
      {
        withdrawal_id: 'wd-1',
        astrologer_id: 6n,
        gross_amount: '1000.00',
        tds_amount: '100.00',
        net_payout_amount: '900.00',
        payout_method: 'BANK_TRANSFER',
        utr_reference: null,
        status: 'REQUESTED',
        requested_at: new Date('2026-12-10T10:00:00Z'),
        processed_at: null,
        astrologers: { astrologer_id: 6n, display_name: 'Shivank', legal_name: 'Shivank' },
      } as never,
    ]);
    jest.spyOn(prisma.astrologer_withdrawals, 'aggregate').mockResolvedValue({
      _sum: { gross_amount: '1000.00', tds_amount: '100.00', net_payout_amount: '900.00' },
    } as never);

    const denied = await request(app).get('/api/v1/admin/payouts');
    expect(denied.status).toBe(403);

    const allowed = await request(app)
      .get('/api/v1/admin/payouts')
      .set('x-test-perms', 'payouts.read');
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.items[0]).toMatchObject({
      withdrawalId: 'wd-1',
      astrologerName: 'Shivank',
      grossAmountInr: '1000.00',
      tdsInr: '100.00',
      netAmountInr: '900.00',
      utrReference: null,
    });
    expect(allowed.body.data.summary.totalTdsWithheldInr).toBe('100.00');
  });

  it('GET /payments/orders enforces wallets.reconciliation.read', async () => {
    jest.spyOn(prisma.payment_orders, 'count').mockResolvedValue(1 as never);
    jest.spyOn(prisma.payment_orders, 'findMany').mockResolvedValue([
      {
        order_id: 'ord-1',
        gateway_order_id: 'order_rzp_1',
        user_id: 105n,
        amount: '100.00',
        base_amount: '100.00',
        gst_amount: '18.00',
        total_payable: '118.00',
        payment_gateway: 'RAZORPAY',
        status: 'SUCCESS',
        created_at: new Date('2026-12-10T10:00:00Z'),
        users: { user_id: 105n, full_name: 'Priya', mobile_no: '+919700000021' },
      } as never,
    ]);

    const denied = await request(app).get('/api/v1/admin/payments/orders');
    expect(denied.status).toBe(403);

    const allowed = await request(app)
      .get('/api/v1/admin/payments/orders')
      .set('x-test-perms', 'wallets.reconciliation.read');
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.items[0]).toMatchObject({
      orderId: 'ord-1',
      baseAmountInr: '100.00',
      gstAmountInr: '18.00',
      totalPayableInr: '118.00',
    });
  });

  it('GET /finance/gst-revenue-report separates GST liability from platform revenue', async () => {
    jest.spyOn(prisma.payment_orders, 'aggregate').mockResolvedValue({
      _count: { order_id: 1 },
      _sum: {
        base_amount: '100.00',
        amount: '100.00',
        gst_amount: '18.00',
        total_payable: '118.00',
      },
    } as never);
    jest.spyOn(prisma.chat_sessions, 'aggregate').mockResolvedValue({
      _count: { chat_session_id: 2 },
      _sum: {
        gross_amount: '500.00',
        platform_commission: '100.00',
        astrologer_earning: '400.00',
      },
    } as never);
    jest.spyOn(prisma.pooja_bookings, 'findMany').mockResolvedValue([
      { price_snapshot: { totalPrice: 1000 } } as never,
    ]);
    jest.spyOn(prisma.astrologer_withdrawals, 'aggregate').mockResolvedValue({
      _sum: { gross_amount: '400.00', tds_amount: '40.00', net_payout_amount: '360.00' },
    } as never);
    jest.spyOn(prisma.platform_settings, 'findUnique').mockResolvedValue({
      value_json: { defaultCommissionPct: 20 },
    } as never);

    const denied = await request(app).get('/api/v1/admin/finance/gst-revenue-report');
    expect(denied.status).toBe(403);

    const allowed = await request(app)
      .get('/api/v1/admin/finance/gst-revenue-report')
      .set('x-test-perms', 'wallets.read');
    expect(allowed.status).toBe(200);
    // 18.00 GST is liability, NOT revenue; revenue = 100 (chat comm) + 200 (20% of 1000 puja) = 300.00
    expect(allowed.body.data.gstCollectedLiabilityInr).toBe('18.00');
    expect(allowed.body.data.platformRevenue.totalRevenueInr).toBe('300.00');
    expect(allowed.body.data.consultations.astrologerEarningsPayableInr).toBe('400.00');
    expect(allowed.body.data.withdrawals.tdsWithheldInr).toBe('40.00');
  });

  it('adminCredit returns idempotentReplay when same idempotencyKey is reused', async () => {
    jest.spyOn(walletService, 'getOrCreateWallet').mockResolvedValue({
      wallet_id: 10n,
      balance: '500.00',
    } as never);
    jest.spyOn(prisma.wallet_transactions, 'findFirst').mockResolvedValue({
      wallet_transaction_id: 99n,
      amount: '100.00',
      balance_before: '500.00',
      balance_after: '600.00',
    } as never);
    const txSpy = jest.spyOn(prisma, '$transaction');

    const res = await walletService.adminCredit(542n, 105n, {
      amount: 100,
      accountType: 'REAL',
      reason: 'Compensation for dropped call',
      idempotencyKey: 'idem-key-123',
    });

    expect(txSpy).not.toHaveBeenCalled();
    expect(res).toMatchObject({
      idempotentReplay: true,
      balance_before: 500,
      balance_after: 600,
    });
  });
});

