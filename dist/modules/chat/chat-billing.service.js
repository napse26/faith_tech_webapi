"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.chatBillingService = exports.ChatBillingService = void 0;
const client_1 = require("@prisma/client");
const database_1 = require("../../config/database");
const wallet_service_1 = require("../wallet/wallet.service");
const logger_1 = require("../../common/utils/logger");
const presence_service_1 = require("../astrologer-presence/services/presence.service");
const platform_settings_service_1 = require("../settings/platform-settings.service");
class ChatBillingService {
    /**
     * Initializes billing upon astrologer acceptance.
     * Debits minute 1 upfront and marks billing RUNNING.
     */
    async startBilling(sessionId) {
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId }
        });
        if (!session || session.status !== 'ACTIVE') {
            return;
        }
        const rate = Number(session.rate_per_minute);
        const minuteNumber = 1;
        const idempotencyKey = `chat:${session.chat_session_id}:minute:${minuteNumber}`;
        const referenceNo = `CHAT_M1_${session.chat_session_id.substring(0, 8).toUpperCase()}`;
        // Atomic debit for first minute
        const debitResult = await wallet_service_1.walletService.debit({
            userId: session.customer_user_id,
            amount: rate,
            transactionType: 'CHAT_DEBIT',
            referenceNo,
            idempotencyKey,
            remarks: `Minute 1 charge for chat consultation`
        });
        // Record billing entry
        await database_1.prisma.chat_billing_entries.create({
            data: {
                chat_session_id: session.chat_session_id,
                minute_number: minuteNumber,
                amount: rate,
                wallet_transaction_id: BigInt(debitResult.transactionId),
                status: 'CHARGED',
                idempotency_key: idempotencyKey,
                billed_at: new Date()
            }
        });
        // Update session state
        await database_1.prisma.chat_sessions.update({
            where: { chat_session_id: session.chat_session_id },
            data: {
                last_billed_minute: 1,
                billable_minutes: 1,
                gross_amount: rate,
                billing_status: 'RUNNING',
                updated_at: new Date()
            }
        });
        logger_1.logger.info({ sessionId, rate }, 'Started billing minute 1 successfully');
    }
    /**
     * Charges the next billable started minute.
     * If customer wallet has insufficient funds, safely terminates the chat.
     */
    async processIntervalBilling(sessionId) {
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId }
        });
        if (!session || session.status !== 'ACTIVE' || !session.billing_started_at) {
            return { active: false };
        }
        const elapsedSeconds = Math.max(0, (Date.now() - session.billing_started_at.getTime()) / 1000);
        const requiredMinute = Math.max(1, Math.ceil(elapsedSeconds / 60));
        if (requiredMinute <= session.last_billed_minute) {
            return { active: true, billedMinute: session.last_billed_minute };
        }
        const nextMinute = session.last_billed_minute + 1;
        const rate = Number(session.rate_per_minute);
        // Check customer wallet balance first
        const walletBalance = await wallet_service_1.walletService.getBalance(session.customer_user_id);
        if (walletBalance.available_balance < rate) {
            logger_1.logger.warn({ sessionId, available_balance: walletBalance.available_balance, rate }, 'Insufficient balance for next minute, ending chat');
            await this.settleSession(sessionId, 'INSUFFICIENT_FUNDS');
            return { active: false, ended: true, reason: 'INSUFFICIENT_FUNDS' };
        }
        const idempotencyKey = `chat:${session.chat_session_id}:minute:${nextMinute}`;
        const referenceNo = `CHAT_M${nextMinute}_${session.chat_session_id.substring(0, 8).toUpperCase()}`;
        try {
            const debitResult = await wallet_service_1.walletService.debit({
                userId: session.customer_user_id,
                amount: rate,
                transactionType: 'CHAT_DEBIT',
                referenceNo,
                idempotencyKey,
                remarks: `Minute ${nextMinute} charge for chat consultation`
            });
            await database_1.prisma.chat_billing_entries.create({
                data: {
                    chat_session_id: session.chat_session_id,
                    minute_number: nextMinute,
                    amount: rate,
                    wallet_transaction_id: BigInt(debitResult.transactionId),
                    status: 'CHARGED',
                    idempotency_key: idempotencyKey,
                    billed_at: new Date()
                }
            });
            const updatedGross = Number((Number(session.gross_amount) + rate).toFixed(2));
            await database_1.prisma.chat_sessions.update({
                where: { chat_session_id: session.chat_session_id },
                data: {
                    last_billed_minute: nextMinute,
                    billable_minutes: nextMinute,
                    gross_amount: updatedGross,
                    updated_at: new Date()
                }
            });
            return { active: true, billedMinute: nextMinute, grossAmount: updatedGross };
        }
        catch (err) {
            logger_1.logger.error({ err, sessionId, nextMinute }, 'Failed to debit next minute, stopping chat');
            await this.settleSession(sessionId, 'BILLING_FAILURE');
            return { active: false, ended: true, reason: 'BILLING_FAILURE' };
        }
    }
    /**
     * Finalizes and settles a chat session.
     * Updates duration, commission, astrologer earnings, and releases astrologer busy status.
     */
    async settleSession(sessionId, endReason, endedByUserId) {
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId }
        });
        if (!session || session.status === 'COMPLETED' || session.status === 'CANCELLED' || session.status === 'REJECTED') {
            return session;
        }
        const now = new Date();
        const rateDec = new client_1.Prisma.Decimal(session.rate_per_minute);
        const billableMinutes = session.billable_minutes > 0 ? session.billable_minutes : (session.billing_started_at ? 1 : 0);
        const grossDec = rateDec.mul(billableMinutes).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        const commissionDec = await platform_settings_service_1.platformSettingsService.resolveEffectiveCommissionPercentage(session.commission_percentage);
        const split = platform_settings_service_1.platformSettingsService.computeCommissionSplit(grossDec, commissionDec);
        const grossAmount = split.grossAmount.toNumber();
        const platformCommission = split.platformCommission.toNumber();
        const astrologerEarning = split.astrologerEarning.toNumber();
        const updated = await database_1.prisma.$transaction(async (tx) => {
            // 1. Mark session COMPLETED & SETTLED
            const res = await tx.chat_sessions.update({
                where: { chat_session_id: sessionId },
                data: {
                    status: 'COMPLETED',
                    billing_status: 'SETTLED',
                    ended_at: now,
                    ended_by_user_id: endedByUserId,
                    end_reason: endReason,
                    billable_minutes: billableMinutes,
                    gross_amount: grossAmount,
                    platform_commission: platformCommission,
                    astrologer_earning: astrologerEarning,
                    updated_at: now
                }
            });
            // 2. Release astrologer availability
            await tx.astrologers.update({
                where: { astrologer_id: session.astrologer_id },
                data: {
                    is_busy: false,
                    total_chat_minutes: { increment: billableMinutes },
                    total_earnings: { increment: astrologerEarning },
                    total_consultations: { increment: 1 }
                }
            });
            // 3. Create session event audit
            await tx.chat_session_events.create({
                data: {
                    chat_session_id: sessionId,
                    actor_user_id: endedByUserId,
                    event_type: 'SESSION_COMPLETED',
                    payload: {
                        endReason,
                        billableMinutes,
                        grossAmount,
                        astrologerEarning,
                        platformCommission
                    }
                }
            });
            return res;
        });
        // Synchronize presence after chat session settlement (recalculates ONLINE / AWAY / OFFLINE)
        try {
            await presence_service_1.presenceService.onConsultationEnded({
                astrologerId: session.astrologer_id,
                consultationId: sessionId,
                reason: endReason
            });
        }
        catch (presErr) {
            logger_1.logger.warn({ err: presErr?.message, sessionId }, 'Non-fatal error syncing presence after chat settlement');
        }
        logger_1.logger.info({ sessionId, billableMinutes, grossAmount, astrologerEarning }, 'Settled chat session successfully');
        return updated;
    }
}
exports.ChatBillingService = ChatBillingService;
exports.chatBillingService = new ChatBillingService();
