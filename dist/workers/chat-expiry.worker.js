"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sweepExpiredChatRequests = sweepExpiredChatRequests;
exports.startChatExpiryWorker = startChatExpiryWorker;
exports.stopChatExpiryWorker = stopChatExpiryWorker;
const database_1 = require("../config/database");
const socket_1 = require("../realtime/socket");
const logger_1 = require("../common/utils/logger");
const presence_service_1 = require("../modules/astrologer-presence/services/presence.service");
const db_clock_1 = require("../common/utils/db-clock");
let timer = null;
let isRunning = false;
/**
 * Sweeps and expires PENDING chat requests that have exceeded their 30-second response window.
 */
async function sweepExpiredChatRequests() {
    if (isRunning)
        return 0;
    isRunning = true;
    try {
        const now = await (0, db_clock_1.getDbNow)();
        const expiredSessions = await database_1.prisma.chat_sessions.findMany({
            where: {
                status: 'PENDING',
                expires_at: { lte: now }
            },
            include: {
                astrologers: {
                    select: { astrologer_id: true, display_name: true }
                }
            },
            take: 50
        });
        if (expiredSessions.length === 0) {
            isRunning = false;
            return 0;
        }
        const io = (0, socket_1.getSocketIO)();
        let expiredCount = 0;
        for (const session of expiredSessions) {
            try {
                const transitioned = await database_1.prisma.$transaction(async (tx) => {
                    // 1. Atomic conditional guard: ONLY expire if still PENDING and genuinely past expires_at.
                    // Prevents overwriting a session that the astrologer just accepted concurrently.
                    const claimed = await tx.chat_sessions.updateMany({
                        where: {
                            chat_session_id: session.chat_session_id,
                            status: 'PENDING',
                            expires_at: { lte: now }
                        },
                        data: {
                            status: 'EXPIRED',
                            billing_status: 'NOT_STARTED',
                            end_reason: 'ASTROLOGER_TIMEOUT',
                            ended_at: now,
                            updated_at: now
                        }
                    });
                    if (claimed.count === 0) {
                        return false;
                    }
                    // 2. Ensure astrologer busy flag is reset ONLY if no other active consultation exists
                    const activeOther = await tx.chat_sessions.findFirst({
                        where: {
                            astrologer_id: session.astrologer_id,
                            status: 'ACTIVE'
                        }
                    });
                    if (!activeOther) {
                        await tx.astrologers.update({
                            where: { astrologer_id: session.astrologer_id },
                            data: { is_busy: false }
                        });
                    }
                    // 3. Record audit event
                    await tx.chat_session_events.create({
                        data: {
                            chat_session_id: session.chat_session_id,
                            event_type: 'REQUEST_EXPIRED',
                            payload: {
                                reason: 'ASTROLOGER_TIMEOUT',
                                expiredAt: now.toISOString()
                            }
                        }
                    });
                    return true;
                });
                if (!transitioned) {
                    continue;
                }
                expiredCount += 1;
                // 4. Notify customer and astrologer via realtime socket
                if (io) {
                    const payload = {
                        chat_session_id: session.chat_session_id,
                        sessionId: session.chat_session_id,
                        status: 'EXPIRED',
                        reason: 'ASTROLOGER_TIMEOUT',
                        message: 'Astrologer did not respond within the time limit. No amount was charged.',
                        serverTimestamp: now.toISOString()
                    };
                    io.to(`user:${session.customer_user_id}`).emit('chat:request:expired', payload);
                    io.to(`astrologer:${session.astrologer_id}`).emit('chat:request:expired', payload);
                    io.to(`user:${session.customer_user_id}`).emit('chat:session:state', payload);
                    io.to(`astrologer:${session.astrologer_id}`).emit('chat:session:state', payload);
                }
                // Recalculate presence safely so astrologer availability is accurate
                presence_service_1.presenceService
                    .recalculateAndSync({
                    astrologerId: session.astrologer_id,
                    changedBy: 'SYSTEM:CHAT_EXPIRY',
                    reason: 'Pending chat request expired'
                })
                    .catch(() => { });
                logger_1.logger.info({ sessionId: session.chat_session_id, astrologerId: session.astrologer_id }, 'Chat request expired due to astrologer response timeout');
            }
            catch (sessionErr) {
                logger_1.logger.error({ err: sessionErr, sessionId: session.chat_session_id }, 'Error expiring chat session');
            }
        }
        isRunning = false;
        return expiredCount;
    }
    catch (err) {
        logger_1.logger.error({ err }, 'Error running chat expiry sweeper');
        isRunning = false;
        return 0;
    }
}
function startChatExpiryWorker(intervalMs = 3000) {
    if (timer)
        return;
    logger_1.logger.info(`Starting Chat Expiry Worker (interval: ${intervalMs}ms)...`);
    timer = setInterval(async () => {
        await sweepExpiredChatRequests();
    }, intervalMs);
}
function stopChatExpiryWorker() {
    if (timer) {
        clearInterval(timer);
        timer = null;
        logger_1.logger.info('Chat Expiry Worker stopped.');
    }
}
