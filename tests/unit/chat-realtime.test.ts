import { chatService } from '../../src/modules/chat/chat.service';
import { prisma } from '../../src/config/database';
import { chatBillingService } from '../../src/modules/chat/chat-billing.service';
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
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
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
    users: {
      findUnique: jest.fn(),
    },
    customer_details: {
      findUnique: jest.fn(),
    },
    kundli_profiles: {
      findFirst: jest.fn(),
    },
    platform_settings: {
      findUnique: jest.fn(async () => null),
    },
    $transaction: jest.fn(),
  };
  mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(mockPrisma));
  return { prisma: mockPrisma };
});

jest.mock('../../src/modules/chat/chat-billing.service', () => ({
  chatBillingService: {
    startBilling: jest.fn(),
    settleSession: jest.fn(),
  },
}));

jest.mock('../../src/modules/wallet/wallet.service', () => ({
  walletService: {
    getBalance: jest.fn(),
    getOverview: jest.fn(),
  },
}));

jest.mock('../../src/modules/astrologer-presence/services/presence.service', () => ({
  presenceService: {
    assertAstrologerBookableInTransaction: jest.fn(),
    onConsultationStarted: jest.fn(),
    onConsultationEnded: jest.fn(),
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

describe('Real-Time Chat Module — End-to-End Business Rules', () => {
  const emittedEvents: Array<{ room: string; event: string; payload: any }> = [];
  const makeEmitter = (rooms: string[]): any => ({
    to: jest.fn((nextRoom: string) => makeEmitter([...rooms, nextRoom])),
    emit: jest.fn((event: string, payload: any) => {
      rooms.forEach((room) => emittedEvents.push({ room, event, payload }));
    }),
  });
  const mockIo = {
    to: jest.fn((room: string) => makeEmitter([room])),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    emittedEvents.length = 0;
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
  });

  describe('1. Busy & Offline Astrologer Handling (Zero Billing, Proper Error Codes)', () => {
    it('rejects chat request with ASTROLOGER_BUSY when astrologer is in another consultation', async () => {
      (prisma.astrologers.findFirst as jest.Mock).mockResolvedValue({
        astrologer_id: BigInt(10),
        user_id: BigInt(100),
        display_name: 'Meera Tarot Reader',
        is_online: true,
        is_busy: true,
        chat_consultations_enabled: true,
        chat_rate: 25,
        astrologer_presence: { status: 'ON_CHAT', is_on_break: false },
      });
      (prisma.chat_sessions.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(
        chatService.requestChat(BigInt(55), { astrologerId: 10 })
      ).rejects.toMatchObject({
        errorCode: 'ASTROLOGER_BUSY',
        statusCode: 400,
      });

      expect(prisma.chat_sessions.create).not.toHaveBeenCalled();
      expect(chatBillingService.startBilling).not.toHaveBeenCalled();
    });

    it('rejects chat request with ASTROLOGER_OFFLINE when astrologer is offline', async () => {
      (prisma.astrologers.findFirst as jest.Mock).mockResolvedValue({
        astrologer_id: BigInt(11),
        user_id: BigInt(101),
        display_name: 'Dr. Aparna Agnihotri',
        is_online: false,
        is_busy: false,
        chat_consultations_enabled: true,
        chat_rate: 20,
        astrologer_presence: { status: 'OFFLINE', is_on_break: false },
      });
      (prisma.chat_sessions.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(
        chatService.requestChat(BigInt(55), { astrologerId: 11 })
      ).rejects.toMatchObject({
        errorCode: 'ASTROLOGER_OFFLINE',
        statusCode: 400,
      });

      expect(prisma.chat_sessions.create).not.toHaveBeenCalled();
      expect(chatBillingService.startBilling).not.toHaveBeenCalled();
    });
  });

  describe('2. Minimum 5-Minute Balance & Billing Starts ONLY After Chat Starts (PENDING = Zero Charge)', () => {
    it('rejects chat initiation when wallet balance is below 5 minutes of chat rate', async () => {
      (prisma.astrologers.findFirst as jest.Mock).mockResolvedValue({
        astrologer_id: BigInt(10),
        user_id: BigInt(100),
        display_name: 'Meera Tarot Reader',
        is_online: true,
        is_busy: false,
        chat_consultations_enabled: true,
        chat_rate: 25,
        astrologer_presence: { status: 'ONLINE', is_on_break: false },
      });
      (prisma.chat_sessions.findFirst as jest.Mock).mockResolvedValue(null);
      // 5 minutes * ₹25/min = ₹125 minimum required; ₹100 (4 mins) must be rejected
      (walletService.getBalance as jest.Mock).mockResolvedValue({
        available_balance: 100,
      });

      await expect(
        chatService.requestChat(BigInt(55), { astrologerId: 10 })
      ).rejects.toMatchObject({
        errorCode: 'INSUFFICIENT_BALANCE',
        statusCode: 400,
      });

      expect(prisma.chat_sessions.create).not.toHaveBeenCalled();
      expect(chatBillingService.startBilling).not.toHaveBeenCalled();
    });

    it('creates PENDING chat request without starting billing or debiting wallet when balance meets 5-minute minimum', async () => {
      (prisma.astrologers.findFirst as jest.Mock).mockResolvedValue({
        astrologer_id: BigInt(10),
        user_id: BigInt(100),
        display_name: 'Meera Tarot Reader',
        is_online: true,
        is_busy: false,
        chat_consultations_enabled: true,
        chat_rate: 25,
        astrologer_presence: { status: 'ONLINE', is_on_break: false },
      });
      (prisma.chat_sessions.findFirst as jest.Mock).mockResolvedValue(null);
      (walletService.getBalance as jest.Mock).mockResolvedValue({
        available_balance: 200,
      });
      (prisma.users.findUnique as jest.Mock).mockResolvedValue({
        user_id: BigInt(55),
        full_name: 'Aarav Sharma',
        gender: 'MALE',
        date_of_birth: new Date('1994-07-19'),
      });
      (prisma.customer_details.findUnique as jest.Mock).mockResolvedValue({
        first_name: 'Aarav',
        last_name: 'Sharma',
        date_of_birth: new Date('1994-07-19'),
        gender: 'MALE',
        place_of_birth: 'Jaipur, Rajasthan',
        time_of_birth: null,
      });
      (prisma.kundli_profiles.findFirst as jest.Mock).mockResolvedValue(null);
      (prisma.chat_sessions.create as jest.Mock).mockResolvedValue({
        chat_session_id: 'sess-pending-1',
        status: 'PENDING',
        rate_per_minute: 25,
        requested_at: new Date(),
        expires_at: new Date(Date.now() + 30000),
        customer: {
          user_id: BigInt(55),
          full_name: 'Aarav Sharma',
        },
      });
      (prisma.chat_session_events.create as jest.Mock).mockResolvedValue({});

      const res = await chatService.requestChat(BigInt(55), {
        astrologerId: 10,
        clientRequestId: 'req-123',
      });

      expect(res.status).toBe('PENDING');
      expect(res.customer_profile).toEqual({
        name: 'Aarav Sharma',
        dob: '19 Jul 1994',
        gender: 'Male',
        placeOfBirth: 'Jaipur, Rajasthan',
        timeOfBirth: null,
      });
      expect(chatBillingService.startBilling).not.toHaveBeenCalled();
      expect(
        emittedEvents.some((e) => e.event === 'chat:request:incoming' && e.room === 'astrologer:10')
      ).toBe(true);
    });
  });

  describe('3. First Message to Astrologer is Customer Basic Profile (Name, DOB, Gender, Birth Place)', () => {
    it('starts billing on acceptChat and auto-persists & broadcasts PROFILE_CARD as Message #1', async () => {
      const now = new Date();
      (prisma.astrologers.findUnique as jest.Mock).mockResolvedValue({
        astrologer_id: BigInt(10),
        user_id: BigInt(100),
        display_name: 'Meera Tarot Reader',
      });
      (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValue({
        chat_session_id: 'sess-active-1',
        customer_user_id: BigInt(55),
        astrologer_id: BigInt(10),
        status: 'PENDING',
        rate_per_minute: 25,
        expires_at: new Date(Date.now() + 20000),
      });
      (walletService.getBalance as jest.Mock).mockResolvedValue({
        available_balance: 200,
      });
      (prisma.chat_sessions.update as jest.Mock).mockResolvedValue({
        chat_session_id: 'sess-active-1',
        status: 'ACTIVE',
        accepted_at: now,
        billing_started_at: now,
        rate_per_minute: 25,
      });
      (prisma.astrologers.update as jest.Mock).mockResolvedValue({});
      (prisma.chat_session_events.create as jest.Mock).mockResolvedValue({});
      (chatBillingService.startBilling as jest.Mock).mockResolvedValue({
        billing_started_at: now,
      });
      (prisma.users.findUnique as jest.Mock).mockResolvedValue({
        user_id: BigInt(55),
        full_name: 'Priya Verma',
        gender: 'FEMALE',
        date_of_birth: new Date('1996-02-14'),
      });
      (prisma.customer_details.findUnique as jest.Mock).mockResolvedValue({
        first_name: 'Priya',
        last_name: 'Verma',
        date_of_birth: new Date('1996-02-14'),
        gender: 'FEMALE',
        place_of_birth: 'Varanasi, Uttar Pradesh',
        time_of_birth: null,
      });
      (prisma.kundli_profiles.findFirst as jest.Mock).mockResolvedValue(null);
      (prisma.chat_messages.findFirst as jest.Mock).mockResolvedValue(null);
      (prisma.chat_messages.create as jest.Mock).mockImplementation(async ({ data }) => ({
        chat_message_id: 'msg-profile-1',
        chat_session_id: data.chat_session_id,
        sender_user_id: data.sender_user_id,
        message_type: data.message_type,
        message_text: data.message_text,
        client_message_id: data.client_message_id,
        is_read: false,
        sent_at: now,
      }));

      const result = await chatService.acceptChat(BigInt(100), 'sess-active-1');

      // Billing starts ONLY when astrologer accepts
      expect(chatBillingService.startBilling).toHaveBeenCalledWith('sess-active-1');
      expect(result.status).toBe('ACTIVE');

      // Message #1 persisted with PROFILE_CARD containing Name, DOB, Gender, Birth Place
      expect(prisma.chat_messages.create).toHaveBeenCalledTimes(1);
      const createdArgs = (prisma.chat_messages.create as jest.Mock).mock.calls[0][0].data;
      expect(createdArgs.message_type).toBe('PROFILE_CARD');
      expect(createdArgs.client_message_id).toBe('profile-intro:sess-active-1');
      expect(createdArgs.sender_user_id).toBe(BigInt(55));
      expect(createdArgs.message_text).toContain('Name: Priya Verma');
      expect(createdArgs.message_text).toContain('Date of Birth: 14 Feb 1996');
      expect(createdArgs.message_text).toContain('Gender: Female');
      expect(createdArgs.message_text).toContain('Birth Place: Varanasi, Uttar Pradesh');

      // Broadcasted to customer, astrologer, and chat room
      expect(emittedEvents.some((e) => e.event === 'chat:request:accepted' && e.room === 'user:55')).toBe(true);
      expect(emittedEvents.some((e) => e.event === 'chat:session:started' && e.room === 'astrologer:10')).toBe(true);
      expect(emittedEvents.some((e) => e.event === 'chat:message:new' && e.room === 'chat:sess-active-1')).toBe(true);
    });

    it('rolls back session and releases astrologer if minute-1 billing fails during acceptChat', async () => {
      const now = new Date();
      (prisma.astrologers.findUnique as jest.Mock).mockResolvedValue({
        astrologer_id: BigInt(10),
        user_id: BigInt(100),
        display_name: 'Meera Tarot Reader',
      });
      (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValue({
        chat_session_id: 'sess-fail-1',
        customer_user_id: BigInt(55),
        astrologer_id: BigInt(10),
        status: 'PENDING',
        rate_per_minute: 25,
        expires_at: new Date(Date.now() + 20000),
      });
      (walletService.getBalance as jest.Mock).mockResolvedValue({
        available_balance: 200,
      });
      (prisma.chat_sessions.update as jest.Mock).mockResolvedValue({
        chat_session_id: 'sess-fail-1',
        status: 'ACTIVE',
        accepted_at: now,
        billing_started_at: now,
      });
      (prisma.astrologers.update as jest.Mock).mockResolvedValue({});
      (prisma.chat_session_events.create as jest.Mock).mockResolvedValue({});
      (chatBillingService.startBilling as jest.Mock).mockRejectedValue(
        new Error('Insufficient funds')
      );

      await expect(chatService.acceptChat(BigInt(100), 'sess-fail-1')).rejects.toMatchObject({
        errorCode: 'INSUFFICIENT_BALANCE',
      });

      expect(prisma.chat_sessions.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { chat_session_id: 'sess-fail-1' },
          data: expect.objectContaining({
            status: 'FAILED',
            billing_status: 'NOT_STARTED',
            end_reason: 'INSUFFICIENT_FUNDS',
          }),
        })
      );
      expect(prisma.astrologers.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { astrologer_id: BigInt(10) },
          data: expect.objectContaining({ is_busy: false }),
        })
      );
    });
  });

  describe('4. Idempotent Messaging & Session Settlement Broadcast', () => {
    it('deduplicates repeated sends with identical clientMessageId without creating duplicates', async () => {
      (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValue({
        chat_session_id: 'sess-active-1',
        customer_user_id: BigInt(55),
        astrologer_id: BigInt(10),
        status: 'ACTIVE',
        astrologers: { user_id: BigInt(100) },
      });
      (prisma.chat_messages.findFirst as jest.Mock).mockResolvedValue({
        chat_message_id: 'msg-existing-1',
        chat_session_id: 'sess-active-1',
        sender_user_id: BigInt(55),
        message_type: 'TEXT',
        message_text: 'Namaste Guruji',
        client_message_id: 'cmsg-dup-1',
        is_read: false,
        sent_at: new Date(),
        attachment: null,
      });

      const res = await chatService.sendMessage(BigInt(55), 'sess-active-1', {
        text: 'Namaste Guruji',
        clientMessageId: 'cmsg-dup-1',
      });

      expect(res.chat_message_id).toBe('msg-existing-1');
      expect(prisma.chat_messages.create).not.toHaveBeenCalled();
    });

    it('settles session and emits chat:session:ended to chat, customer, and astrologer rooms', async () => {
      const endedAt = new Date();
      (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValue({
        chat_session_id: 'sess-active-1',
        customer_user_id: BigInt(55),
        astrologer_id: BigInt(10),
        status: 'ACTIVE',
        astrologers: { user_id: BigInt(100) },
      });
      (chatBillingService.settleSession as jest.Mock).mockResolvedValue({
        ended_at: endedAt,
        billable_minutes: 3,
        gross_amount: 75,
        astrologer_earning: 52.5,
      });

      const res = await chatService.endSession(BigInt(55), 'sess-active-1', 'CUSTOMER_ENDED');

      expect(res.status).toBe('COMPLETED');
      expect(res.billable_minutes).toBe(3);
      expect(res.gross_amount).toBe(75);
      expect(
        emittedEvents.filter((e) => e.event === 'chat:session:ended').map((e) => e.room)
      ).toEqual(expect.arrayContaining(['chat:sess-active-1', 'user:55', 'astrologer:10']));
    });
  });
});
