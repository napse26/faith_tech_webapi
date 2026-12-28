import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { walletService } from '../wallet/wallet.service';
import { logger } from '../../common/utils/logger';
import { presenceService } from '../astrologer-presence/services/presence.service';
import { getDbNow } from '../../common/utils/db-clock';
import { platformSettingsService } from '../settings/platform-settings.service';

export class ChatBillingService {
  /**
   * Initializes billing upon astrologer acceptance (ONLY when chat transitions to ACTIVE).
   * Strictly idempotent: debits minute 1 upfront once and marks billing RUNNING.
   */
  async startBilling(sessionId: string) {
    const session = await prisma.chat_sessions.findUnique({
      where: { chat_session_id: sessionId }
    });

    if (!session || session.status !== 'ACTIVE') {
      return;
    }

    const rate = Number(session.rate_per_minute);
    const minuteNumber = 1;
    const idempotencyKey = `chat:${session.chat_session_id}:minute:${minuteNumber}`;

    // Idempotency guard: if minute 1 entry already exists, never double-debit
    const existingEntry = await prisma.chat_billing_entries.findUnique({
      where: { idempotency_key: idempotencyKey }
    });
    if (existingEntry) {
      return;
    }

    const referenceNo = `CHAT_M1_${session.chat_session_id.substring(0, 8).toUpperCase()}`;

    // Atomic debit for first minute
    const debitResult = await walletService.debit({
      userId: session.customer_user_id,
      amount: rate,
      transactionType: 'CHAT_DEBIT',
      referenceNo,
      idempotencyKey,
      remarks: `Minute 1 charge for chat consultation`
    });

    const now = await getDbNow();

    // Record billing entry & anchor billing_started_at strictly AFTER minute-1 debit succeeds
    // so customers are never billed for pre-activation DB latency.
    await Promise.all([
      prisma.chat_billing_entries.create({
        data: {
          chat_session_id: session.chat_session_id,
          minute_number: minuteNumber,
          amount: rate,
          wallet_transaction_id: BigInt(debitResult.transactionId),
          status: 'CHARGED',
          idempotency_key: idempotencyKey,
          billed_at: now
        }
      }),
      prisma.chat_sessions.update({
        where: { chat_session_id: session.chat_session_id },
        data: {
          billing_started_at: now,
          last_billed_minute: 1,
          billable_minutes: 1,
          gross_amount: rate,
          billing_status: 'RUNNING',
          updated_at: now
        }
      })
    ]);

    logger.info({ sessionId, rate, billingStartedAt: now.toISOString() }, 'Started billing minute 1 successfully');
    return { billing_started_at: now };
  }

  /**
   * Charges all due billable started minutes (including safe multi-interval catch-up if worker paused — BILL-016).
   * Uses integer paise arithmetic (BILL-015) and deterministic per-minute idempotency keys (BILL-002/003).
   * If customer wallet has insufficient funds, safely terminates the chat (BILL-006).
   */
  async processIntervalBilling(sessionId: string) {
    const session = await prisma.chat_sessions.findUnique({
      where: { chat_session_id: sessionId }
    });

    if (
      !session ||
      session.status !== 'ACTIVE' ||
      !session.billing_started_at ||
      session.billing_status === 'PAUSED'
    ) {
      return { active: false };
    }

    const now = await getDbNow();
    const elapsedSeconds = Math.max(0, Math.floor((now.getTime() - session.billing_started_at.getTime()) / 1000));
    const requiredMinute = Math.max(1, Math.ceil(Math.max(1, elapsedSeconds) / 60));
    const ratePaise = Math.round(Number(session.rate_per_minute) * 100);
    const rate = ratePaise / 100;

    if (requiredMinute <= session.last_billed_minute) {
      return {
        active: true,
        elapsedSeconds,
        billedMinute: session.last_billed_minute,
        grossAmount: Number(session.gross_amount),
        ratePerMinute: rate,
        billingStartedAt: session.billing_started_at.toISOString(),
        debitedNow: false
      };
    }

    // Bounded catch-up loop if billing worker missed multiple intervals (BILL-016)
    const MAX_CATCHUP_PER_TICK = 10;
    const targetMinute = Math.min(requiredMinute, session.last_billed_minute + MAX_CATCHUP_PER_TICK);
    let currentBilledMinute = session.last_billed_minute;
    let currentGrossPaise = Math.round(Number(session.gross_amount) * 100);
    let debitedMinutesCount = 0;
    let remainingAfter: number | undefined;
    let lowBalanceWarning = false;

    for (let nextMinute = session.last_billed_minute + 1; nextMinute <= targetMinute; nextMinute++) {
      const idempotencyKey = `chat:${session.chat_session_id}:minute:${nextMinute}`;

      // Idempotency guard against concurrent worker sweeps
      const existingEntry = await prisma.chat_billing_entries.findUnique({
        where: { idempotency_key: idempotencyKey }
      });
      if (existingEntry) {
        currentBilledMinute = Math.max(currentBilledMinute, nextMinute);
        continue;
      }

      // Check customer wallet balance before debiting this minute
      const walletBalance = await walletService.getBalance(session.customer_user_id);
      if (walletBalance.available_balance < rate) {
        logger.warn(
          { sessionId, available_balance: walletBalance.available_balance, rate, nextMinute },
          'Insufficient balance for next minute, ending chat'
        );
        const settled = await this.settleSession(sessionId, 'INSUFFICIENT_FUNDS');
        return {
          active: false,
          ended: true,
          reason: 'INSUFFICIENT_FUNDS',
          billableMinutes: settled?.billable_minutes ?? currentBilledMinute,
          grossAmount: Number(settled?.gross_amount ?? currentGrossPaise / 100),
          astrologerEarning: Number(settled?.astrologer_earning ?? 0)
        };
      }

      const referenceNo = `CHAT_M${nextMinute}_${session.chat_session_id.substring(0, 8).toUpperCase()}`;

      try {
        const debitResult = await walletService.debit({
          userId: session.customer_user_id,
          amount: rate,
          transactionType: 'CHAT_DEBIT',
          referenceNo,
          idempotencyKey,
          remarks: `Minute ${nextMinute} charge for chat consultation`
        });

        await prisma.chat_billing_entries.create({
          data: {
            chat_session_id: session.chat_session_id,
            minute_number: nextMinute,
            amount: rate,
            wallet_transaction_id: BigInt(debitResult.transactionId),
            status: 'CHARGED',
            idempotency_key: idempotencyKey,
            billed_at: now
          }
        });

        currentGrossPaise += ratePaise;
        currentBilledMinute = nextMinute;
        debitedMinutesCount += 1;

        await prisma.chat_sessions.update({
          where: { chat_session_id: session.chat_session_id },
          data: {
            last_billed_minute: currentBilledMinute,
            billable_minutes: currentBilledMinute,
            gross_amount: currentGrossPaise / 100,
            updated_at: now
          }
        });

        remainingAfter = Math.max(0, Math.round((walletBalance.available_balance - rate) * 100) / 100);
        // Trigger low-balance warning popup as soon as <= 2 minutes of chat balance remain
        lowBalanceWarning = rate > 0 && remainingAfter <= rate * 2;
      } catch (err: any) {
        // Concurrent worker duplicate key on idempotency_key -> already billed cleanly, NEVER kill active chat!
        if (err?.code === 'P2002') {
          logger.info({ sessionId, nextMinute }, 'Billing minute already recorded concurrently (idempotent skip)');
          currentBilledMinute = Math.max(currentBilledMinute, nextMinute);
          continue;
        }
        logger.error({ err, sessionId, nextMinute }, 'Failed to debit next minute, stopping chat');
        const settled = await this.settleSession(sessionId, 'BILLING_FAILURE');
        return {
          active: false,
          ended: true,
          reason: 'BILLING_FAILURE',
          billableMinutes: settled?.billable_minutes ?? currentBilledMinute,
          grossAmount: Number(settled?.gross_amount ?? currentGrossPaise / 100),
          astrologerEarning: Number(settled?.astrologer_earning ?? 0)
        };
      }
    }

    return {
      active: true,
      elapsedSeconds,
      billedMinute: currentBilledMinute,
      grossAmount: currentGrossPaise / 100,
      ratePerMinute: rate,
      billingStartedAt: session.billing_started_at.toISOString(),
      remainingBalance: remainingAfter,
      lowBalanceWarning,
      debitedNow: debitedMinutesCount > 0,
      caughtUpMinutes: debitedMinutesCount
    };
  }

  /**
   * Finalizes and settles a chat session.
   * Enforces ceiling minute billing (e.g., 2m 01s -> 3 billable minutes) by debiting any
   * unbilled started minutes before settlement so wallet ledger and session totals stay exact.
   * Updates duration, commission, astrologer earnings, and releases astrologer busy status.
   */
  async settleSession(sessionId: string, endReason: string, endedByUserId?: bigint) {
    const session = await prisma.chat_sessions.findUnique({
      where: { chat_session_id: sessionId }
    });

    if (!session || session.status === 'COMPLETED' || session.status === 'CANCELLED' || session.status === 'REJECTED') {
      return session;
    }

    const now = await getDbNow();
    // If session ended while paused for wallet recharge, freeze effective end time at paused_at
    // so paused recharge duration is never billed to the customer.
    const snapshotObj =
      session.pricing_snapshot && typeof session.pricing_snapshot === 'object'
        ? (session.pricing_snapshot as Record<string, any>)
        : null;
    const pausedAtRaw =
      session.billing_status === 'PAUSED' && snapshotObj?.pause_state?.paused_at
        ? new Date(snapshotObj.pause_state.paused_at)
        : null;
    const effectiveEndTime =
      pausedAtRaw && !Number.isNaN(pausedAtRaw.getTime()) && pausedAtRaw.getTime() < now.getTime()
        ? pausedAtRaw
        : now;
    const rateDec = new Prisma.Decimal(session.rate_per_minute);
    const ratePaise = Math.round(Number(session.rate_per_minute) * 100);
    const rate = ratePaise / 100;

    // Ceiling round-off to max started minute (e.g., 0:01..1:00 = 1m, 1:01..2:00 = 2m, 2:01..3:00 = 3m)
    let currentBilledMinute = Math.max(
      Number(session.last_billed_minute ?? 0),
      Number(session.billable_minutes ?? 0)
    );

    if (
      session.billing_started_at &&
      endReason !== 'INSUFFICIENT_FUNDS' &&
      endReason !== 'BILLING_FAILURE'
    ) {
      const elapsedSeconds = Math.max(
        0,
        Math.floor((effectiveEndTime.getTime() - session.billing_started_at.getTime()) / 1000)
      );
      const targetBillableMinutes = Math.max(1, Math.ceil(Math.max(1, elapsedSeconds) / 60));

      if (targetBillableMinutes > currentBilledMinute) {
        const MAX_FINAL_CATCHUP = 10;
        const cappedTarget = Math.min(targetBillableMinutes, currentBilledMinute + MAX_FINAL_CATCHUP);

        for (let nextMinute = currentBilledMinute + 1; nextMinute <= cappedTarget; nextMinute++) {
          const idempotencyKey = `chat:${session.chat_session_id}:minute:${nextMinute}`;
          const existingEntry = await prisma.chat_billing_entries.findUnique({
            where: { idempotency_key: idempotencyKey }
          });
          if (existingEntry) {
            currentBilledMinute = Math.max(currentBilledMinute, nextMinute);
            continue;
          }

          try {
            const walletBalance = await walletService.getBalance(session.customer_user_id);
            if (walletBalance.available_balance < rate) {
              logger.warn(
                { sessionId, available_balance: walletBalance.available_balance, rate, nextMinute },
                'Insufficient balance for final ceiling minute during settlement; settling charged minutes only'
              );
              break;
            }

            const referenceNo = `CHAT_M${nextMinute}_${session.chat_session_id.substring(0, 8).toUpperCase()}`;
            const debitResult = await walletService.debit({
              userId: session.customer_user_id,
              amount: rate,
              transactionType: 'CHAT_DEBIT',
              referenceNo,
              idempotencyKey,
              remarks: `Minute ${nextMinute} charge for chat consultation`
            });

            await prisma.chat_billing_entries.create({
              data: {
                chat_session_id: session.chat_session_id,
                minute_number: nextMinute,
                amount: rate,
                wallet_transaction_id: BigInt(debitResult.transactionId),
                status: 'CHARGED',
                idempotency_key: idempotencyKey,
                billed_at: now
              }
            });

            currentBilledMinute = nextMinute;
          } catch (debitErr: any) {
            if (debitErr?.code === 'P2002') {
              currentBilledMinute = Math.max(currentBilledMinute, nextMinute);
              continue;
            }
            logger.warn(
              { err: debitErr?.message, sessionId, nextMinute },
              'Non-fatal error debiting final ceiling minute during settlement'
            );
            break;
          }
        }
      }
    }

    const billableMinutes = currentBilledMinute > 0 ? currentBilledMinute : (session.billing_started_at ? 1 : 0);
    const grossDec = rateDec.mul(billableMinutes).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const commissionDec = await platformSettingsService.resolveEffectiveCommissionPercentage(
      session.commission_percentage
    );
    const split = platformSettingsService.computeCommissionSplit(grossDec, commissionDec);
    const grossAmount = split.grossAmount.toNumber();
    const platformCommission = split.platformCommission.toNumber();
    const astrologerEarning = split.astrologerEarning.toNumber();

    const updated = await prisma.$transaction(
      async (tx) => {
        // 1. Atomic conditional state guard prevents duplicate settlement on concurrent /end calls
        const claimed = await tx.chat_sessions.updateMany({
          where: {
            chat_session_id: sessionId,
            status: { notIn: ['COMPLETED', 'CANCELLED', 'REJECTED', 'EXPIRED'] }
          },
          data: {
            status: 'COMPLETED',
            billing_status: 'SETTLED',
            ended_at: now,
            ended_by_user_id: endedByUserId,
            end_reason: endReason,
            last_billed_minute: billableMinutes,
            billable_minutes: billableMinutes,
            gross_amount: grossAmount,
            platform_commission: platformCommission,
            astrologer_earning: astrologerEarning,
            updated_at: now
          }
        });

        if (claimed.count === 0) {
          return tx.chat_sessions.findUnique({ where: { chat_session_id: sessionId } });
        }

        const res = await tx.chat_sessions.findUnique({ where: { chat_session_id: sessionId } });

        // 2. Release astrologer availability & create audit event in parallel
        await Promise.all([
          tx.astrologers.update({
            where: { astrologer_id: session.astrologer_id },
            data: {
              is_busy: false,
              total_chat_minutes: { increment: billableMinutes },
              total_earnings: { increment: astrologerEarning },
              total_consultations: { increment: 1 }
            }
          }),
          tx.chat_session_events.create({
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
          })
        ]);

        return res;
      },
      { maxWait: 10000, timeout: 20000 }
    );

    // Synchronize presence after chat session settlement (recalculates ONLINE / AWAY / OFFLINE)
    try {
      await presenceService.onConsultationEnded({
        astrologerId: session.astrologer_id,
        consultationId: sessionId,
        reason: endReason
      });
    } catch (presErr: any) {
      logger.warn({ err: presErr?.message, sessionId }, 'Non-fatal error syncing presence after chat settlement');
    }

    logger.info({ sessionId, billableMinutes, grossAmount, astrologerEarning }, 'Settled chat session successfully');
    return updated;
  }

  /**
   * BILL-018: Reconciles chat_billing_entries (CHARGED ledger sum) against chat_sessions.gross_amount
   * and billable_minutes, emitting structured error alerts when discrepancies are detected.
   */
  async reconcileSessionBilling(sessionId?: string, limit = 100) {
    const sessions = sessionId
      ? await prisma.chat_sessions.findMany({
          where: { chat_session_id: sessionId },
          include: { chat_billing_entries: true }
        })
      : await prisma.chat_sessions.findMany({
          where: { status: { in: ['ACTIVE', 'COMPLETED'] } },
          orderBy: { updated_at: 'desc' },
          take: Math.min(200, Math.max(1, limit)),
          include: { chat_billing_entries: true }
        });

    const discrepancies: Array<{
      chat_session_id: string;
      status: string;
      session_gross_amount: number;
      ledger_gross_amount: number;
      amount_delta: number;
      session_billable_minutes: number;
      ledger_charged_minutes: number;
    }> = [];

    for (const s of sessions) {
      const chargedEntries = (s.chat_billing_entries || []).filter((e) => e.status === 'CHARGED');
      const ledgerPaise = chargedEntries.reduce((sum, e) => sum + Math.round(Number(e.amount) * 100), 0);
      const sessionPaise = Math.round(Number(s.gross_amount) * 100);
      const deltaPaise = Math.abs(ledgerPaise - sessionPaise);

      if (deltaPaise > 1 || chargedEntries.length !== s.billable_minutes) {
        const mismatch = {
          chat_session_id: s.chat_session_id,
          status: s.status,
          session_gross_amount: sessionPaise / 100,
          ledger_gross_amount: ledgerPaise / 100,
          amount_delta: (ledgerPaise - sessionPaise) / 100,
          session_billable_minutes: s.billable_minutes,
          ledger_charged_minutes: chargedEntries.length
        };
        discrepancies.push(mismatch);
        logger.error(
          { alert: 'CHAT_BILLING_RECONCILIATION_MISMATCH', ...mismatch },
          'Billing reconciliation discrepancy detected between chat_sessions and chat_billing_entries'
        );
      }
    }

    return {
      checked_count: sessions.length,
      discrepancy_count: discrepancies.length,
      healthy: discrepancies.length === 0,
      discrepancies
    };
  }
}

export const chatBillingService = new ChatBillingService();
