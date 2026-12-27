jest.mock('../../src/config/database', () => ({
  prisma: {
    platform_settings: { findUnique: jest.fn() },
    payment_orders: { findMany: jest.fn() },
    chat_sessions: { findMany: jest.fn(), count: jest.fn(), groupBy: jest.fn() },
    pooja_bookings: { findMany: jest.fn(), count: jest.fn(), groupBy: jest.fn() },
    users: { count: jest.fn() },
    astrologers: { count: jest.fn(), findMany: jest.fn() },
    astrologer_presence: { count: jest.fn() },
    wallets: { aggregate: jest.fn() },
    astrologer_kyc: { count: jest.fn() },
    astrologer_pricing_requests: { count: jest.fn() },
    booking_refund_requests: { count: jest.fn() },
    astrologer_withdrawals: { count: jest.fn() },
    support_tickets: { count: jest.fn() },
    account_deletion_requests: { count: jest.fn() },
    admin_audit_logs: { findMany: jest.fn() },
    poojas: { findMany: jest.fn() },
  },
}));

import { prisma } from '../../src/config/database';
import { adminDashboardService } from '../../src/modules/admin-dashboard/admin-dashboard.service';

const mockPrisma = prisma as unknown as Record<string, Record<string, jest.Mock>>;

describe('AdminDashboardService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.platform_settings.findUnique.mockResolvedValue({
      value_json: { default_commission_pct: 20 },
    });
  });

  it('computes GST-exclusive net platform revenue and integer-paise GMV', async () => {
    mockPrisma.payment_orders.findMany.mockResolvedValue([
      { amount: 100, base_amount: 100, gst_amount: 18, total_payable: 118 },
    ]);
    mockPrisma.chat_sessions.findMany.mockResolvedValue([
      { gross_amount: 200, platform_commission: 40, astrologer_earning: 160 },
    ]);
    mockPrisma.chat_sessions.count.mockResolvedValue(2);
    mockPrisma.pooja_bookings.findMany.mockResolvedValue([
      { price_snapshot: { totalPrice: 500 } },
    ]);
    mockPrisma.users.count.mockResolvedValueOnce(15).mockResolvedValueOnce(3);
    mockPrisma.astrologers.count.mockResolvedValue(8);
    mockPrisma.astrologer_presence.count.mockResolvedValueOnce(5).mockResolvedValueOnce(1);
    mockPrisma.wallets.aggregate.mockResolvedValue({
      _sum: { balance: 1200, held_balance: 50 },
    });

    const overview = await adminDashboardService.getOverview('30d');

    expect(overview.cashInflowInr).toBe('118.00');
    expect(overview.gstLiabilityInr).toBe('18.00');
    expect(overview.consultationGmvInr).toBe('200.00');
    expect(overview.pujaGmvInr).toBe('500.00');
    // 40 (consult comm) + 20% of 500 (100) = 140.00 (excludes 18.00 GST!)
    expect(overview.netPlatformRevenueInr).toBe('140.00');
    expect(overview.activeConsultationsNow).toBe(2);
  });

  it('returns real pending action counts including KYC 24h SLA breaches', async () => {
    mockPrisma.astrologers.count.mockResolvedValue(3);
    mockPrisma.astrologer_kyc.count.mockResolvedValueOnce(4).mockResolvedValueOnce(2);
    mockPrisma.astrologer_pricing_requests.count.mockResolvedValue(1);
    mockPrisma.booking_refund_requests.count.mockResolvedValue(2);
    mockPrisma.astrologer_withdrawals.count.mockResolvedValue(1);
    mockPrisma.support_tickets.count.mockResolvedValue(5);
    mockPrisma.account_deletion_requests.count.mockResolvedValue(1);
    mockPrisma.pooja_bookings.count.mockResolvedValue(2);

    const pending = await adminDashboardService.getPendingActions();

    expect(pending).toMatchObject({
      onboardingPending: 3,
      kycPending: 4,
      kycOverdue24h: 2,
      pricingPending: 1,
      refundsPending: 2,
      withdrawalsPending: 1,
      ticketsOpen: 5,
      deletionsPending: 1,
      poojasUnassigned: 2,
    });
  });
});
