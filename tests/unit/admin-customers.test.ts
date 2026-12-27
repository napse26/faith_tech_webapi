jest.mock('../../src/config/database', () => ({
  prisma: {
    users: {
      count: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      groupBy: jest.fn(),
      update: jest.fn(),
    },
    customer_details: {
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    user_sessions: {
      updateMany: jest.fn(),
    },
    account_deletion_requests: {
      count: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      groupBy: jest.fn(),
      update: jest.fn(),
    },
    wallet_holds: {
      count: jest.fn(),
      groupBy: jest.fn(),
    },
    booking_refund_requests: {
      count: jest.fn(),
      groupBy: jest.fn(),
      findMany: jest.fn(),
    },
    chat_sessions: { count: jest.fn(), findMany: jest.fn(), groupBy: jest.fn().mockResolvedValue([]) },
    consultation_billing_sessions: { findMany: jest.fn(), findFirst: jest.fn() },
    pooja_bookings: { count: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
    common_reviews: { count: jest.fn(), findMany: jest.fn() },
    support_tickets: { count: jest.fn(), findMany: jest.fn() },
    referrals: { count: jest.fn(), findMany: jest.fn() },
    wallet_transactions: { findMany: jest.fn() },
    wallet_credit_lots: { findMany: jest.fn() },
    wallet_adjustments: { findMany: jest.fn() },
    wallet_refund_requests: { findMany: jest.fn() },
    payment_orders: { findMany: jest.fn(), groupBy: jest.fn().mockResolvedValue([]) },
    admin_audit_logs: { findMany: jest.fn(), create: jest.fn() },
    $transaction: jest.fn(),
  },
}));

jest.mock('../../src/modules/audit/admin-audit.service', () => ({
  adminAuditService: {
    record: jest.fn().mockResolvedValue(undefined),
  },
}));

import { prisma } from '../../src/config/database';
import { adminAuditService } from '../../src/modules/audit/admin-audit.service';
import { adminCustomersService } from '../../src/modules/admin-customers/admin-customers.service';

const mockPrisma = prisma as unknown as Record<string, Record<string, jest.Mock>> & {
  $transaction: jest.Mock;
};

describe('AdminCustomersService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: typeof mockPrisma) => unknown) =>
      fn(mockPrisma)
    );
  });

  it('lists customers with status counts and formatted INR balances', async () => {
    mockPrisma.users.count.mockResolvedValue(1);
    mockPrisma.users.findMany.mockResolvedValue([
      {
        user_id: BigInt(42),
        full_name: 'Aarav Sharma',
        email: 'aarav@example.com',
        mobile_no: '9876543210',
        country_code: '+91',
        status: 'ACTIVE',
        is_active: true,
        is_mobile_verified: true,
        is_email_verified: false,
        wallet_balance: 250.5,
        created_on: new Date('2026-12-01T10:00:00Z'),
        customer_details_customer_details_user_idTousers: {
          total_recharge: 500,
          total_spent: 249.5,
          preferred_language: 'en',
          referral_code: 'AARAV10',
        },
        wallets: { balance: 250.5, held_balance: 0, status: 'ACTIVE' },
        _count: {
          chat_sessions_customer: 3,
          pooja_bookings: 1,
          kundli_profiles: 2,
          support_tickets: 0,
        },
      },
    ]);
    mockPrisma.payment_orders.groupBy.mockResolvedValue([
      { user_id: BigInt(42), _sum: { base_amount: 500, amount: 500 } },
    ]);
    mockPrisma.chat_sessions.groupBy.mockResolvedValue([
      { customer_user_id: BigInt(42), _sum: { gross_amount: 249.5 } },
    ]);
    mockPrisma.pooja_bookings.findMany.mockResolvedValue([]);
    mockPrisma.users.groupBy.mockResolvedValue([
      { status: 'ACTIVE', _count: { _all: 1 } },
    ]);

    const res = await adminCustomersService.listCustomers({
      page: 1,
      limit: 20,
      sortBy: 'created_on',
      sortOrder: 'desc',
    });

    expect(res.total).toBe(1);
    expect(res.statusCounts.ALL).toBe(1);
    expect(res.statusCounts.ACTIVE).toBe(1);
    expect(res.items[0]).toMatchObject({
      userId: '42',
      fullName: 'Aarav Sharma',
      walletBalanceInr: '250.50',
      totalRechargeInr: '500.00',
      consultationsCount: 3,
      poojaBookingsCount: 1,
    });
  });

  it('rejects invalid non-numeric userId with BadRequestError', async () => {
    await expect(adminCustomersService.getCustomerDetail('not-a-number')).rejects.toThrow(
      'Invalid customer user ID'
    );
  });

  it('suspends customer, revokes active CUSTOMER sessions, and emits audit log', async () => {
    mockPrisma.users.findFirst.mockResolvedValue({
      user_id: BigInt(42),
      status: 'ACTIVE',
      is_active: true,
    });
    mockPrisma.users.update.mockResolvedValue({
      user_id: BigInt(42),
      status: 'BLOCKED',
      is_active: false,
      updated_on: new Date(),
    });
    mockPrisma.user_sessions.updateMany.mockResolvedValue({ count: 2 });

    const res = await adminCustomersService.updateCustomerStatus(
      '42',
      { status: 'BLOCKED', reason: 'Abusive chat conduct' },
      { adminUserId: BigInt(1), actorIdentifier: 'admin@dharma.in' }
    );

    expect(res).toEqual({ userId: '42', status: 'BLOCKED', isActive: false });
    expect(mockPrisma.user_sessions.updateMany).toHaveBeenCalledTimes(1);
    expect(adminAuditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ adminUserId: BigInt(1) }),
      expect.objectContaining({
        module: 'customers',
        action: 'customers.status_changed',
        entityId: '42',
        reason: 'Abusive chat conduct',
      })
    );
  });

  it('blocks deletion execution when open wallet holds or pending refunds exist', async () => {
    mockPrisma.account_deletion_requests.findUnique.mockResolvedValue({
      id: 'del-1',
      user_id: BigInt(42),
      status: 'PENDING',
      users: {
        user_id: BigInt(42),
        wallets: { wallet_id: BigInt(99) },
      },
    });
    mockPrisma.wallet_holds.count.mockResolvedValue(1);
    mockPrisma.booking_refund_requests.count.mockResolvedValue(0);

    await expect(
      adminCustomersService.executeDeletion('del-1', { adminUserId: BigInt(1) })
    ).rejects.toThrow('Cannot purge customer');
  });

  it('executes deletion when obligations are clear and anonymizes PII', async () => {
    mockPrisma.account_deletion_requests.findUnique.mockResolvedValue({
      id: 'del-1',
      user_id: BigInt(42),
      status: 'PENDING',
      users: {
        user_id: BigInt(42),
        wallets: { wallet_id: BigInt(99) },
      },
    });
    mockPrisma.wallet_holds.count.mockResolvedValue(0);
    mockPrisma.booking_refund_requests.count.mockResolvedValue(0);
    mockPrisma.users.update.mockResolvedValue({});
    mockPrisma.customer_details.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.user_sessions.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.account_deletion_requests.update.mockResolvedValue({});

    const res = await adminCustomersService.executeDeletion('del-1', {
      adminUserId: BigInt(1),
      actorIdentifier: 'admin@dharma.in',
    });

    expect(res).toEqual({ id: 'del-1', userId: '42', status: 'EXECUTED' });
    expect(mockPrisma.users.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          full_name: 'Deleted Customer',
          email: null,
          is_active: false,
          status: 'DELETED',
        }),
      })
    );
    expect(adminAuditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ adminUserId: BigInt(1) }),
      expect.objectContaining({
        action: 'customers.deletion_executed',
        entityId: '42',
      })
    );
  });

  it('updates customer profile and emits before/after audit log', async () => {
    mockPrisma.users.findFirst.mockResolvedValue({
      user_id: BigInt(42),
      full_name: 'Old Name',
      email: 'old@example.com',
      gender: 'MALE',
      customer_details_customer_details_user_idTousers: {
        preferred_language: 'en',
        marital_status: 'SINGLE',
        occupation: 'Engineer',
      },
    });
    mockPrisma.users.update.mockResolvedValue({});
    mockPrisma.customer_details.update.mockResolvedValue({});

    const res = await adminCustomersService.updateCustomerProfile(
      '42',
      { fullName: 'New Name', preferredLanguage: 'hi', reason: 'Customer requested name fix' },
      { adminUserId: BigInt(1), actorIdentifier: 'admin@dharma.in' }
    );

    expect(res).toEqual({ userId: '42', updated: true });
    expect(adminAuditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ adminUserId: BigInt(1) }),
      expect.objectContaining({
        action: 'customers.profile_updated',
        entityId: '42',
        before: expect.objectContaining({ fullName: 'Old Name' }),
        after: expect.objectContaining({ fullName: 'New Name', preferredLanguage: 'hi' }),
      })
    );
  });

  it('revokes all active customer sessions and records count in audit', async () => {
    mockPrisma.users.findFirst.mockResolvedValue({ user_id: BigInt(42) });
    mockPrisma.user_sessions.updateMany.mockResolvedValue({ count: 3 });

    const res = await adminCustomersService.revokeAllCustomerSessions(
      '42',
      'Suspected account compromise',
      { adminUserId: BigInt(1), actorIdentifier: 'admin@dharma.in' }
    );

    expect(res).toEqual({ userId: '42', revokedCount: 3 });
    expect(adminAuditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ adminUserId: BigInt(1) }),
      expect.objectContaining({
        action: 'customers.sessions_revoked',
        after: { revokedCount: 3 },
      })
    );
  });

  it('rejects pending deletion request with audit reason', async () => {
    mockPrisma.account_deletion_requests.findUnique.mockResolvedValue({
      id: 'del-2',
      user_id: BigInt(42),
      status: 'PENDING',
    });
    mockPrisma.account_deletion_requests.update.mockResolvedValue({});

    const res = await adminCustomersService.rejectDeletion('del-2', 'Customer withdrew request', {
      adminUserId: BigInt(1),
      actorIdentifier: 'admin@dharma.in',
    });

    expect(res).toEqual({ id: 'del-2', userId: '42', status: 'REJECTED' });
    expect(adminAuditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ adminUserId: BigInt(1) }),
      expect.objectContaining({
        action: 'customers.deletion_rejected',
        reason: 'Customer withdrew request',
      })
    );
  });
});
