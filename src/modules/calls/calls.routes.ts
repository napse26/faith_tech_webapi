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
import { BadRequestError, NotFoundError } from '../../common/errors/app-error';
import { createSuccessResponse } from '../../common/types/api-response';
import { prisma } from '../../config/database';
import { getSocketIO } from '../../realtime/socket';
import { generateAgoraRtcToken } from '../partner/agora-token.util';

interface LiveCallSession {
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

const activeCalls = new Map<string, LiveCallSession>();

const createCallRequestSchema = z.object({
  astrologerId: z.union([z.number().int().positive(), z.string().min(1)]),
  mode: z.enum(['AUDIO', 'VIDEO']),
});

const callReasonSchema = z.object({
  reason: z.string().max(300).optional(),
});

const sharedRtcTokenSchema = z.object({
  channelName: z.string().min(2).max(64),
  uid: z.number().int().min(0).optional(),
  role: z.enum(['publisher', 'subscriber']).default('publisher').optional(),
});

const router = Router();

/**
 * Shared Agora RTC Token endpoint usable by BOTH dharma-darshan-rn & astro-partner-rn.
 */
router.post(
  '/rtc-token',
  authenticate,
  validate({ body: sharedRtcTokenSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const uid =
        req.body.uid ?? Number(req.user!.userId % BigInt(2147483647));
      const data = generateAgoraRtcToken({
        channelName: req.body.channelName,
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
      if (session?.expiryTimer) {
        clearTimeout(session.expiryTimer);
      }

      const channelName = session?.channelName || `consultation_${sessionId}`;
      const mode = session?.mode || 'AUDIO';
      if (session) {
        session.status = 'ACTIVE';
      }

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
      const session = activeCalls.get(sessionId);
      if (session) {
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
      }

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

      if (session) {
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
