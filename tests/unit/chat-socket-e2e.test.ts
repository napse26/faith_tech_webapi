import http from 'http';
import { AddressInfo } from 'net';
import { io as ioc, Socket as ClientSocket } from 'socket.io-client';
import { initSocketIO, closeSocketIO } from '../../src/realtime/socket';
import { sessionService } from '../../src/modules/sessions/session.service';
import { prisma } from '../../src/config/database';
import { chatService } from '../../src/modules/chat/chat.service';

jest.mock('../../src/config/redis', () => ({
  createRedisPubSubClients: jest.fn().mockResolvedValue(null),
  isRedisAvailable: jest.fn().mockReturnValue(false),
}));

jest.mock('../../src/modules/astrologer-presence/sockets/presence.gateway', () => ({
  registerPresenceSocketHandlers: jest.fn(),
}));

jest.mock('../../src/modules/sessions/session.service', () => ({
  sessionService: {
    verifyAccessToken: jest.fn(),
  },
}));

jest.mock('../../src/config/database', () => ({
  prisma: {
    user_sessions: { findUnique: jest.fn() },
    astrologer_sessions: { findUnique: jest.fn() },
    users: { findUnique: jest.fn() },
    astrologers: { findUnique: jest.fn() },
    chat_sessions: { findUnique: jest.fn() },
    chat_messages: {
      findFirst: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
    },
  },
}));

function connectClient(port: number, token?: string, deviceId = 'test-dev'): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const sock = ioc(`http://127.0.0.1:${port}`, {
      auth: token ? { token, deviceId } : {},
      transports: ['websocket'],
      reconnection: false,
      timeout: 5000,
    });
    sock.once('connect', () => resolve(sock));
    sock.once('connect_error', (err) => reject(err));
  });
}

function waitOnce<T = any>(sock: ClientSocket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timeout waiting for ${event}`)), timeoutMs);
    sock.once(event, (payload: T) => {
      clearTimeout(t);
      resolve(payload);
    });
  });
}

describe('Real-Time Chat Socket.IO Gateway — Live Two-Client Protocol Tests', () => {
  let httpServer: http.Server;
  let port: number;
  let custSock: ClientSocket | null = null;
  let astroSock: ClientSocket | null = null;
  let intruderSock: ClientSocket | null = null;

  beforeAll(async () => {
    httpServer = http.createServer();
    await initSocketIO(httpServer);
    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    port = (httpServer.address() as AddressInfo).port;
  });

  afterAll(async () => {
    custSock?.disconnect();
    astroSock?.disconnect();
    intruderSock?.disconnect();
    await closeSocketIO();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  });

  beforeEach(() => {
    jest.clearAllMocks();

    // Token mapping for 3 distinct users: Customer (55), Astrologer (100 -> astroId 10), Intruder (999)
    (sessionService.verifyAccessToken as jest.Mock).mockImplementation((token: string) => {
      if (token === 'cust-token') return { sub: '55', sid: 'sid-c' };
      if (token === 'astro-token') return { sub: '100', sid: 'sid-a', typ: 'ASTROLOGER_ACCESS', astrologerId: '10' };
      if (token === 'intruder-token') return { sub: '999', sid: 'sid-i' };
      return null;
    });

    const future = new Date(Date.now() + 60000);
    (prisma.user_sessions.findUnique as jest.Mock).mockResolvedValue({
      id: 'sid-c',
      revoked_at: null,
      expires_at: future,
    });
    (prisma.astrologer_sessions.findUnique as jest.Mock).mockResolvedValue({
      id: 'sid-a',
      astrologer_id: BigInt(10),
      revoked_at: null,
      expires_at: future,
    });

    (prisma.users.findUnique as jest.Mock).mockImplementation(async ({ where }: any) => {
      const id = where.user_id;
      const role = id === BigInt(100) ? 'ASTROLOGER' : 'CUSTOMER';
      return {
        user_id: id,
        status: 'ACTIVE',
        is_active: true,
        user_roles: [{ roles: { role_name: role } }],
      };
    });

    (prisma.astrologers.findUnique as jest.Mock).mockImplementation(async ({ where }: any) => {
      if (where.user_id === BigInt(100)) {
        return { astrologer_id: BigInt(10), onboarding_status: 'SELECTED' };
      }
      return null;
    });

    (prisma.chat_sessions.findUnique as jest.Mock).mockResolvedValue({
      chat_session_id: 'sess-live-1',
      customer_user_id: BigInt(55),
      astrologer_id: BigInt(10),
      status: 'ACTIVE',
      astrologers: { user_id: BigInt(100) },
    });
  });

  afterEach(() => {
    custSock?.disconnect();
    astroSock?.disconnect();
    intruderSock?.disconnect();
    custSock = null;
    astroSock = null;
    intruderSock = null;
  });

  it('rejects unauthenticated sockets during handshake (SEC-001)', async () => {
    await expect(connectClient(port, undefined)).rejects.toThrow(/Authentication token required/i);
  });

  it('blocks unauthorized room join with FORBIDDEN and allows authorized Customer & Astrologer join (SEC-004)', async () => {
    custSock = await connectClient(port, 'cust-token', 'cust-dev-1');
    astroSock = await connectClient(port, 'astro-token', 'astro-dev-1');
    intruderSock = await connectClient(port, 'intruder-token', 'intruder-dev-1');

    const custAck = await new Promise<any>((r) =>
      custSock!.emit('chat:session:join', { sessionId: 'sess-live-1' }, r)
    );
    const astroAck = await new Promise<any>((r) =>
      astroSock!.emit('chat:session:join', { sessionId: 'sess-live-1' }, r)
    );
    const intruderAck = await new Promise<any>((r) =>
      intruderSock!.emit('chat:session:join', { sessionId: 'sess-live-1' }, r)
    );

    expect(custAck).toMatchObject({ ok: true, sessionId: 'sess-live-1', status: 'ACTIVE' });
    expect(astroAck).toMatchObject({ ok: true, sessionId: 'sess-live-1', status: 'ACTIVE' });
    expect(intruderAck).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  });

  it('delivers real-time messages (persist -> ACK -> broadcast), typing, delivered & read receipts between Customer and Astrologer', async () => {
    custSock = await connectClient(port, 'cust-token', 'cust-dev-1');
    astroSock = await connectClient(port, 'astro-token', 'astro-dev-1');

    await new Promise<any>((r) => custSock!.emit('chat:session:join', { sessionId: 'sess-live-1' }, r));
    await new Promise<any>((r) => astroSock!.emit('chat:session:join', { sessionId: 'sess-live-1' }, r));

    // Typing indicator
    const typingPromise = waitOnce(astroSock, 'chat:typing');
    custSock.emit('chat:typing:start', { sessionId: 'sess-live-1' });
    const typingEvt = await typingPromise;
    expect(typingEvt).toMatchObject({ sessionId: 'sess-live-1', isTyping: true, isAstrologer: false });

    // Message send with ACK -> peer receives chat:message:new
    const now = new Date();
    (prisma.chat_messages.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.chat_messages.create as jest.Mock).mockResolvedValue({
      chat_message_id: 'msg-live-1',
      chat_session_id: 'sess-live-1',
      sender_user_id: BigInt(55),
      message_type: 'TEXT',
      message_text: 'Namaste Acharya Ji!',
      client_message_id: 'c-101',
      is_read: false,
      sent_at: now,
      attachment: null,
    });

    const astroNewMsgPromise = waitOnce(astroSock, 'chat:message:new');
    const sendAck = await new Promise<any>((r) =>
      custSock!.emit(
        'chat:message:send',
        { sessionId: 'sess-live-1', text: 'Namaste Acharya Ji!', clientMessageId: 'c-101' },
        r
      )
    );
    const astroReceived = await astroNewMsgPromise;

    expect(sendAck.ok).toBe(true);
    expect(sendAck.message.chat_message_id).toBe('msg-live-1');
    expect(astroReceived.message_text).toBe('Namaste Acharya Ji!');
    expect(astroReceived.sender_role).toBe('CUSTOMER');

    // Honest Delivery ACK (SENT -> DELIVERED)
    const deliveredPromise = waitOnce(custSock, 'chat:message:delivered');
    astroSock.emit('chat:message:delivered', { sessionId: 'sess-live-1', messageId: 'msg-live-1' });
    const delivEvt = await deliveredPromise;
    expect(delivEvt).toMatchObject({ sessionId: 'sess-live-1', messageId: 'msg-live-1' });

    // Read cursor (DELIVERED -> READ) emits both chat:messages:read and chat:read:update
    (prisma.chat_messages.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    const readUpdatePromise = waitOnce(custSock, 'chat:read:update');
    const readAck = await new Promise<any>((r) =>
      astroSock!.emit('chat:read:cursor', { sessionId: 'sess-live-1' }, r)
    );
    const readEvt = await readUpdatePromise;
    expect(readAck.ok).toBe(true);
    expect(readEvt.sessionId).toBe('sess-live-1');

    // Oversized message rejected cleanly (MSG-003)
    const oversizeAck = await new Promise<any>((r) =>
      custSock!.emit(
        'chat:message:send',
        { sessionId: 'sess-live-1', text: 'x'.repeat(4005), clientMessageId: 'c-over' },
        r
      )
    );
    expect(oversizeAck).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' });

    // Scenario C #3: When Customer loses internet, Astrologer receives chat:peer:disconnected warning!
    const peerDiscPromise = waitOnce(astroSock, 'chat:peer:disconnected');
    custSock.disconnect();
    const peerDiscEvt = await peerDiscPromise;
    expect(peerDiscEvt).toMatchObject({ sessionId: 'sess-live-1', isAstrologer: false });
  });
});
