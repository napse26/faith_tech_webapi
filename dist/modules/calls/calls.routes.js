"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.callSignalingRoutes = exports.activeCalls = void 0;
exports.resolveCallSessionId = resolveCallSessionId;
exports.authorizeRtcChannelParticipant = authorizeRtcChannelParticipant;
const crypto_1 = require("crypto");
const express_1 = require("express");
const zod_1 = require("zod");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const validate_1 = require("../../common/middleware/validate");
const app_error_1 = require("../../common/errors/app-error");
const api_response_1 = require("../../common/types/api-response");
const database_1 = require("../../config/database");
const socket_1 = require("../../realtime/socket");
const agora_token_util_1 = require("../partner/agora-token.util");
exports.activeCalls = new Map();
/**
 * Extracts canonical sessionId from either explicit sessionId or `consultation_<sessionId>` channelName.
 */
function resolveCallSessionId(input) {
    const rawSessionId = input.sessionId?.trim();
    if (rawSessionId)
        return rawSessionId;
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
async function authorizeRtcChannelParticipant(params) {
    const sessionId = resolveCallSessionId({
        sessionId: params.sessionId,
        channelName: params.channelName,
    });
    if (!sessionId) {
        throw new app_error_1.BadRequestError('A valid call sessionId (or consultation_<sessionId> channelName) is required to issue an RTC token', 'MISSING_CALL_SESSION_ID');
    }
    const live = exports.activeCalls.get(sessionId);
    if (live) {
        if (live.status === 'REJECTED' || live.status === 'EXPIRED' || live.status === 'ENDED') {
            throw new app_error_1.ConflictError(`Call session is already ${live.status}`, 'CALL_SESSION_CLOSED');
        }
        if (live.customerUserId === params.userId.toString()) {
            return { sessionId: live.sessionId, channelName: live.channelName, role: 'CUSTOMER' };
        }
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { user_id: params.userId },
            select: { astrologer_id: true },
        });
        if (astro && astro.astrologer_id.toString() === live.astrologerId) {
            return { sessionId: live.sessionId, channelName: live.channelName, role: 'ASTROLOGER' };
        }
        throw new app_error_1.ForbiddenError('You are not a participant in this call session', 'CALL_ACCESS_DENIED');
    }
    const billingSession = await database_1.prisma.consultation_billing_sessions.findUnique({
        where: { session_id: sessionId },
        include: { astrologers: { select: { user_id: true } } },
    });
    if (!billingSession) {
        throw new app_error_1.NotFoundError('Call session not found', 'CALL_SESSION_NOT_FOUND');
    }
    if (billingSession.status === 'COMPLETED' || billingSession.status === 'CANCELLED') {
        throw new app_error_1.ConflictError(`Call session is already ${billingSession.status}`, 'CALL_SESSION_CLOSED');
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
    throw new app_error_1.ForbiddenError('You are not a participant in this call session', 'CALL_ACCESS_DENIED');
}
const createCallRequestSchema = zod_1.z.object({
    astrologerId: zod_1.z.union([zod_1.z.number().int().positive(), zod_1.z.string().min(1)]),
    mode: zod_1.z.enum(['AUDIO', 'VIDEO']),
});
const callReasonSchema = zod_1.z.object({
    reason: zod_1.z.string().max(300).optional(),
});
const sharedRtcTokenSchema = zod_1.z
    .object({
    sessionId: zod_1.z.string().min(2).max(100).optional(),
    channelName: zod_1.z.string().min(2).max(100).optional(),
    uid: zod_1.z.number().int().min(0).optional(),
    role: zod_1.z.enum(['publisher', 'subscriber']).default('publisher').optional(),
})
    .refine((d) => Boolean(d.sessionId || d.channelName), {
    message: 'sessionId is required',
    path: ['sessionId'],
});
const router = (0, express_1.Router)();
/**
 * Shared Agora RTC Token endpoint usable by BOTH dharma-darshan-rn & astro-partner-rn.
 * Closed G-09: derives channelName server-side from verified participant session.
 */
router.post('/rtc-token', auth_middleware_1.authenticate, (0, validate_1.validate)({ body: sharedRtcTokenSchema }), async (req, res, next) => {
    try {
        const authorized = await authorizeRtcChannelParticipant({
            userId: req.user.userId,
            sessionId: req.body.sessionId,
            channelName: req.body.channelName,
        });
        const uid = req.body.uid ?? Number(req.user.userId % BigInt(2147483647));
        const data = (0, agora_token_util_1.generateAgoraRtcToken)({
            channelName: authorized.channelName,
            uid,
            role: req.body.role ?? 'publisher',
        });
        res
            .status(200)
            .json((0, api_response_1.createSuccessResponse)(data, 'Agora RTC token issued', req.traceId));
    }
    catch (err) {
        next(err);
    }
});
/**
 * Customer initiates an Audio or Video call -> rings astrologer:<astrologerId> via Socket.IO.
 */
router.post('/requests', auth_middleware_1.authenticateCustomer, (0, validate_1.validate)({ body: createCallRequestSchema }), async (req, res, next) => {
    try {
        const customerUserId = req.user.userId;
        const astrologerIdBig = BigInt(req.body.astrologerId);
        const mode = req.body.mode;
        const [astrologer, customer] = await Promise.all([
            database_1.prisma.astrologers.findUnique({
                where: { astrologer_id: astrologerIdBig },
            }),
            database_1.prisma.users.findUnique({
                where: { user_id: customerUserId },
                select: { full_name: true },
            }),
        ]);
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Astrologer not found');
        }
        if (mode === 'AUDIO' &&
            astrologer.audio_consultations_enabled === false) {
            throw new app_error_1.BadRequestError('Astrologer is currently not accepting audio calls', 'AUDIO_CALLS_DISABLED');
        }
        if (mode === 'VIDEO' &&
            astrologer.video_consultations_enabled === false) {
            throw new app_error_1.BadRequestError('Astrologer is currently not accepting video calls', 'VIDEO_CALLS_DISABLED');
        }
        const sessionId = (0, crypto_1.randomUUID)();
        const channelName = `consultation_${sessionId}`;
        const ratePerMinute = Number(mode === 'VIDEO'
            ? (astrologer.video_rate ?? 0)
            : (astrologer.call_rate ?? 0));
        const timeoutSeconds = 30;
        const expiresAt = new Date(Date.now() + timeoutSeconds * 1000).toISOString();
        const customerName = customer?.full_name || 'Devotee';
        const session = {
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
            const live = exports.activeCalls.get(sessionId);
            if (live && live.status === 'RINGING') {
                live.status = 'EXPIRED';
                const io = (0, socket_1.getSocketIO)();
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
                exports.activeCalls.delete(sessionId);
            }
        }, timeoutSeconds * 1000);
        exports.activeCalls.set(sessionId, session);
        // Ring partner app immediately via Socket.IO
        const io = (0, socket_1.getSocketIO)();
        io?.to(`astrologer:${session.astrologerId}`).emit('call:request:incoming', {
            sessionId,
            channelName,
            mode,
            customerUserId: session.customerUserId,
            customerName,
            ratePerMinute,
            expiresAt,
            timeoutSeconds,
        });
        const customerUid = Number(customerUserId % BigInt(2147483647));
        const rtc = (0, agora_token_util_1.generateAgoraRtcToken)({
            channelName,
            uid: customerUid,
            role: 'publisher',
        });
        res.status(201).json((0, api_response_1.createSuccessResponse)({
            sessionId,
            channelName,
            mode,
            status: 'RINGING',
            ratePerMinute,
            expiresAt,
            rtc,
        }, 'Call request sent to astrologer', req.traceId));
    }
    catch (err) {
        next(err);
    }
});
/**
 * Astrologer accepts ringing call -> emits call:accepted to customer + returns Agora RTC credentials.
 */
router.post('/:sessionId/accept', auth_middleware_1.authenticateAstrologer, auth_middleware_1.requireSelectedAstrologer, async (req, res, next) => {
    try {
        const sessionId = String(req.params.sessionId);
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: req.user.userId },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Astrologer profile not found');
        }
        const session = exports.activeCalls.get(sessionId);
        if (!session) {
            throw new app_error_1.NotFoundError('Call session not found or already expired', 'CALL_SESSION_NOT_FOUND');
        }
        if (session.astrologerId !== astrologer.astrologer_id.toString()) {
            throw new app_error_1.ForbiddenError('You are not the target astrologer for this call session', 'CALL_ACCESS_DENIED');
        }
        if (session.status !== 'RINGING') {
            throw new app_error_1.ConflictError(`Cannot accept call in ${session.status} state`, 'INVALID_CALL_STATE');
        }
        if (session.expiryTimer) {
            clearTimeout(session.expiryTimer);
        }
        const channelName = session.channelName;
        const mode = session.mode;
        session.status = 'ACTIVE';
        await database_1.prisma.astrologers.update({
            where: { astrologer_id: astrologer.astrologer_id },
            data: { is_busy: true, updated_on: new Date() },
        });
        const astroUid = Number(astrologer.astrologer_id % BigInt(2147483647)) + 100000;
        const rtc = (0, agora_token_util_1.generateAgoraRtcToken)({
            channelName,
            uid: astroUid,
            role: 'publisher',
        });
        if (session) {
            (0, socket_1.getSocketIO)()
                ?.to(`user:${session.customerUserId}`)
                .emit('call:accepted', {
                sessionId,
                channelName,
                mode,
                astrologerId: astrologer.astrologer_id.toString(),
                acceptedAt: new Date().toISOString(),
            });
        }
        res.status(200).json((0, api_response_1.createSuccessResponse)({
            sessionId,
            channelName,
            mode,
            status: 'ACTIVE',
            rtc,
        }, 'Call accepted', req.traceId));
    }
    catch (err) {
        next(err);
    }
});
/**
 * Astrologer declines ringing call -> emits call:rejected to customer.
 */
router.post('/:sessionId/reject', auth_middleware_1.authenticateAstrologer, auth_middleware_1.requireSelectedAstrologer, (0, validate_1.validate)({ body: callReasonSchema }), async (req, res, next) => {
    try {
        const sessionId = String(req.params.sessionId);
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: req.user.userId },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Astrologer profile not found');
        }
        const session = exports.activeCalls.get(sessionId);
        if (!session) {
            throw new app_error_1.NotFoundError('Call session not found or already expired', 'CALL_SESSION_NOT_FOUND');
        }
        if (session.astrologerId !== astrologer.astrologer_id.toString()) {
            throw new app_error_1.ForbiddenError('You are not the target astrologer for this call session', 'CALL_ACCESS_DENIED');
        }
        if (session.expiryTimer)
            clearTimeout(session.expiryTimer);
        session.status = 'REJECTED';
        (0, socket_1.getSocketIO)()
            ?.to(`user:${session.customerUserId}`)
            .emit('call:rejected', {
            sessionId,
            mode: session.mode,
            reason: req.body.reason ?? 'ASTROLOGER_DECLINED',
        });
        exports.activeCalls.delete(sessionId);
        res
            .status(200)
            .json((0, api_response_1.createSuccessResponse)({ sessionId, status: 'REJECTED' }, 'Call rejected', req.traceId));
    }
    catch (err) {
        next(err);
    }
});
/**
 * Either customer or astrologer ends the call -> emits call:ended to both parties.
 */
router.post('/:sessionId/end', auth_middleware_1.authenticate, (0, validate_1.validate)({ body: callReasonSchema }), async (req, res, next) => {
    try {
        const sessionId = String(req.params.sessionId);
        const reason = req.body.reason ?? 'ENDED';
        const session = exports.activeCalls.get(sessionId);
        if (!session) {
            const billingSession = await database_1.prisma.consultation_billing_sessions.findUnique({
                where: { session_id: sessionId },
                include: { astrologers: { select: { user_id: true } } },
            });
            if (!billingSession) {
                throw new app_error_1.NotFoundError('Call session not found', 'CALL_SESSION_NOT_FOUND');
            }
            const isParticipant = billingSession.customer_user_id === req.user.userId ||
                billingSession.astrologers?.user_id === req.user.userId;
            if (!isParticipant) {
                throw new app_error_1.ForbiddenError('You are not a participant in this call session', 'CALL_ACCESS_DENIED');
            }
        }
        else {
            let isParticipant = session.customerUserId === req.user.userId.toString();
            if (!isParticipant) {
                const astro = await database_1.prisma.astrologers.findUnique({
                    where: { user_id: req.user.userId },
                    select: { astrologer_id: true },
                });
                isParticipant = Boolean(astro && astro.astrologer_id.toString() === session.astrologerId);
            }
            if (!isParticipant) {
                throw new app_error_1.ForbiddenError('You are not a participant in this call session', 'CALL_ACCESS_DENIED');
            }
            if (session.expiryTimer)
                clearTimeout(session.expiryTimer);
            session.status = 'ENDED';
            const io = (0, socket_1.getSocketIO)();
            const payload = {
                sessionId,
                mode: session.mode,
                reason,
                endedAt: new Date().toISOString(),
            };
            io?.to(`user:${session.customerUserId}`).emit('call:ended', payload);
            io?.to(`astrologer:${session.astrologerId}`).emit('call:ended', payload);
            await database_1.prisma.astrologers
                .update({
                where: { astrologer_id: BigInt(session.astrologerId) },
                data: { is_busy: false, updated_on: new Date() },
            })
                .catch(() => { });
            exports.activeCalls.delete(sessionId);
        }
        res
            .status(200)
            .json((0, api_response_1.createSuccessResponse)({ sessionId, status: 'ENDED', reason }, 'Call ended', req.traceId));
    }
    catch (err) {
        next(err);
    }
});
exports.callSignalingRoutes = router;
