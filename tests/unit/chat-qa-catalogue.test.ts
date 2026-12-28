import { chatService } from '../../src/modules/chat/chat.service';
import { chatBillingService } from '../../src/modules/chat/chat-billing.service';
import { validateAttachmentUpload } from '../../src/modules/chat/chat-attachment.validator';
import { sendChatMessageSchema } from '../../src/modules/chat/chat.schemas';
import { REDACTED_LOG_PATHS } from '../../src/common/utils/logger';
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
    chat_attachments: {
      create: jest.fn(),
    },
    users: { findUnique: jest.fn() },
    customer_details: { findUnique: jest.fn() },
    kundli_profiles: { findFirst: jest.fn() },
    platform_settings: { findUnique: jest.fn(async () => null) },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(async () => [{ now: new Date() }]),
  };
  mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(mockPrisma));
  return { prisma: mockPrisma };
});

jest.mock('../../src/modules/wallet/wallet.service', () => ({
  walletService: {
    getBalance: jest.fn(),
    debit: jest.fn(),
    credit: jest.fn(),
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

describe('Comprehensive QA Catalogue — Gap Closure Suite', () => {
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
    (prisma.$queryRaw as jest.Mock).mockImplementation(async () => [{ now: new Date() }]);
    (astrologerPricingService.resolveActiveRateForConsultation as jest.Mock).mockResolvedValue({
      chargedPrice: 20,
      basePrice: 20,
      offerPrice: null,
      currency: 'INR',
      pricingRequestId: null,
    });
  });

  // =========================================================================
  // SESSION: CHAT-003, CHAT-004, CHAT-008, CHAT-017
  // =========================================================================
  it('CHAT-003: blocks chat request when astrologer account is suspended/not approved', async () => {
    (prisma.astrologers.findFirst as jest.Mock).mockResolvedValueOnce(null);
    await expect(chatService.requestChat(BigInt(55), { astrologerId: 10 })).rejects.toMatchObject({
      errorCode: 'ASTROLOGER_NOT_FOUND',
      statusCode: 404,
    });
  });

  it('CHAT-004: blocks chat when chat service is disabled while astrologer is approved', async () => {
    (prisma.astrologers.findFirst as jest.Mock).mockResolvedValueOnce({
      astrologer_id: BigInt(10),
      display_name: 'Meera',
      onboarding_status: 'APPROVED',
      chat_consultations_enabled: false,
      is_online: true,
      is_busy: false,
    });
    await expect(chatService.requestChat(BigInt(55), { astrologerId: 10 })).rejects.toMatchObject({
      errorCode: 'CHAT_SERVICE_DISABLED',
      statusCode: 400,
    });
  });

  it('CHAT-008: rejects acceptChat after expiry deadline', async () => {
    (prisma.astrologers.findUnique as jest.Mock).mockResolvedValueOnce({
      astrologer_id: BigInt(10),
      user_id: BigInt(100),
    });
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValueOnce({
      chat_session_id: 'sess-expired-late',
      astrologer_id: BigInt(10),
      customer_user_id: BigInt(55),
      status: 'PENDING',
      expires_at: new Date(Date.now() - 5000),
    });
    (prisma.chat_sessions.update as jest.Mock).mockResolvedValueOnce({});

    await expect(chatService.acceptChat(BigInt(100), 'sess-expired-late')).rejects.toMatchObject({
      errorCode: 'CHAT_REQUEST_EXPIRED',
      statusCode: 400,
    });
  });

  it('CHAT-017: admin suspending astrologer rejects PENDING requests and force-settles ACTIVE chats', async () => {
    (prisma.chat_sessions.findMany as jest.Mock).mockResolvedValueOnce([
      { chat_session_id: 'sess-pend-17', customer_user_id: BigInt(55), status: 'PENDING' },
      { chat_session_id: 'sess-act-17', customer_user_id: BigInt(56), status: 'ACTIVE' },
    ]);
    (prisma.chat_sessions.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.chat_session_events.create as jest.Mock).mockResolvedValue({});
    (prisma.chat_sessions.findUnique as jest.Mock)
      .mockResolvedValueOnce({
        chat_session_id: 'sess-act-17',
        customer_user_id: BigInt(56),
        astrologer_id: BigInt(10),
        status: 'ACTIVE',
        rate_per_minute: 20,
        billable_minutes: 2,
        gross_amount: 40,
        commission_percentage: 20,
        billing_started_at: new Date(Date.now() - 90_000),
      })
      .mockResolvedValueOnce({
        chat_session_id: 'sess-act-17',
        customer_user_id: BigInt(56),
        astrologer_id: BigInt(10),
        status: 'ACTIVE',
        rate_per_minute: 20,
        billable_minutes: 2,
        gross_amount: 40,
        commission_percentage: 20,
        billing_started_at: new Date(Date.now() - 90_000),
      })
      .mockResolvedValueOnce({
        chat_session_id: 'sess-act-17',
        status: 'COMPLETED',
        billable_minutes: 2,
        gross_amount: 40,
        astrologer_earning: 32,
        ended_at: new Date(),
      });
    (prisma.astrologers.update as jest.Mock).mockResolvedValue({});

    const impact = await chatService.handleAstrologerSuspended(BigInt(10), BigInt(1), 'Policy violation');
    expect(impact).toEqual({ astrologer_id: 10, rejected_pending: 1, ended_active: 1 });
    expect(emitted.some((e) => e.room === 'user:55' && e.event === 'chat:request:rejected')).toBe(true);
    expect(emitted.some((e) => e.room === 'user:56' && e.event === 'chat:session:ended')).toBe(true);
  });

  // =========================================================================
  // MESSAGING VALIDATION: MSG-002, MSG-003, MSG-004, MSG-011
  // =========================================================================
  it('MSG-002 / MSG-003 / MSG-004 / MSG-011: validates empty, oversized, unsupported type, and Unicode/Hindi text', () => {
    // Empty / whitespace rejected
    expect(sendChatMessageSchema.safeParse({ messageType: 'TEXT', text: '   ' }).success).toBe(false);
    // Oversized (>5000 chars) rejected
    expect(sendChatMessageSchema.safeParse({ messageType: 'TEXT', text: 'a'.repeat(5001) }).success).toBe(false);
    // Unsupported message type rejected
    expect(sendChatMessageSchema.safeParse({ messageType: 'EXECUTABLE', text: 'hi' }).success).toBe(false);
    // Unicode / Emoji / Hindi accepted
    expect(
      sendChatMessageSchema.safeParse({ messageType: 'TEXT', text: 'नमस्ते गुरुजी 🙏✨ कुंडली देखें' }).success
    ).toBe(true);
  });

  // =========================================================================
  // RECEIPTS: REC-004 (Monotonic Read Cursor)
  // =========================================================================
  it('REC-004: ignores backward read cursor without regressing read receipts', async () => {
    const t1 = new Date('2026-12-20T10:00:00Z');
    const t2 = new Date('2026-12-20T10:01:00Z');
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValueOnce({
      chat_session_id: 'sess-rec-4',
      customer_user_id: BigInt(55),
      astrologers: { user_id: BigInt(100) },
    });
    (prisma.chat_messages.findFirst as jest.Mock)
      .mockResolvedValueOnce({ chat_message_id: 'msg-older', sent_at: t1, is_read: true, sender_user_id: BigInt(100) })
      .mockResolvedValueOnce({ chat_message_id: 'msg-newer', sent_at: t2 });

    const res = await chatService.markMessagesRead(BigInt(55), 'sess-rec-4', 'msg-older');
    expect(res.ignored).toBe(true);
    expect(res.updatedCount).toBe(0);
    expect(prisma.chat_messages.updateMany).not.toHaveBeenCalled();
  });

  // =========================================================================
  // BILLING: BILL-015, BILL-016 (Catch-up), BILL-018 (Reconciliation)
  // =========================================================================
  it('BILL-015 & BILL-016: catches up multiple missed intervals with exact paise arithmetic and idempotent keys', async () => {
    const started200sAgo = new Date(Date.now() - 200_000); // minute 4 due, last billed minute 1 -> catches up 2, 3, 4
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValueOnce({
      chat_session_id: 'sess-catchup',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'ACTIVE',
      rate_per_minute: 19.99,
      last_billed_minute: 1,
      billable_minutes: 1,
      gross_amount: 19.99,
      billing_started_at: started200sAgo,
    });
    (prisma.chat_billing_entries.findUnique as jest.Mock).mockResolvedValue(null);
    (walletService.getBalance as jest.Mock).mockResolvedValue({ available_balance: 500 });
    (walletService.debit as jest.Mock)
      .mockResolvedValueOnce({ transactionId: '202' })
      .mockResolvedValueOnce({ transactionId: '203' })
      .mockResolvedValueOnce({ transactionId: '204' });
    (prisma.chat_billing_entries.create as jest.Mock).mockResolvedValue({});
    (prisma.chat_sessions.update as jest.Mock).mockResolvedValue({});

    const res = await chatBillingService.processIntervalBilling('sess-catchup');
    expect(res.active).toBe(true);
    expect(res.billedMinute).toBe(4);
    expect(res.caughtUpMinutes).toBe(3);
    expect(res.grossAmount).toBe(79.96); // exact 4 * 19.99 with zero float drift
    expect(walletService.debit).toHaveBeenCalledTimes(3);
  });

  it('BILL-018: detects discrepancy when ledger sum differs from session gross_amount', async () => {
    (prisma.chat_sessions.findMany as jest.Mock).mockResolvedValueOnce([
      {
        chat_session_id: 'sess-mismatch',
        status: 'COMPLETED',
        billable_minutes: 3,
        gross_amount: 75,
        chat_billing_entries: [
          { amount: 25, status: 'CHARGED' },
          { amount: 25, status: 'CHARGED' },
        ],
      },
    ]);

    const report = await chatBillingService.reconcileSessionBilling('sess-mismatch');
    expect(report.healthy).toBe(false);
    expect(report.discrepancy_count).toBe(1);
    expect(report.discrepancies[0]).toMatchObject({
      chat_session_id: 'sess-mismatch',
      session_gross_amount: 75,
      ledger_gross_amount: 50,
      amount_delta: -25,
    });
  });

  // =========================================================================
  // RECOVERY: NET-007 (Reconnect past grace/expiry deadline)
  // =========================================================================
  it('NET-007: reconnectSession transitions past-deadline PENDING session to terminal EXPIRED', async () => {
    const expiredAt = new Date(Date.now() - 15_000);
    const pendingRow = {
      chat_session_id: 'sess-net-7',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'PENDING',
      billing_status: 'NOT_STARTED',
      rate_per_minute: 20,
      billable_minutes: 0,
      gross_amount: 0,
      requested_at: new Date(Date.now() - 45_000),
      expires_at: expiredAt,
      customer: { user_id: BigInt(55), full_name: 'Devotee', mobile_no: '9999999999' },
      astrologers: { astrologer_id: BigInt(10), user_id: BigInt(100), display_name: 'Meera', profile_image: null },
      chat_billing_entries: [],
    };
    (prisma.chat_sessions.findUnique as jest.Mock)
      .mockResolvedValueOnce(pendingRow)
      .mockResolvedValueOnce({ ...pendingRow, status: 'EXPIRED', end_reason: 'ASTROLOGER_TIMEOUT' });
    (prisma.users.findUnique as jest.Mock).mockResolvedValue({ full_name: 'Devotee' });
    (prisma.customer_details.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.kundli_profiles.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.chat_sessions.updateMany as jest.Mock).mockResolvedValueOnce({ count: 1 });
    (prisma.chat_messages.findFirst as jest.Mock).mockResolvedValueOnce(null);
    (prisma.chat_messages.count as jest.Mock).mockResolvedValueOnce(0);

    const snap = await chatService.reconnectSession(BigInt(55), 'sess-net-7');
    expect(snap.status).toBe('EXPIRED');
    expect(snap.is_terminal).toBe(true);
    expect(snap.can_send_messages).toBe(false);
  });

  // =========================================================================
  // ATTACHMENTS: ATT-001, ATT-002, ATT-003, ATT-004, ATT-005
  // =========================================================================
  it('ATT-001..005: allows valid JPEG, rejects unsupported MIME, oversized file, spoofed signature, and EICAR malware', () => {
    // ATT-001: Valid JPEG with valid FF D8 FF magic bytes
    const ok = validateAttachmentUpload({
      filename: 'kundli_chart.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 102400,
      mediaType: 'IMAGE',
      magicBytesHex: 'ffd8ffe000104a464946',
    });
    expect(ok.sanitizedFilename).toBe('kundli_chart.jpg');

    // ATT-002: Unsupported MIME type rejected
    expect(() =>
      validateAttachmentUpload({
        filename: 'payload.svg',
        mimeType: 'image/svg+xml',
        sizeBytes: 1024,
        mediaType: 'IMAGE',
      })
    ).toThrow(/Unsupported MIME type/i);

    // ATT-003: File exceeds size limit (> 10MB image) rejected
    expect(() =>
      validateAttachmentUpload({
        filename: 'huge.png',
        mimeType: 'image/png',
        sizeBytes: 12 * 1024 * 1024,
        mediaType: 'IMAGE',
      })
    ).toThrow(/exceeds maximum allowed limit/i);

    // ATT-004: Extension/MIME claims JPEG, actual bytes are PNG (or MZ executable) -> rejected
    expect(() =>
      validateAttachmentUpload({
        filename: 'fake.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 2048,
        mediaType: 'IMAGE',
        magicBytesHex: '89504e470d0a1a0a', // PNG bytes pretending to be JPEG
      })
    ).toThrow(/signature does not match/i);

    // ATT-005: EICAR malware test signature rejected
    const eicarBase64 = Buffer.from(
      'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
      'utf8'
    ).toString('base64');
    expect(() =>
      validateAttachmentUpload({
        filename: 'report.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 68,
        mediaType: 'FILE',
        headerBase64: eicarBase64,
      })
    ).toThrow(/malware signature detected/i);
  });

  // =========================================================================
  // ADMIN & SECURITY: ADM-003, ADM-004, BILL-012, SEC-007
  // =========================================================================
  it('ADM-003 / ADM-004 / BILL-012: enforces refund role permission and idempotent single refund', async () => {
    // ADM-003: Unauthorized role rejected
    await expect(
      chatService.adminRefundSession(BigInt(9), ['SUPPORT_VIEWER'], 'sess-1', {
        amount: 20,
        reason: 'Customer disconnect refund',
        idempotencyKey: 'ref-key-1',
      })
    ).rejects.toMatchObject({ errorCode: 'INSUFFICIENT_PERMISSIONS', statusCode: 403 });

    // ADM-004 & BILL-012: Authorized admin refund + idempotent replay produces ONE credit & ONE audit event
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValue({
      chat_session_id: 'sess-ref-1',
      customer_user_id: BigInt(55),
      gross_amount: 60,
    });
    (walletService.credit as jest.Mock)
      .mockResolvedValueOnce({ transactionId: '9001', duplicate: false })
      .mockResolvedValueOnce({ transactionId: '9001', duplicate: true });
    (prisma.chat_session_events.create as jest.Mock).mockResolvedValue({});

    const first = await chatService.adminRefundSession(BigInt(1), ['SUPER_ADMIN'], 'sess-ref-1', {
      amount: 20,
      reason: 'Network disruption refund',
      idempotencyKey: 'ref-key-dup',
    });
    const second = await chatService.adminRefundSession(BigInt(1), ['SUPER_ADMIN'], 'sess-ref-1', {
      amount: 20,
      reason: 'Network disruption refund',
      idempotencyKey: 'ref-key-dup',
    });

    expect(first.idempotent_replay).toBe(false);
    expect(second.idempotent_replay).toBe(true);
    expect(prisma.chat_session_events.create).toHaveBeenCalledTimes(1);
    expect(walletService.credit).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: 'chat:refund:sess-ref-1:ref-key-dup',
        transactionType: 'CHAT_REFUND',
        amount: 20,
      })
    );
  });

  it('BILL-003b: concurrent worker P2002 unique constraint on minute billing skips idempotently instead of killing chat', async () => {
    const started65sAgo = new Date(Date.now() - 65_000);
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValueOnce({
      chat_session_id: 'sess-p2002',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'ACTIVE',
      rate_per_minute: 10,
      last_billed_minute: 1,
      billable_minutes: 1,
      gross_amount: 10,
      billing_started_at: started65sAgo,
    });
    (prisma.chat_billing_entries.findUnique as jest.Mock).mockResolvedValue(null);
    (walletService.getBalance as jest.Mock).mockResolvedValue({ available_balance: 300 });
    (walletService.debit as jest.Mock).mockResolvedValueOnce({ transactionId: '501', duplicate: true });
    (prisma.chat_billing_entries.create as jest.Mock).mockRejectedValueOnce({ code: 'P2002' });

    const res = await chatBillingService.processIntervalBilling('sess-p2002');
    expect(res.active).toBe(true);
    expect((res as any).ended).toBeUndefined();
    expect(prisma.chat_sessions.updateMany).not.toHaveBeenCalled();
  });

  it('BILL-009: ceiling round-off settles 2 min 1 sec (121s) as 3 billable minutes and charges final started minute', async () => {
    const started121sAgo = new Date(Date.now() - 121_000);
    (prisma.chat_sessions.findUnique as jest.Mock)
      .mockResolvedValueOnce({
        chat_session_id: 'sess-ceil-121',
        customer_user_id: BigInt(55),
        astrologer_id: BigInt(10),
        status: 'ACTIVE',
        rate_per_minute: 10,
        commission_percentage: 20,
        last_billed_minute: 2,
        billable_minutes: 2,
        gross_amount: 20,
        billing_started_at: started121sAgo,
      })
      .mockResolvedValueOnce({
        chat_session_id: 'sess-ceil-121',
        status: 'COMPLETED',
        billable_minutes: 3,
        gross_amount: 30,
        astrologer_earning: 24,
        billing_started_at: started121sAgo,
        ended_at: new Date(),
      });
    (prisma.chat_billing_entries.findUnique as jest.Mock).mockResolvedValueOnce(null);
    (walletService.getBalance as jest.Mock).mockResolvedValueOnce({ available_balance: 200 });
    (walletService.debit as jest.Mock).mockResolvedValueOnce({ transactionId: '8803', duplicate: false });
    (prisma.chat_billing_entries.create as jest.Mock).mockResolvedValueOnce({});
    (prisma.chat_sessions.updateMany as jest.Mock).mockResolvedValueOnce({ count: 1 });
    (prisma.astrologers.update as jest.Mock).mockResolvedValueOnce({});
    (prisma.chat_session_events.create as jest.Mock).mockResolvedValueOnce({});

    const settled = await chatBillingService.settleSession('sess-ceil-121', 'CUSTOMER_ENDED', BigInt(55));
    expect(walletService.debit).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 10,
        idempotencyKey: 'chat:sess-ceil-121:minute:3',
      })
    );
    expect(prisma.chat_sessions.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          billable_minutes: 3,
          gross_amount: 30,
          astrologer_earning: 24,
        }),
      })
    );
    expect(settled?.billable_minutes).toBe(3);
  });

  it('CHAT-007b: blocks customer from messaging while acceptChat has not completed billing_status=RUNNING', async () => {
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValueOnce({
      chat_session_id: 'sess-pre-billing',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'ACTIVE',
      billing_status: 'NOT_STARTED',
      astrologers: { user_id: BigInt(20) },
    });

    await expect(
      chatService.sendMessage(BigInt(55), 'sess-pre-billing', { text: 'Hello before accept finishes' })
    ).rejects.toMatchObject({ errorCode: 'CHAT_NOT_ACTIVE', statusCode: 400 });
  });

  // =========================================================================
  // WALLET MINIMUM (5 MIN), LOW-BALANCE (<=2 MIN), PAUSE/RESUME & AUTO-END
  // =========================================================================
  it('WALLET-SCEN-1/2: requires minimum 5-minute balance (₹50 for ₹10/min) before starting chat', async () => {
    (astrologerPricingService.resolveActiveRateForConsultation as jest.Mock).mockResolvedValueOnce({
      chargedPrice: 10,
      basePrice: 10,
      offerPrice: null,
      currency: 'INR',
      pricingRequestId: null,
    });
    (prisma.astrologers.findFirst as jest.Mock).mockResolvedValueOnce({
      astrologer_id: BigInt(10),
      user_id: BigInt(20),
      display_name: 'Acharya Piyush',
      onboarding_status: 'APPROVED',
      chat_consultations_enabled: true,
      chat_rate_per_min: 10,
      commission_percentage: 20,
      is_online: true,
      is_busy: false,
    });
    (prisma.chat_sessions.findFirst as jest.Mock).mockResolvedValueOnce(null);
    (walletService.getBalance as jest.Mock).mockResolvedValueOnce({ available_balance: 49 });

    await expect(
      chatService.requestChat(BigInt(55), { astrologerId: 10 })
    ).rejects.toMatchObject({
      errorCode: 'INSUFFICIENT_BALANCE',
      statusCode: 400,
    });
  });

  it('WALLET-SCEN-3a: emits lowBalanceWarning at exact 2-minute remaining threshold (₹20 at ₹10/min)', async () => {
    const started125sAgo = new Date(Date.now() - 125_000); // minute 3 due, last billed minute 2
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValueOnce({
      chat_session_id: 'sess-lowbal-2m',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'ACTIVE',
      billing_status: 'RUNNING',
      rate_per_minute: 10,
      last_billed_minute: 2,
      billable_minutes: 2,
      gross_amount: 20,
      billing_started_at: started125sAgo,
    });
    (prisma.chat_billing_entries.findUnique as jest.Mock).mockResolvedValueOnce(null);
    // ₹30 before minute-3 debit -> ₹20 remaining (exact 2 min left @ ₹10/min)
    (walletService.getBalance as jest.Mock).mockResolvedValueOnce({ available_balance: 30 });
    (walletService.debit as jest.Mock).mockResolvedValueOnce({ transactionId: '303' });
    (prisma.chat_billing_entries.create as jest.Mock).mockResolvedValueOnce({});
    (prisma.chat_sessions.update as jest.Mock).mockResolvedValueOnce({});

    const res = await chatBillingService.processIntervalBilling('sess-lowbal-2m');
    expect(res.active).toBe(true);
    expect(res.billedMinute).toBe(3);
    expect(res.remainingBalance).toBe(20);
    expect(res.lowBalanceWarning).toBe(true);
  });

  it('WALLET-SCEN-3b: pauses chat during recharge (zero billing & messages blocked) and resumes shifting billing_started_at', async () => {
    const now = new Date('2026-12-28T12:02:00.000Z');
    const startedAt = new Date('2026-12-28T12:00:00.000Z'); // 120s elapsed before pause
    const resumedAt = new Date('2026-12-28T12:03:00.000Z'); // paused for 60s

    // 1. pauseSession
    (prisma.$queryRaw as jest.Mock).mockResolvedValueOnce([{ now }]);
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValueOnce({
      chat_session_id: 'sess-pause-1',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'ACTIVE',
      billing_status: 'RUNNING',
      billing_started_at: startedAt,
      pricing_snapshot: { chargedPrice: 10 },
      astrologers: { user_id: BigInt(20) },
    });
    (prisma.chat_sessions.update as jest.Mock).mockResolvedValueOnce({});
    (prisma.chat_session_events.create as jest.Mock).mockResolvedValueOnce({});

    const pauseRes = await chatService.pauseSession(BigInt(55), 'sess-pause-1', 'WALLET_RECHARGE');
    expect(pauseRes.billing_status).toBe('PAUSED');
    expect(pauseRes.elapsed_seconds).toBe(120);
    expect(emitted.some((e) => e.event === 'chat:session:paused')).toBe(true);

    // 2. processIntervalBilling skips while PAUSED
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValueOnce({
      chat_session_id: 'sess-pause-1',
      status: 'ACTIVE',
      billing_status: 'PAUSED',
      billing_started_at: startedAt,
    });
    const skipped = await chatBillingService.processIntervalBilling('sess-pause-1');
    expect(skipped.active).toBe(false);
    expect(walletService.debit).not.toHaveBeenCalled();

    // 3. sendMessage blocked with CHAT_PAUSED
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValueOnce({
      chat_session_id: 'sess-pause-1',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'ACTIVE',
      billing_status: 'PAUSED',
      astrologers: { user_id: BigInt(20) },
    });
    await expect(
      chatService.sendMessage(BigInt(55), 'sess-pause-1', { text: 'Message while paused' })
    ).rejects.toMatchObject({ errorCode: 'CHAT_PAUSED', statusCode: 400 });

    // 4. resumeSession shifts billing_started_at forward by 60s so elapsed stays 120s
    (prisma.$queryRaw as jest.Mock).mockResolvedValueOnce([{ now: resumedAt }]);
    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValueOnce({
      chat_session_id: 'sess-pause-1',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'ACTIVE',
      billing_status: 'PAUSED',
      billing_started_at: startedAt,
      pricing_snapshot: {
        chargedPrice: 10,
        pause_state: { paused_at: now.toISOString(), reason: 'WALLET_RECHARGE', paused_by_user_id: '55' },
      },
      astrologers: { user_id: BigInt(20) },
    });
    (prisma.chat_sessions.update as jest.Mock).mockResolvedValueOnce({});
    (prisma.chat_session_events.create as jest.Mock).mockResolvedValueOnce({});
    (walletService.getBalance as jest.Mock).mockResolvedValueOnce({ available_balance: 150 });

    const resumeRes = await chatService.resumeSession(BigInt(55), 'sess-pause-1');
    expect(resumeRes.billing_status).toBe('RUNNING');
    expect(resumeRes.is_paused).toBe(false);
    expect(new Date(resumeRes.billing_started_at as Date).toISOString()).toBe(
      new Date(startedAt.getTime() + 60_000).toISOString()
    );
    expect(resumeRes.elapsed_seconds).toBe(120);
    expect(resumeRes.remaining_balance).toBe(150);
    expect(emitted.some((e) => e.event === 'chat:session:resumed')).toBe(true);
  });

  it('WALLET-SCEN-4: ₹55 wallet at ₹10/min auto-ends after 5 minutes (₹50 billed, ₹5 left, INSUFFICIENT_FUNDS)', async () => {
    // At 5m01s (301s elapsed), minute 6 becomes due while 5 minutes (₹50) have already been billed and ₹5 remains
    const started301sAgo = new Date(Date.now() - 301_000);
    (prisma.chat_sessions.findUnique as jest.Mock)
      .mockResolvedValueOnce({
        chat_session_id: 'sess-55rs-10rpm',
        customer_user_id: BigInt(55),
        astrologer_id: BigInt(10),
        status: 'ACTIVE',
        billing_status: 'RUNNING',
        rate_per_minute: 10,
        last_billed_minute: 5,
        billable_minutes: 5,
        gross_amount: 50,
        commission_percentage: 20,
        billing_started_at: started301sAgo,
      })
      // settleSession reads session inside tx
      .mockResolvedValueOnce({
        chat_session_id: 'sess-55rs-10rpm',
        customer_user_id: BigInt(55),
        astrologer_id: BigInt(10),
        status: 'ACTIVE',
        billing_status: 'RUNNING',
        rate_per_minute: 10,
        last_billed_minute: 5,
        billable_minutes: 5,
        gross_amount: 50,
        commission_percentage: 20,
        billing_started_at: started301sAgo,
      })
      .mockResolvedValueOnce({
        chat_session_id: 'sess-55rs-10rpm',
        status: 'COMPLETED',
        billable_minutes: 5,
        gross_amount: 50,
        astrologer_earning: 40,
        ended_at: new Date(),
      });
    (prisma.chat_billing_entries.findUnique as jest.Mock).mockResolvedValue(null);
    (walletService.getBalance as jest.Mock).mockResolvedValue({ available_balance: 5 });
    (prisma.chat_sessions.updateMany as jest.Mock).mockResolvedValueOnce({ count: 1 });
    (prisma.astrologers.update as jest.Mock).mockResolvedValueOnce({});
    (prisma.chat_session_events.create as jest.Mock).mockResolvedValueOnce({});

    const res = await chatBillingService.processIntervalBilling('sess-55rs-10rpm');
    expect(res.active).toBe(false);
    expect(res.ended).toBe(true);
    expect(res.reason).toBe('INSUFFICIENT_FUNDS');
    expect(res.billableMinutes).toBe(5);
    expect(res.grossAmount).toBe(50);
    expect(walletService.debit).not.toHaveBeenCalled(); // ₹5 left is never debited for minute 6
  });

  it('SEC-007: logger redacts authorization headers, tokens, passwords, OTPs, and secrets', () => {
    expect(REDACTED_LOG_PATHS).toEqual(
      expect.arrayContaining([
        'req.headers.authorization',
        'req.headers.cookie',
        'password',
        'token',
        'accessToken',
        'refreshToken',
        'otp',
        '*.password',
        '*.token',
        '*.authorization',
      ])
    );
  });
});
