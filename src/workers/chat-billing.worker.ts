import { prisma } from '../config/database';
import { chatBillingService } from '../modules/chat/chat-billing.service';
import { getSocketIO } from '../realtime/socket';
import { logger } from '../common/utils/logger';

let timer: NodeJS.Timeout | null = null;
let isProcessing = false;

/**
 * Periodically processes started-minute debits for all ACTIVE chat sessions.
 * Gracefully terminates sessions whose customer has insufficient wallet balance.
 */
export async function processActiveChatBilling(): Promise<void> {
  if (isProcessing) return;
  isProcessing = true;

  try {
    const activeSessions = await prisma.chat_sessions.findMany({
      where: {
        status: 'ACTIVE',
        billing_status: 'RUNNING'
      },
      select: {
        chat_session_id: true,
        customer_user_id: true,
        astrologer_id: true,
        billing_started_at: true,
        last_billed_minute: true,
        rate_per_minute: true
      },
      take: 50
    });

    const io = getSocketIO();

    for (const session of activeSessions) {
      try {
        const result = await chatBillingService.processIntervalBilling(session.chat_session_id);

        if (result.ended) {
          logger.info(
            { sessionId: session.chat_session_id, reason: result.reason },
            'Active chat consultation terminated automatically by billing engine'
          );

          if (io) {
            const endedAtIso = new Date().toISOString();
            const elapsedOnEnd = session.billing_started_at
              ? Math.max(0, Math.floor((Date.now() - session.billing_started_at.getTime()) / 1000))
              : 0;
            const payload = {
              chat_session_id: session.chat_session_id,
              sessionId: session.chat_session_id,
              status: 'COMPLETED',
              reason: result.reason,
              endReason: result.reason,
              elapsed_seconds: elapsedOnEnd,
              elapsedSeconds: elapsedOnEnd,
              billable_minutes: result.billableMinutes ?? session.last_billed_minute,
              gross_amount: result.grossAmount ?? 0,
              astrologer_earning: result.astrologerEarning ?? 0,
              ended_at: endedAtIso,
              message:
                result.reason === 'INSUFFICIENT_FUNDS'
                  ? 'Chat consultation ended due to insufficient wallet balance.'
                  : 'Chat consultation ended due to a billing issue.'
            };

            io.to(`chat:${session.chat_session_id}`)
              .to(`user:${session.customer_user_id}`)
              .to(`astrologer:${session.astrologer_id}`)
              .emit('chat:session:ended', payload);
          }
        } else if (result.active && io) {
          const elapsed = result.elapsedSeconds ?? 0;
          const billedMins = result.billedMinute ?? session.last_billed_minute;
          const gross = result.grossAmount ?? 0;
          const rate = result.ratePerMinute ?? Number(session.rate_per_minute);
          const startedIso = result.billingStartedAt ?? session.billing_started_at?.toISOString() ?? null;
          const remBal = result.remainingBalance;

          const timerPayload = {
            chat_session_id: session.chat_session_id,
            sessionId: session.chat_session_id,
            elapsed_seconds: elapsed,
            elapsedSeconds: elapsed,
            billable_minutes: billedMins,
            billableMinutes: billedMins,
            gross_amount: gross,
            grossAmount: gross,
            rate_per_minute: rate,
            ratePerMinute: rate,
            remaining_balance: remBal,
            remainingBalance: remBal,
            billing_started_at: startedIso,
            billingStartedAt: startedIso,
            serverTimestamp: new Date().toISOString()
          };
          io.to(`chat:${session.chat_session_id}`)
            .to(`user:${session.customer_user_id}`)
            .to(`astrologer:${session.astrologer_id}`)
            .emit('chat:session:timer', timerPayload);

          if (result.lowBalanceWarning) {
            io.to(`user:${session.customer_user_id}`).emit('chat:billing:low_balance', {
              chat_session_id: session.chat_session_id,
              sessionId: session.chat_session_id,
              remaining_balance: remBal ?? 0,
              remainingBalance: remBal ?? 0,
              rate_per_minute: rate,
              ratePerMinute: rate,
              message: 'Low wallet balance. Please recharge to continue your chat session.'
            });
          }
        }
      } catch (itemErr) {
        logger.error({ err: itemErr, sessionId: session.chat_session_id }, 'Error processing session billing tick');
      }
    }
  } catch (err) {
    logger.error({ err }, 'Error in chat billing worker sweep');
  } finally {
    isProcessing = false;
  }
}

export function startChatBillingWorker(intervalMs = 5000): void {
  if (timer) return;
  logger.info(`Starting Chat Billing Worker (interval: ${intervalMs}ms)...`);
  timer = setInterval(async () => {
    await processActiveChatBilling();
  }, intervalMs);
}

export function stopChatBillingWorker(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
    logger.info('Chat Billing Worker stopped.');
  }
}
