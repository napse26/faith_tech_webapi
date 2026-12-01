import { Prisma } from '@prisma/client';
import { logger } from '../../common/utils/logger';

export type LedgerAccountCode =
  | 'CUSTOMER_REAL_WALLET'
  | 'CUSTOMER_PROMO_WALLET'
  | 'CUSTOMER_REFUND_WALLET'
  | 'GATEWAY_CLEARING'
  | 'ASTROLOGER_PAYABLE'
  | 'PLATFORM_REVENUE'
  | 'PROMOTIONAL_EXPENSE'
  | 'REFUND_EXPENSE';

export interface LedgerEntryItem {
  accountCode: LedgerAccountCode;
  entryType: 'DEBIT' | 'CREDIT';
  amount: number; // in Rupees, stored accurately
  currency?: string;
  narration?: string;
}

export interface JournalRecordInput {
  walletId: bigint;
  walletTransactionId?: bigint;
  journalId: string;
  entries: LedgerEntryItem[];
}

export class WalletLedgerService {
  /**
   * Records a balanced double-entry journal.
   * Every journal must satisfy: Sum(Debits) === Sum(Credits).
   */
  async recordJournal(tx: Prisma.TransactionClient, input: JournalRecordInput) {
    const { walletId, walletTransactionId, journalId, entries } = input;

    if (!entries || entries.length < 2) {
      throw new Error(`Invalid journal ${journalId}: A double-entry journal must contain at least 2 entries.`);
    }

    let totalDebit = 0;
    let totalCredit = 0;

    for (const e of entries) {
      const roundedAmount = Number(e.amount.toFixed(2));
      if (roundedAmount <= 0) {
        throw new Error(`Invalid journal entry amount ${roundedAmount} in journal ${journalId}`);
      }
      if (e.entryType === 'DEBIT') {
        totalDebit += roundedAmount;
      } else if (e.entryType === 'CREDIT') {
        totalCredit += roundedAmount;
      }
    }

    totalDebit = Number(totalDebit.toFixed(2));
    totalCredit = Number(totalCredit.toFixed(2));

    if (Math.abs(totalDebit - totalCredit) > 0.01) {
      throw new Error(
        `Double-entry imbalance in journal ${journalId}: Total Debit (₹${totalDebit}) != Total Credit (₹${totalCredit})`
      );
    }

    const createdEntries = [];
    for (const entry of entries) {
      const rec = await tx.wallet_ledger_entries.create({
        data: {
          wallet_id: walletId,
          wallet_transaction_id: walletTransactionId,
          journal_id: journalId,
          account_code: entry.accountCode,
          entry_type: entry.entryType,
          amount: entry.amount,
          currency: entry.currency || 'INR',
          narration: entry.narration,
          created_at: new Date()
        }
      });
      createdEntries.push(rec);
    }

    logger.debug({ journalId, totalDebit, totalCredit }, 'Recorded balanced double-entry journal');
    return createdEntries;
  }
}

export const walletLedgerService = new WalletLedgerService();
