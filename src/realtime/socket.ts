import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { sessionService } from '../modules/sessions/session.service';
import { prisma } from '../config/database';
import { env } from '../config/env';
import { createRedisPubSubClients } from '../config/redis';
import { logger } from '../common/utils/logger';
import {
  registerPresenceSocketHandlers,
  PresenceAwareSocket
} from '../modules/astrologer-presence/sockets/presence.gateway';
import { chatService } from '../modules/chat/chat.service';
import { resolveAdminPermissions } from '../modules/admin-rbac/rbac-resolver.service';

let io: SocketIOServer | null = null;
let redisPubClient: Redis | null = null;
let redisSubClient: Redis | null = null;

export interface AuthenticatedSocket extends PresenceAwareSocket {
  userId?: bigint;
  astrologerId?: bigint;
  astrologerApproved?: boolean;
  userRole?: string;
  userRoles?: string[];
  deviceId?: string;
  sessionId?: string;
  isPublicObserver?: boolean;
}

export function getCorsOrigins(): string | string[] {
  const allowlist = [
    env.FRONTEND_ASTROLOGER_URL,
    env.FRONTEND_CUSTOMER_URL,
    env.FRONTEND_ADMIN_URL
  ]
    .flatMap((u) => (u ? u.split(',') : []))
    .map((u) => u.trim())
    .filter((u): u is string => Boolean(u));

  if (allowlist.length > 0 && env.NODE_ENV === 'production') {
    return allowlist;
  }
  return '*';
}

/**
 * Initializes the Socket.IO server on the existing Express HTTP server,
 * optionally attaches the Redis Pub/Sub adapter for multi-instance scaling,
 * and binds JWT authentication + chat & presence handlers.
 */
export async function initSocketIO(httpServer: HttpServer): Promise<SocketIOServer> {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: getCorsOrigins(),
      methods: ['GET', 'POST'],
      credentials: true
    },
    transports: ['websocket', 'polling'],
    pingTimeout: 30000,
    pingInterval: 10000
  });

  // Attach Socket.IO Redis Adapter when Redis is configured and reachable
  const pubSub = await createRedisPubSubClients();
  if (pubSub) {
    redisPubClient = pubSub.pubClient;
    redisSubClient = pubSub.subClient;
    io.adapter(createAdapter(redisPubClient, redisSubClient));
    logger.info('Socket.IO Redis adapter attached for multi-instance broadcasting.');
  }

  // Socket Authentication Middleware
  io.use(async (socket: AuthenticatedSocket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization?.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.substring(7)
          : null);

      if (!token) {
        // Allow read-only public presence observers (Homepage / Listing / Detail for guest users)
        // Strictly no userId/astrologerId is assigned, so all chat/astrologer/admin events remain blocked.
        if (socket.handshake.auth?.mode === 'public-presence') {
          socket.isPublicObserver = true;
          socket.userRole = 'GUEST';
          socket.userRoles = ['GUEST'];
          return next();
        }
        return next(new Error('Authentication token required'));
      }

      const payload = sessionService.verifyAccessToken(token) as any;
      if (!payload || !payload.sub) {
        return next(new Error('Invalid or expired authentication token'));
      }

      // Verify active session (revocation & expiration check)
      if (payload.sid) {
        if (payload.typ === 'ASTROLOGER_ACCESS' && payload.astrologerId) {
          const astroSession = await prisma.astrologer_sessions.findUnique({
            where: { id: payload.sid },
            select: { id: true, astrologer_id: true, revoked_at: true, expires_at: true }
          });

          if (
            !astroSession ||
            astroSession.astrologer_id !== BigInt(payload.astrologerId) ||
            astroSession.revoked_at !== null ||
            astroSession.expires_at < new Date()
          ) {
            return next(new Error('Session has been revoked or expired'));
          }
          socket.sessionId = astroSession.id;
        } else {
          const session = await prisma.user_sessions.findUnique({
            where: { id: payload.sid },
            select: { id: true, revoked_at: true, expires_at: true }
          });

          if (!session || session.revoked_at !== null || session.expires_at < new Date()) {
            return next(new Error('Session has been revoked or expired'));
          }
          socket.sessionId = session.id;
        }
      }

      const userId = BigInt(payload.sub);

      // Load user status and roles from PostgreSQL
      const user = await prisma.users.findUnique({
        where: { user_id: userId },
        select: {
          user_id: true,
          status: true,
          is_active: true,
          user_roles: {
            orderBy: { user_role_id: 'asc' },
            include: { roles: true }
          }
        }
      });

      if (!user) {
        return next(new Error('User account not found'));
      }

      const accountStatus = user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE');
      if (accountStatus === 'BLOCKED' || accountStatus === 'SUSPENDED') {
        return next(new Error('Account is blocked or suspended'));
      }

      const userRoles = user.user_roles
        .map((ur) => ur.roles?.role_name)
        .filter((r): r is string => Boolean(r));

      if (userRoles.length === 0) {
        return next(new Error('Account has no assigned role'));
      }

      socket.userId = userId;
      socket.userRoles = userRoles;
      socket.userRole = userRoles[0];

      if (payload.typ === 'ADMIN_ACCESS') {
        const resolved = await resolveAdminPermissions(userId);
        socket.adminPermissions = resolved.permissions;
      }

      const rawDeviceId = socket.handshake.auth?.deviceId || socket.handshake.headers?.['x-device-id'];
      if (rawDeviceId && typeof rawDeviceId === 'string' && rawDeviceId.trim().length > 0) {
        socket.deviceId = rawDeviceId.trim().slice(0, 255);
      }

      // Check if user is an astrologer and verify approval status
      const astro = await prisma.astrologers.findUnique({
        where: { user_id: userId },
        select: { astrologer_id: true, onboarding_status: true }
      });

      if (astro) {
        socket.astrologerId = astro.astrologer_id;
        socket.astrologerApproved =
          astro.onboarding_status === 'APPROVED' || astro.onboarding_status === 'SELECTED';
      }

      next();
    } catch (err: any) {
      logger.warn({ error: err.message }, 'Socket.IO handshake authentication failed');
      next(new Error('Authentication failed'));
    }
  });

  // Socket Connection Handler
  io.on('connection', (socket: AuthenticatedSocket) => {
    const userId = socket.userId?.toString();
    const astrologerId = socket.astrologerId?.toString();

    logger.info(
      { socketId: socket.id, userId, astrologerId, deviceId: socket.deviceId },
      'Socket.IO client connected'
    );

    // Automatically join personal user notification room (existing chat behavior)
    if (userId) {
      socket.join(`user:${userId}`);
    }

    // Automatically join astrologer notification room if user is an astrologer
    if (astrologerId) {
      socket.join(`astrologer:${astrologerId}`);
    }

    // Register Real-Time Astrologer Presence rooms & events
    registerPresenceSocketHandlers(socket);

    // =========================================================================
    // CHAT SOCKET EVENTS (Existing + TDD ACK-based real-time protocol)
    // =========================================================================

    const handleJoinRoom = async (
      data: { sessionId?: string },
      ack?: (res: { ok: boolean; sessionId?: string; status?: string; code?: string; message?: string }) => void
    ) => {
      try {
        const sid = data?.sessionId;
        if (!sid) {
          ack?.({ ok: false, code: 'INVALID_SESSION_ID', message: 'sessionId is required' });
          return;
        }
        const session = await prisma.chat_sessions.findUnique({
          where: { chat_session_id: sid },
          select: {
            customer_user_id: true,
            astrologer_id: true,
            status: true
          }
        });

        if (!session) {
          socket.emit('chat:error', { message: 'Chat session not found' });
          ack?.({ ok: false, code: 'CHAT_SESSION_NOT_FOUND', message: 'Chat session not found' });
          return;
        }

        // Verify participant authorization
        const isCustomer = socket.userId && session.customer_user_id === socket.userId;
        const isAstrologer = socket.astrologerId && session.astrologer_id === socket.astrologerId;

        if (!isCustomer && !isAstrologer) {
          socket.emit('chat:error', { message: 'Unauthorized to join this chat session' });
          ack?.({ ok: false, code: 'FORBIDDEN', message: 'Unauthorized to join this chat session' });
          return;
        }

        await socket.join(`chat:${sid}`);
        logger.info({ socketId: socket.id, sessionId: sid }, 'Socket joined chat room');
        socket.emit('chat:joined', { sessionId: sid, status: session.status });
        socket.to(`chat:${sid}`).emit('chat:peer:connected', {
          sessionId: sid,
          chat_session_id: sid,
          userId: socket.userId?.toString(),
          isAstrologer: !!socket.astrologerId,
          connectedAt: new Date().toISOString()
        });
        ack?.({ ok: true, sessionId: sid, status: session.status });
      } catch (err: any) {
        logger.error({ err, sessionId: data?.sessionId }, 'Error in chat join handler');
        ack?.({ ok: false, code: 'INTERNAL_ERROR', message: err?.message || 'Failed to join chat room' });
      }
    };

    const handleLeaveRoom = (
      data: { sessionId?: string },
      ack?: (res: { ok: boolean }) => void
    ) => {
      if (data?.sessionId) {
        socket.leave(`chat:${data.sessionId}`);
        logger.info({ socketId: socket.id, sessionId: data.sessionId }, 'Socket left chat room');
      }
      ack?.({ ok: true });
    };

    // Join / leave chat room (legacy + TDD aliases with ACK)
    socket.on('chat:join', handleJoinRoom);
    socket.on('chat:session:join', handleJoinRoom);
    socket.on('chat:leave', handleLeaveRoom);
    socket.on('chat:session:leave', handleLeaveRoom);

    // Lightweight per-socket anti-spam window for chat:message:send & chat:typing
    const msgSendTimestamps: number[] = [];
    let lastTypingEmitMs = 0;

    // Send chat message over Socket.IO with durable PostgreSQL commit BEFORE ACK & broadcast
    socket.on(
      'chat:message:send',
      async (
        data: {
          sessionId?: string;
          clientMessageId?: string;
          messageType?: 'TEXT' | 'IMAGE' | 'VOICE' | 'FILE' | 'PROFILE_CARD';
          text?: string;
          messageText?: string;
          attachmentId?: string;
        },
        ack?: (res: { ok: boolean; message?: any; code?: string; error?: string }) => void
      ) => {
        if (!socket.userId) {
          ack?.({ ok: false, code: 'UNAUTHORIZED', error: 'Authentication required' });
          return;
        }
        const nowMs = Date.now();
        while (msgSendTimestamps.length > 0 && nowMs - msgSendTimestamps[0] > 10000) {
          msgSendTimestamps.shift();
        }
        if (msgSendTimestamps.length >= 20) {
          ack?.({ ok: false, code: 'RATE_LIMITED', error: 'Too many messages sent. Please slow down.' });
          return;
        }
        msgSendTimestamps.push(nowMs);

        const sid = data?.sessionId;
        const text = (data?.text ?? data?.messageText ?? '').trim();
        if (!sid || (!text && !data?.attachmentId)) {
          ack?.({ ok: false, code: 'VALIDATION_ERROR', error: 'sessionId and message text or attachment are required' });
          return;
        }
        if (text.length > 4000) {
          ack?.({ ok: false, code: 'INVALID_PAYLOAD', error: 'Message exceeds maximum length of 4000 characters' });
          return;
        }

        try {
          // Ensure sender socket is in room so it stays synced
          if (!socket.rooms.has(`chat:${sid}`)) {
            await socket.join(`chat:${sid}`);
          }

          const saved = await chatService.sendMessage(socket.userId, sid, {
            messageType: data.messageType || 'TEXT',
            text,
            attachmentId: data.attachmentId,
            clientMessageId: data.clientMessageId
          });

          ack?.({ ok: true, message: saved });
        } catch (err: any) {
          logger.warn(
            { err: err?.message, code: err?.code, sessionId: sid, userId: socket.userId.toString() },
            'chat:message:send rejected'
          );
          ack?.({
            ok: false,
            code: err?.code || 'MESSAGE_SEND_FAILED',
            error: err?.message || 'Unable to send message'
          });
        }
      }
    );

    // Recipient delivery ACK (honest delivery semantics: SENT -> DELIVERED -> READ)
    socket.on(
      'chat:message:delivered',
      async (
        data: { sessionId?: string; messageId?: string; chat_message_id?: string },
        ack?: (res: { ok: boolean }) => void
      ) => {
        const sid = data?.sessionId;
        const msgId = data?.messageId || data?.chat_message_id;
        if (!sid || !msgId || !socket.userId || !socket.rooms.has(`chat:${sid}`)) {
          ack?.({ ok: false });
          return;
        }
        socket.to(`chat:${sid}`).emit('chat:message:delivered', {
          sessionId: sid,
          chat_session_id: sid,
          messageId: msgId,
          chat_message_id: msgId,
          deliveredToUserId: socket.userId.toString(),
          deviceId: socket.deviceId,
          deliveredAt: new Date().toISOString()
        });
        ack?.({ ok: true });
      }
    );

    const emitTyping = (sessionId: string | undefined, isTyping: boolean) => {
      if (!sessionId || !socket.rooms.has(`chat:${sessionId}`)) return;
      const nowMs = Date.now();
      if (isTyping && nowMs - lastTypingEmitMs < 400) return;
      lastTypingEmitMs = nowMs;
      const payload = {
        sessionId,
        chat_session_id: sessionId,
        userId: socket.userId?.toString(),
        isAstrologer: !!socket.astrologerId,
        isTyping
      };
      socket.to(`chat:${sessionId}`).emit('chat:typing', payload);
      socket.to(`chat:${sessionId}`).emit(isTyping ? 'chat:typing:start' : 'chat:typing:stop', payload);
    };

    // Typing indicators (legacy + TDD aliases)
    socket.on('chat:typing', (data: { sessionId: string; isTyping: boolean }) => {
      emitTyping(data?.sessionId, Boolean(data?.isTyping));
    });
    socket.on('chat:typing:start', (data: { sessionId: string }) => {
      emitTyping(data?.sessionId, true);
    });
    socket.on('chat:typing:stop', (data: { sessionId: string }) => {
      emitTyping(data?.sessionId, false);
    });

    // Read receipt event (legacy + TDD cursor alias with ACK)
    const handleMarkRead = async (
      data: { sessionId?: string; messageIds?: string[]; lastReadMessageId?: string },
      ack?: (res: { ok: boolean; updatedCount?: number; readAt?: string; error?: string }) => void
    ) => {
      if (!data?.sessionId || !socket.userId) {
        ack?.({ ok: false, error: 'sessionId is required' });
        return;
      }
      try {
        const res = await chatService.markMessagesRead(
          socket.userId,
          data.sessionId,
          data.lastReadMessageId
        );
        ack?.({ ok: true, updatedCount: res.updatedCount, readAt: res.readAt });
      } catch (err: any) {
        logger.error({ err, sessionId: data.sessionId }, 'Error in chat read handler');
        ack?.({ ok: false, error: err?.message || 'Failed to mark messages read' });
      }
    };

    socket.on('chat:read', handleMarkRead);
    socket.on('chat:read:cursor', handleMarkRead);

    // Notify peers in any active chat rooms before Socket.IO removes rooms on disconnect
    socket.on('disconnecting', (reason) => {
      for (const room of socket.rooms) {
        if (room.startsWith('chat:')) {
          const sid = room.slice(5);
          socket.to(room).emit('chat:peer:disconnected', {
            sessionId: sid,
            chat_session_id: sid,
            userId: socket.userId?.toString(),
            isAstrologer: !!socket.astrologerId,
            reason,
            disconnectedAt: new Date().toISOString()
          });
        }
      }
    });

    socket.on('disconnect', (reason) => {
      logger.info({ socketId: socket.id, userId, reason }, 'Socket.IO client disconnected');
    });
  });

  logger.info('Socket.IO realtime server initialized');
  return io;
}

/**
 * Returns the active Socket.IO server instance, or null if not yet initialized.
 */
export function getSocketIO(): SocketIOServer | null {
  return io;
}

/**
 * Closes the Socket.IO instance and Redis Pub/Sub clients cleanly on shutdown.
 */
export async function closeSocketIO(): Promise<void> {
  if (io) {
    await new Promise<void>((resolve) => {
      io!.close(() => {
        logger.info('Socket.IO server closed');
        io = null;
        resolve();
      });
    });
  }
  if (redisPubClient) {
    try {
      await redisPubClient.quit();
    } catch {
      redisPubClient.disconnect();
    }
    redisPubClient = null;
  }
  if (redisSubClient) {
    try {
      await redisSubClient.quit();
    } catch {
      redisSubClient.disconnect();
    }
    redisSubClient = null;
  }
}
