import { chatService } from '../../src/modules/chat/chat.service';
import { chatBillingService } from '../../src/modules/chat/chat-billing.service';
import { sweepExpiredChatRequests } from '../../src/workers/chat-expiry.worker';
import { presenceEventsEmitter } from '../../src/modules/astrologer-presence/sockets/presence.events';
import { SOCKET_ROOMS, PRESENCE_SOCKET_EVENTS } from '../../src/modules/astrologer-presence/constants/presence.constants';
import { prisma } from '../../src/config/database';
import { walletService } from '../../src/modules/wallet/wallet.service';
import { presenceService } from '../../src/modules/astrologer-presence/services/presence.service';
import { astrologerPricingService } from '../../src/modules/astrologer-pricing/services/pricing.service';
import { getSocketIO } from '../../src/realtime/socket';

jest.mock('../../src/config/database', () => {
  const mockPrisma: any = {
    astrologers: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    chat_sessions: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    chat_billing_entries: {
      findUnique: jest.fn(),
      create: jest.fn(),
    },
    chat_session_events: {
      create: jest.fn(),
    },
    chat_messages: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
    },
    users: { findUnique: jest.fn() },
    customer_details: { findUnique: jest.fn() },
    kundli_profiles: { findFirst: jest.fn() },
    $transaction: jest.fn(),
  };
  mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(mockPrisma));
  return { prisma: mockPrisma };
});

jest.mock('../../src/modules/wallet/wallet.service', () => ({
  walletService: {
    getBalance: jest.fn(),
    debit: jest.fn(),
  },
}));

jest.mock('../../src/modules/astrologer-presence/services/presence.service', () => ({
  presenceService: {
    assertAstrologerBookableInTransaction: jest.fn(),
    onConsultationStarted: jest.fn(),
    onConsultationEnded: jest.fn(),
    recalculateAndSync: jest.fn().mockResolvedValue({}),
  },
}));

jest.mock('../../src/modules/astrologer-pricing/services/pricing.service', () => ({
  astrologerPricingService: {
    resolveActiveRateForConsultation: jest.fn(),
  },
}));

jest.mock('../../src/realtime/socket', () => ({
  getSocketIO: jest.fn(),
}));

describe('Complete QA Checklist Verification (Sections 1–6 + Live Presence Sync)', () => {
  const emitted: Array<{ room: string; event: string; payload: any }> = [];
  const makeEmitter = (rooms: string[]): any => ({
    to: jest.fn((nextRoom: string) => makeEmitter([...rooms, nextRoom])),
    emit: jest.fn((event: string, payload: any) => {
      rooms.forEach((room) => emitted.push({ room, event, payload }));
    }),
  });
  const mockIo = {
    to: jest.fn((room: string) => makeEmitter([room])),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    emitted.length = 0;
    (getSocketIO as jest.Mock).mockReturnValue(mockIo);
    (prisma.$transaction as jest.Mock).mockImplementation(async (fn: any) => fn(prisma));
    (presenceService.assertAstrologerBookableInTransaction as jest.Mock).mockResolvedValue(undefined);
    (presenceService.onConsultationStarted as jest.Mock).mockResolvedValue(undefined);
    (presenceService.onConsultationEnded as jest.Mock).mockResolvedValue(undefined);
    (astrologerPricingService.resolveActiveRateForConsultation as jest.Mock).mockResolvedValue({
      chargedPrice: 25,
      basePrice: 25,
      offerPrice: null,
      discountPercentage: null,
      currency: 'INR',
      pricingRequestId: null,
      effective_price: 25,
      regular_price: 25,
      offer_price: null,
      discount_percentage: null,
      is_offer_applied: false,
      pricing_source: 'BASE',
    });
    presenceEventsEmitter.resetBroadcastCache();
  });

  // =========================================================================
  // Section 1: Chat Initiation (Reject, Cancel, Expire, Duplicate, Concurrent)
  // =========================================================================
  it('1.6 Astrologer rejects request -> customer receives chat:request:rejected & ₹0 charged', async () => {
    (prisma.astrologers.findUnique as jest.Mock).mockResolvedValue({
      astrologer_id: BigInt(10),
      user_id: BigInt(100),
      display_name: 'Meera',
    });
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValue({
      chat_session_id: 'sess-rej-1',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'PENDING',
    });
    (prisma.chat_sessions.update as jest.Mock).mockResolvedValue({
      chat_session_id: 'sess-rej-1',
      status: 'REJECTED',
      end_reason: 'BUSY_NOW',
    });

    const res = await chatService.rejectChat(BigInt(100), 'sess-rej-1', 'BUSY_NOW');
    expect(res.status).toBe('REJECTED');
    expect(walletService.debit).not.toHaveBeenCalled();
    expect(emitted.some((e) => e.room === 'user:55' && e.event === 'chat:request:rejected')).toBe(true);
  });

  it('1.7 Astrologer does not respond -> sweepExpiredChatRequests expires with ₹0 charge and broadcasts to both', async () => {
    (prisma.chat_sessions.findMany as jest.Mock).mockResolvedValue([
      {
        chat_session_id: 'sess-exp-1',
        customer_user_id: BigInt(55),
        astrologer_id: BigInt(10),
        astrologers: { astrologer_id: BigInt(10), display_name: 'Meera' },
      },
    ]);
    (prisma.chat_sessions.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.chat_sessions.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.astrologers.update as jest.Mock).mockResolvedValue({});
    (prisma.chat_session_events.create as jest.Mock).mockResolvedValue({});

    const count = await sweepExpiredChatRequests();
    expect(count).toBe(1);
    expect(walletService.debit).not.toHaveBeenCalled();
    const custExp = emitted.find((e) => e.room === 'user:55' && e.event === 'chat:request:expired');
    const astroExp = emitted.find((e) => e.room === 'astrologer:10' && e.event === 'chat:request:expired');
    expect(custExp?.payload.chat_session_id).toBe('sess-exp-1');
    expect(custExp?.payload.sessionId).toBe('sess-exp-1');
    expect(astroExp?.payload.chat_session_id).toBe('sess-exp-1');
  });

  it('1.7b Race guard: sweepExpiredChatRequests does NOT expire or broadcast if session was just accepted concurrently', async () => {
    (prisma.chat_sessions.findMany as jest.Mock).mockResolvedValue([
      {
        chat_session_id: 'sess-race-1',
        customer_user_id: BigInt(55),
        astrologer_id: BigInt(10),
        astrologers: { astrologer_id: BigInt(10), display_name: 'Meera' },
      },
    ]);
    (prisma.chat_sessions.updateMany as jest.Mock).mockResolvedValue({ count: 0 });

    const count = await sweepExpiredChatRequests();
    expect(count).toBe(0);
    expect(emitted.some((e) => e.event === 'chat:request:expired')).toBe(false);
    expect(prisma.chat_session_events.create).not.toHaveBeenCalled();
  });

  it('1.8 Customer cancels before acceptance -> CANCELLED, ₹0 charged, notifies astrologer', async () => {
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValue({
      chat_session_id: 'sess-can-1',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'PENDING',
    });
    (prisma.chat_sessions.update as jest.Mock).mockResolvedValue({
      chat_session_id: 'sess-can-1',
      status: 'CANCELLED',
    });

    const res = await chatService.cancelRequest(BigInt(55), 'sess-can-1');
    expect(res.status).toBe('CANCELLED');
    expect(walletService.debit).not.toHaveBeenCalled();
    expect(emitted.some((e) => e.room === 'astrologer:10' && e.event === 'chat:request:cancelled')).toBe(true);
  });

  it('1.9 Rapid duplicate chat requests with same clientRequestId -> returns original session without duplicate', async () => {
    const reqAt = new Date();
    const expAt = new Date(Date.now() + 25000);
    (prisma.chat_sessions.findFirst as jest.Mock).mockResolvedValueOnce({
      chat_session_id: 'sess-idem-1',
      status: 'PENDING',
      astrologer_id: BigInt(10),
      rate_per_minute: 25,
      requested_at: reqAt,
      expires_at: expAt,
      astrologers: { display_name: 'Meera' },
    });
    (prisma.users.findUnique as jest.Mock).mockResolvedValue({ user_id: BigInt(55), full_name: 'Rohan' });
    (prisma.customer_details.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.kundli_profiles.findFirst as jest.Mock).mockResolvedValue(null);

    const res = await chatService.requestChat(BigInt(55), {
      astrologerId: 10,
      clientRequestId: 'dup-req-key-1',
    });
    expect(res.chat_session_id).toBe('sess-idem-1');
    expect(prisma.chat_sessions.create).not.toHaveBeenCalled();
  });

  it('1.10 & 5.1 Customer cannot start a second chat while already in a PENDING/ACTIVE chat', async () => {
    (prisma.astrologers.findFirst as jest.Mock).mockResolvedValue({
      astrologer_id: BigInt(10),
      user_id: BigInt(100),
      display_name: 'Meera',
      is_online: true,
      is_busy: false,
      chat_consultations_enabled: true,
      chat_rate: 25,
      astrologer_presence: { status: 'ONLINE', is_on_break: false },
    });
    (prisma.chat_sessions.findFirst as jest.Mock)
      .mockResolvedValueOnce(null) // activeAstroChat
      .mockResolvedValueOnce({ chat_session_id: 'existing-active-1', status: 'ACTIVE' }); // existingActive customer

    await expect(
      chatService.requestChat(BigInt(55), { astrologerId: 10 })
    ).rejects.toMatchObject({ errorCode: 'CONCURRENT_SESSION_NOT_ALLOWED', statusCode: 409 });
  });

  // =========================================================================
  // Section 4: Wallet & Billing (1-min, 3-min, zero balance, duplicate end, commission)
  // =========================================================================
  it('4.1 Billing does NOT start if session is still PENDING', async () => {
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValue({
      chat_session_id: 'sess-pend',
      status: 'PENDING',
      rate_per_minute: 25,
    });
    await chatBillingService.startBilling('sess-pend');
    expect(walletService.debit).not.toHaveBeenCalled();
  });

  it('4.3 & 4.4 One-minute and three-minute interval billing deduct exact rate with idempotent keys', async () => {
    // Minute 1 startBilling
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValue({
      chat_session_id: 'sess-bill-3m',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'ACTIVE',
      rate_per_minute: 30,
      last_billed_minute: 0,
      billable_minutes: 0,
      gross_amount: 0,
    });
    (prisma.chat_billing_entries.findUnique as jest.Mock).mockResolvedValue(null);
    (walletService.debit as jest.Mock).mockResolvedValue({ transactionId: '101' });
    (prisma.chat_billing_entries.create as jest.Mock).mockResolvedValue({});
    (prisma.chat_sessions.update as jest.Mock).mockResolvedValue({});

    await chatBillingService.startBilling('sess-bill-3m');
    expect(walletService.debit).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 30,
        idempotencyKey: 'chat:sess-bill-3m:minute:1',
      })
    );

    // Minute 2 & 3 elapsed (125 seconds elapsed -> requiredMinute = 3)
    const started125sAgo = new Date(Date.now() - 125_000);
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValue({
      chat_session_id: 'sess-bill-3m',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'ACTIVE',
      rate_per_minute: 30,
      last_billed_minute: 2,
      billable_minutes: 2,
      gross_amount: 60,
      billing_started_at: started125sAgo,
    });
    (walletService.getBalance as jest.Mock).mockResolvedValue({ available_balance: 100 });
    (walletService.debit as jest.Mock).mockResolvedValue({ transactionId: '103' });

    const tick3 = await chatBillingService.processIntervalBilling('sess-bill-3m');
    expect(tick3.active).toBe(true);
    expect(tick3.billedMinute).toBe(3);
    expect(tick3.grossAmount).toBe(90);
  });

  it('4.5 Customer wallet reaches zero -> auto-ends session with INSUFFICIENT_FUNDS', async () => {
    const started65sAgo = new Date(Date.now() - 65_000);
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValue({
      chat_session_id: 'sess-zero-bal',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'ACTIVE',
      rate_per_minute: 25,
      last_billed_minute: 1,
      billable_minutes: 1,
      gross_amount: 25,
      commission_percentage: 20,
      billing_started_at: started65sAgo,
    });
    (prisma.chat_billing_entries.findUnique as jest.Mock).mockResolvedValue(null);
    (walletService.getBalance as jest.Mock).mockResolvedValue({ available_balance: 5 });
    (prisma.chat_sessions.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.astrologers.update as jest.Mock).mockResolvedValue({});
    (prisma.chat_session_events.create as jest.Mock).mockResolvedValue({});

    const res = await chatBillingService.processIntervalBilling('sess-zero-bal');
    expect(res.ended).toBe(true);
    expect(res.reason).toBe('INSUFFICIENT_FUNDS');
    expect(walletService.debit).not.toHaveBeenCalled();
  });

  it('4.9 & 4.12 Duplicate end-chat calls do NOT double-credit astrologer earnings; commission is exact (20%/80%)', async () => {
    const activeRow = {
      chat_session_id: 'sess-end-dup',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'ACTIVE',
      rate_per_minute: 25,
      billable_minutes: 3,
      gross_amount: 75,
      commission_percentage: 20,
      billing_started_at: new Date(Date.now() - 130_000),
    };
    const completedRow = {
      ...activeRow,
      status: 'COMPLETED',
      billing_status: 'SETTLED',
      platform_commission: 15,
      astrologer_earning: 60,
    };

    // First call claims atomic updateMany (count: 1) -> updates earnings once
    (prisma.chat_sessions.findUnique as jest.Mock)
      .mockResolvedValueOnce(activeRow)
      .mockResolvedValueOnce(completedRow);
    (prisma.chat_sessions.updateMany as jest.Mock).mockResolvedValueOnce({ count: 1 });
    (prisma.astrologers.update as jest.Mock).mockResolvedValue({});
    (prisma.chat_session_events.create as jest.Mock).mockResolvedValue({});

    const first = await chatBillingService.settleSession('sess-end-dup', 'CUSTOMER_ENDED', BigInt(55));
    expect(Number(first?.astrologer_earning)).toBe(60);
    expect(Number(first?.platform_commission)).toBe(15);
    expect(prisma.astrologers.update).toHaveBeenCalledTimes(1);

    // Concurrent duplicate call gets count: 0 -> does NOT increment astrologer earnings again!
    (prisma.chat_sessions.findUnique as jest.Mock)
      .mockResolvedValueOnce(activeRow)
      .mockResolvedValueOnce(completedRow);
    (prisma.chat_sessions.updateMany as jest.Mock).mockResolvedValueOnce({ count: 0 });

    await chatBillingService.settleSession('sess-end-dup', 'CUSTOMER_ENDED', BigInt(55));
    expect(prisma.astrologers.update).toHaveBeenCalledTimes(1);
  });

  // =========================================================================
  // Section 5: Security & Authorization
  // =========================================================================
  it('5.3/5.4/5.5 Blocks cross-user session access and sending messages after COMPLETED', async () => {
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValue({
      chat_session_id: 'sess-sec-1',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'ACTIVE',
      astrologers: { user_id: BigInt(100) },
    });

    // Intruder userId 999 cannot read messages or send messages
    await expect(
      chatService.getMessages(BigInt(999), 'sess-sec-1', {})
    ).rejects.toMatchObject({ errorCode: 'FORBIDDEN', statusCode: 403 });

    await expect(
      chatService.sendMessage(BigInt(999), 'sess-sec-1', { text: 'hijack' })
    ).rejects.toMatchObject({ errorCode: 'FORBIDDEN', statusCode: 403 });

    // Participant cannot send message after COMPLETED
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValue({
      chat_session_id: 'sess-sec-1',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'COMPLETED',
      astrologers: { user_id: BigInt(100) },
    });

    await expect(
      chatService.sendMessage(BigInt(55), 'sess-sec-1', { text: 'late msg' })
    ).rejects.toMatchObject({ errorCode: 'CHAT_NOT_ACTIVE', statusCode: 400 });
  });

  // =========================================================================
  // User Issue #2: Live Astrologer Status Broadcast to ALL Customer Apps
  // =========================================================================
  it('Broadcasts astrologer ONLINE / BUSY / OFFLINE changes to presence:public for instant customer app auto-sync', () => {
    presenceEventsEmitter.emitPresenceUpdated({
      astrologerId: 334,
      status: 'ONLINE',
      previousStatus: 'OFFLINE',
      isAvailable: true,
      canAcceptChat: true,
      canAcceptCall: true,
      lastSeenAt: null,
      timestamp: new Date().toISOString(),
    });

    const pubOnline = emitted.find(
      (e) =>
        e.room === SOCKET_ROOMS.publicPresence &&
        e.event === PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_UPDATED
    );
    expect(pubOnline).toBeDefined();
    expect(pubOnline?.payload).toMatchObject({
      astrologerId: 334,
      astrologer_id: 334,
      status: 'ONLINE',
      isOnline: true,
      isBusy: false,
    });

    emitted.length = 0;
    presenceEventsEmitter.emitPresenceUpdated({
      astrologerId: 334,
      status: 'ON_CHAT',
      previousStatus: 'ONLINE',
      isAvailable: false,
      canAcceptChat: false,
      canAcceptCall: false,
      lastSeenAt: null,
      timestamp: new Date().toISOString(),
    });

    const pubBusy = emitted.find(
      (e) =>
        e.room === SOCKET_ROOMS.publicPresence &&
        e.event === PRESENCE_SOCKET_EVENTS.SERVER_PRESENCE_UPDATED
    );
    expect(pubBusy?.payload).toMatchObject({
      astrologerId: 334,
      status: 'ON_CHAT',
      isOnline: true,
      isBusy: true,
    });
  });
});
