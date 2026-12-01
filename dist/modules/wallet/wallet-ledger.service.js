"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.walletLedgerService = exports.WalletLedgerService = void 0;
const logger_1 = require("../../common/utils/logger");
class WalletLedgerService {
    /**
     * Records a balanced double-entry journal.
     * Every journal must satisfy: Sum(Debits) === Sum(Credits).
     */
    async recordJournal(tx, input) {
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
            }
            else if (e.entryType === 'CREDIT') {
                totalCredit += roundedAmount;
            }
        }
        totalDebit = Number(totalDebit.toFixed(2));
        totalCredit = Number(totalCredit.toFixed(2));
        if (Math.abs(totalDebit - totalCredit) > 0.01) {
            throw new Error(`Double-entry imbalance in journal ${journalId}: Total Debit (₹${totalDebit}) != Total Credit (₹${totalCredit})`);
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
        logger_1.logger.debug({ journalId, totalDebit, totalCredit }, 'Recorded balanced double-entry journal');
        return createdEntries;
    }
}
exports.WalletLedgerService = WalletLedgerService;
exports.walletLedgerService = new WalletLedgerService();
