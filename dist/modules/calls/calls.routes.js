"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.callSignalingRoutes = void 0;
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
const activeCalls = new Map();
const createCallRequestSchema = zod_1.z.object({
    astrologerId: zod_1.z.union([zod_1.z.number().int().positive(), zod_1.z.string().min(1)]),
    mode: zod_1.z.enum(['AUDIO', 'VIDEO']),
});
const callReasonSchema = zod_1.z.object({
    reason: zod_1.z.string().max(300).optional(),
});
const sharedRtcTokenSchema = zod_1.z.object({
    channelName: zod_1.z.string().min(2).max(64),
    uid: zod_1.z.number().int().min(0).optional(),
    role: zod_1.z.enum(['publisher', 'subscriber']).default('publisher').optional(),
});
const router = (0, express_1.Router)();
/**
 * Shared Agora RTC Token endpoint usable by BOTH dharma-darshan-rn & astro-partner-rn.
 */
router.post('/rtc-token', auth_middleware_1.authenticate, (0, validate_1.validate)({ body: sharedRtcTokenSchema }), async (req, res, next) => {
    try {
        const uid = req.body.uid ?? Number(req.user.userId % BigInt(2147483647));
        const data = (0, agora_token_util_1.generateAgoraRtcToken)({
            channelName: req.body.channelName,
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
            const live = activeCalls.get(sessionId);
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
                activeCalls.delete(sessionId);
            }
        }, timeoutSeconds * 1000);
        activeCalls.set(sessionId, session);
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
        const session = activeCalls.get(sessionId);
        if (session?.expiryTimer) {
            clearTimeout(session.expiryTimer);
        }
        const channelName = session?.channelName || `consultation_${sessionId}`;
        const mode = session?.mode || 'AUDIO';
        if (session) {
            session.status = 'ACTIVE';
        }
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
        const session = activeCalls.get(sessionId);
        if (session) {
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
            activeCalls.delete(sessionId);
        }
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
        const session = activeCalls.get(sessionId);
        if (session) {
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
            activeCalls.delete(sessionId);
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
