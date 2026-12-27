import { randomUUID } from 'crypto';
import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  authenticate,
  authenticateAstrologer,
  authenticateCustomer,
  requireSelectedAstrologer,
} from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../common/errors/app-error';
import { createSuccessResponse } from '../../common/types/api-response';
import { prisma } from '../../config/database';
import { getSocketIO } from '../../realtime/socket';
import { generateAgoraRtcToken } from '../partner/agora-token.util';

export interface LiveCallSession {
  sessionId: string;
  channelName: string;
  mode: 'AUDIO' | 'VIDEO';
  customerUserId: string;
  customerName: string;
  astrologerId: string;
  ratePerMinute: number;
  status: 'RINGING' | 'ACTIVE' | 'REJECTED' | 'EXPIRED' | 'ENDED';
  expiresAt: string;
  expiryTimer?: ReturnType<typeof setTimeout>;
}

export const activeCalls = new Map<string, LiveCallSession>();

/**
 * Extracts canonical sessionId from either explicit sessionId or `consultation_<sessionId>` channelName.
 */
export function resolveCallSessionId(input: { sessionId?: string; channelName?: string }): string | null {
  const rawSessionId = input.sessionId?.trim();
  if (rawSessionId) return rawSessionId;
  const rawChannel = input.channelName?.trim();
  if (rawChannel && rawChannel.startsWith('consultation_') && rawChannel.length > 'consultation_'.length) {
    return rawChannel.slice('consultation_'.length);
  }
  return null;
}

/**
 * Verifies that the authenticated user is an authorized participant for the given sessionId
 * (either in-memory activeCalls or persisted consultation_billing_sessions) and returns the
 * server-authoritative Agora channelName (`consultation_<sessionId>`).
 */
export async function authorizeRtcChannelParticipant(params: {
  userId: bigint;
  sessionId?: string;
  channelName?: string;
}): Promise<{ sessionId: string; channelName: string; role: 'CUSTOMER' | 'ASTROLOGER' }> {
  const sessionId = resolveCallSessionId({
    sessionId: params.sessionId,
    channelName: params.channelName,
  });

  if (!sessionId) {
    throw new BadRequestError(
      'A valid call sessionId (or consultation_<sessionId> channelName) is required to issue an RTC token',
      'MISSING_CALL_SESSION_ID'
    );
  }

  const live = activeCalls.get(sessionId);
  if (live) {
    if (live.status === 'REJECTED' || live.status === 'EXPIRED' || live.status === 'ENDED') {
      throw new ConflictError(`Call session is already ${live.status}`, 'CALL_SESSION_CLOSED');
    }
    if (live.customerUserId === params.userId.toString()) {
      return { sessionId: live.sessionId, channelName: live.channelName, role: 'CUSTOMER' };
    }
    const astro = await prisma.astrologers.findUnique({
      where: { user_id: params.userId },
      select: { astrologer_id: true },
    });
    if (astro && astro.astrologer_id.toString() === live.astrologerId) {
      return { sessionId: live.sessionId, channelName: live.channelName, role: 'ASTROLOGER' };
    }
    throw new ForbiddenError(
      'You are not a participant in this call session',
      'CALL_ACCESS_DENIED'
    );
  }

  const billingSession = await prisma.consultation_billing_sessions.findUnique({
    where: { session_id: sessionId },
    include: { astrologers: { select: { user_id: true } } },
  });

  if (!billingSession) {
    throw new NotFoundError('Call session not found', 'CALL_SESSION_NOT_FOUND');
  }
  if (billingSession.status === 'COMPLETED' || billingSession.status === 'CANCELLED') {
    throw new ConflictError(`Call session is already ${billingSession.status}`, 'CALL_SESSION_CLOSED');
  }

  if (billingSession.customer_user_id === params.userId) {
    return {
      sessionId,
      channelName: `consultation_${sessionId}`,
      role: 'CUSTOMER',
    };
  }
  if (billingSession.astrologers?.user_id === params.userId) {
    return {
      sessionId,
      channelName: `consultation_${sessionId}`,
      role: 'ASTROLOGER',
    };
  }

  throw new ForbiddenError(
    'You are not a participant in this call session',
    'CALL_ACCESS_DENIED'
  );
}

const createCallRequestSchema = z.object({
  astrologerId: z.union([z.number().int().positive(), z.string().min(1)]),
  mode: z.enum(['AUDIO', 'VIDEO']),
});

const callReasonSchema = z.object({
  reason: z.string().max(300).optional(),
});

const sharedRtcTokenSchema = z
  .object({
    sessionId: z.string().min(2).max(100).optional(),
    channelName: z.string().min(2).max(100).optional(),
    uid: z.number().int().min(0).optional(),
    role: z.enum(['publisher', 'subscriber']).default('publisher').optional(),
  })
  .refine((d) => Boolean(d.sessionId || d.channelName), {
    message: 'sessionId is required',
    path: ['sessionId'],
  });

const router = Router();

/**
 * Shared Agora RTC Token endpoint usable by BOTH dharma-darshan-rn & astro-partner-rn.
 * Closed G-09: derives channelName server-side from verified participant session.
 */
router.post(
  '/rtc-token',
  authenticate,
  validate({ body: sharedRtcTokenSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const authorized = await authorizeRtcChannelParticipant({
        userId: req.user!.userId,
        sessionId: req.body.sessionId,
        channelName: req.body.channelName,
      });

      const uid =
        req.body.uid ?? Number(req.user!.userId % BigInt(2147483647));
      const data = generateAgoraRtcToken({
        channelName: authorized.channelName,
        uid,
        role: req.body.role ?? 'publisher',
      });
      res
        .status(200)
        .json(createSuccessResponse(data, 'Agora RTC token issued', req.traceId));
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Customer initiates an Audio or Video call -> rings astrologer:<astrologerId> via Socket.IO.
 */
router.post(
  '/requests',
  authenticateCustomer,
  validate({ body: createCallRequestSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const customerUserId = req.user!.userId;
      const astrologerIdBig = BigInt(req.body.astrologerId);
      const mode: 'AUDIO' | 'VIDEO' = req.body.mode;

      const [astrologer, customer] = await Promise.all([
        prisma.astrologers.findUnique({
          where: { astrologer_id: astrologerIdBig },
        }),
        prisma.users.findUnique({
          where: { user_id: customerUserId },
          select: { full_name: true },
        }),
      ]);

      if (!astrologer) {
        throw new NotFoundError('Astrologer not found');
      }
      if (
        mode === 'AUDIO' &&
        astrologer.audio_consultations_enabled === false
      ) {
        throw new BadRequestError(
          'Astrologer is currently not accepting audio calls',
          'AUDIO_CALLS_DISABLED'
        );
      }
      if (
        mode === 'VIDEO' &&
        astrologer.video_consultations_enabled === false
      ) {
        throw new BadRequestError(
          'Astrologer is currently not accepting video calls',
          'VIDEO_CALLS_DISABLED'
        );
      }

      const sessionId = randomUUID();
      const channelName = `consultation_${sessionId}`;
      const ratePerMinute = Number(
        mode === 'VIDEO'
          ? (astrologer.video_rate ?? 0)
          : (astrologer.call_rate ?? 0)
      );
      const timeoutSeconds = 30;
      const expiresAt = new Date(
        Date.now() + timeoutSeconds * 1000
      ).toISOString();
      const customerName = customer?.full_name || 'Devotee';

      const session: LiveCallSession = {
        sessionId,
        channelName,
        mode,
        customerUserId: customerUserId.toString(),
        customerName,
        astrologerId: astrologerIdBig.toString(),
        ratePerMinute,
        status: 'RINGING',
        expiresAt,
      };

      session.expiryTimer = setTimeout(() => {
        const live = activeCalls.get(sessionId);
        if (live && live.status === 'RINGING') {
          live.status = 'EXPIRED';
          const io = getSocketIO();
          io?.to(`astrologer:${live.astrologerId}`).emit('call:request:expired', {
            sessionId,
            mode,
            status: 'EXPIRED',
            reason: 'ASTROLOGER_TIMEOUT',
          });
          io?.to(`user:${live.customerUserId}`).emit('call:request:expired', {
            sessionId,
            mode,
            status: 'EXPIRED',
            reason: 'ASTROLOGER_TIMEOUT',
          });
          activeCalls.delete(sessionId);
        }
      }, timeoutSeconds * 1000);

      activeCalls.set(sessionId, session);

      // Ring partner app immediately via Socket.IO
      const io = getSocketIO();
      io?.to(`astrologer:${session.astrologerId}`).emit(
        'call:request:incoming',
        {
          sessionId,
          channelName,
          mode,
          customerUserId: session.customerUserId,
          customerName,
          ratePerMinute,
          expiresAt,
          timeoutSeconds,
        }
      );

      const customerUid = Number(customerUserId % BigInt(2147483647));
      const rtc = generateAgoraRtcToken({
        channelName,
        uid: customerUid,
        role: 'publisher',
      });

      res.status(201).json(
        createSuccessResponse(
          {
            sessionId,
            channelName,
            mode,
            status: 'RINGING',
            ratePerMinute,
            expiresAt,
            rtc,
          },
          'Call request sent to astrologer',
          req.traceId
        )
      );
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Astrologer accepts ringing call -> emits call:accepted to customer + returns Agora RTC credentials.
 */
router.post(
  '/:sessionId/accept',
  authenticateAstrologer,
  requireSelectedAstrologer,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sessionId = String(req.params.sessionId);
      const astrologer = await prisma.astrologers.findUnique({
        where: { user_id: req.user!.userId },
      });
      if (!astrologer) {
        throw new NotFoundError('Astrologer profile not found');
      }

      const session = activeCalls.get(sessionId);
      if (!session) {
        throw new NotFoundError('Call session not found or already expired', 'CALL_SESSION_NOT_FOUND');
      }
      if (session.astrologerId !== astrologer.astrologer_id.toString()) {
        throw new ForbiddenError(
          'You are not the target astrologer for this call session',
          'CALL_ACCESS_DENIED'
        );
      }
      if (session.status !== 'RINGING') {
        throw new ConflictError(`Cannot accept call in ${session.status} state`, 'INVALID_CALL_STATE');
      }

      if (session.expiryTimer) {
        clearTimeout(session.expiryTimer);
      }

      const channelName = session.channelName;
      const mode = session.mode;
      session.status = 'ACTIVE';

      await prisma.astrologers.update({
        where: { astrologer_id: astrologer.astrologer_id },
        data: { is_busy: true, updated_on: new Date() },
      });

      const astroUid =
        Number(astrologer.astrologer_id % BigInt(2147483647)) + 100000;
      const rtc = generateAgoraRtcToken({
        channelName,
        uid: astroUid,
        role: 'publisher',
      });

      if (session) {
        getSocketIO()
          ?.to(`user:${session.customerUserId}`)
          .emit('call:accepted', {
            sessionId,
            channelName,
            mode,
            astrologerId: astrologer.astrologer_id.toString(),
            acceptedAt: new Date().toISOString(),
          });
      }

      res.status(200).json(
        createSuccessResponse(
          {
            sessionId,
            channelName,
            mode,
            status: 'ACTIVE',
            rtc,
          },
          'Call accepted',
          req.traceId
        )
      );
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Astrologer declines ringing call -> emits call:rejected to customer.
 */
router.post(
  '/:sessionId/reject',
  authenticateAstrologer,
  requireSelectedAstrologer,
  validate({ body: callReasonSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sessionId = String(req.params.sessionId);
      const astrologer = await prisma.astrologers.findUnique({
        where: { user_id: req.user!.userId },
      });
      if (!astrologer) {
        throw new NotFoundError('Astrologer profile not found');
      }

      const session = activeCalls.get(sessionId);
      if (!session) {
        throw new NotFoundError('Call session not found or already expired', 'CALL_SESSION_NOT_FOUND');
      }
      if (session.astrologerId !== astrologer.astrologer_id.toString()) {
        throw new ForbiddenError(
          'You are not the target astrologer for this call session',
          'CALL_ACCESS_DENIED'
        );
      }

      if (session.expiryTimer) clearTimeout(session.expiryTimer);
      session.status = 'REJECTED';
      getSocketIO()
        ?.to(`user:${session.customerUserId}`)
        .emit('call:rejected', {
          sessionId,
          mode: session.mode,
          reason: req.body.reason ?? 'ASTROLOGER_DECLINED',
        });
      activeCalls.delete(sessionId);

      res
        .status(200)
        .json(
          createSuccessResponse(
            { sessionId, status: 'REJECTED' },
            'Call rejected',
            req.traceId
          )
        );
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Either customer or astrologer ends the call -> emits call:ended to both parties.
 */
router.post(
  '/:sessionId/end',
  authenticate,
  validate({ body: callReasonSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sessionId = String(req.params.sessionId);
      const reason = req.body.reason ?? 'ENDED';
      const session = activeCalls.get(sessionId);

      if (!session) {
        const billingSession = await prisma.consultation_billing_sessions.findUnique({
          where: { session_id: sessionId },
          include: { astrologers: { select: { user_id: true } } },
        });
        if (!billingSession) {
          throw new NotFoundError('Call session not found', 'CALL_SESSION_NOT_FOUND');
        }
        const isParticipant =
          billingSession.customer_user_id === req.user!.userId ||
          billingSession.astrologers?.user_id === req.user!.userId;
        if (!isParticipant) {
          throw new ForbiddenError(
            'You are not a participant in this call session',
            'CALL_ACCESS_DENIED'
          );
        }
      } else {
        let isParticipant = session.customerUserId === req.user!.userId.toString();
        if (!isParticipant) {
          const astro = await prisma.astrologers.findUnique({
            where: { user_id: req.user!.userId },
            select: { astrologer_id: true },
          });
          isParticipant = Boolean(astro && astro.astrologer_id.toString() === session.astrologerId);
        }
        if (!isParticipant) {
          throw new ForbiddenError(
            'You are not a participant in this call session',
            'CALL_ACCESS_DENIED'
          );
        }

        if (session.expiryTimer) clearTimeout(session.expiryTimer);
        session.status = 'ENDED';
        const io = getSocketIO();
        const payload = {
          sessionId,
          mode: session.mode,
          reason,
          endedAt: new Date().toISOString(),
        };
        io?.to(`user:${session.customerUserId}`).emit('call:ended', payload);
        io?.to(`astrologer:${session.astrologerId}`).emit('call:ended', payload);

        await prisma.astrologers
          .update({
            where: { astrologer_id: BigInt(session.astrologerId) },
            data: { is_busy: false, updated_on: new Date() },
          })
          .catch(() => {});

        activeCalls.delete(sessionId);
      }

      res
        .status(200)
        .json(
          createSuccessResponse(
            { sessionId, status: 'ENDED', reason },
            'Call ended',
            req.traceId
          )
        );
    } catch (err) {
      next(err);
    }
  }
);

export const callSignalingRoutes = router;
