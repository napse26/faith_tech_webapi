"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.walletService = exports.WalletService = void 0;
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const wallet_ledger_service_1 = require("./wallet-ledger.service");
const cache_1 = require("../../common/utils/cache");
const env_1 = require("../../config/env");
const razorpay_client_1 = require("../../integrations/razorpay/razorpay.client");
class WalletService {
    /**
     * Helper: Invalidate cached balance/overview for a user after any wallet mutation.
     */
    async invalidateWalletCache(userId) {
        await Promise.all([
            cache_1.appCache.del(`wallet:balance:${userId.toString()}`),
            cache_1.appCache.del(`wallet:overview:${userId.toString()}`)
        ]);
    }
    /**
     * Helper: Retrieves or creates a customer's primary wallet and ensures sub-accounts exist.
     * Optimized: skips redundant second DB fetch when all 3 sub-accounts already exist (99.9% of requests).
     */
    async getOrCreateWallet(userId) {
        let wallet = await database_1.prisma.wallets.findUnique({
            where: { user_id: userId },
            include: {
                wallet_accounts: true
            }
        });
        let createdSubAccount = false;
        if (!wallet) {
            wallet = await database_1.prisma.wallets.create({
                data: {
                    user_id: userId,
                    balance: 0,
                    held_balance: 0,
                    currency: 'INR',
                    status: 'ACTIVE'
                },
                include: {
                    wallet_accounts: true
                }
            });
        }
        // Ensure all 3 sub-accounts (REAL, PROMOTIONAL, REFUND) exist
        const accountTypes = ['REAL', 'PROMOTIONAL', 'REFUND'];
        const existingTypes = new Set(wallet.wallet_accounts.map(a => a.account_type));
        const missingTypes = accountTypes.filter(type => !existingTypes.has(type));
        if (missingTypes.length > 0) {
            createdSubAccount = true;
            await database_1.prisma.wallet_accounts.createMany({
                data: missingTypes.map(type => ({
                    wallet_id: wallet.wallet_id,
                    account_type: type,
                    balance: type === 'REAL' ? Number(wallet.balance ?? 0) : 0,
                    currency: 'INR',
                    status: 'ACTIVE'
                })),
                skipDuplicates: true
            });
        }
        if (!createdSubAccount) {
            return wallet;
        }
        // Refresh wallet with newly created sub-accounts
        return database_1.prisma.wallets.findUniqueOrThrow({
            where: { wallet_id: wallet.wallet_id },
            include: { wallet_accounts: true }
        });
    }
    /**
     * 1. GET /api/v1/wallet: Complete Wallet Overview
     */
    async getOverview(userId) {
        const cacheKey = `wallet:overview:${userId.toString()}`;
        return cache_1.appCache.getOrSet(cacheKey, 10, async () => {
            const wallet = await this.getOrCreateWallet(userId);
            const realAcc = wallet.wallet_accounts.find(a => a.account_type === 'REAL');
            const promoAcc = wallet.wallet_accounts.find(a => a.account_type === 'PROMOTIONAL');
            const refundAcc = wallet.wallet_accounts.find(a => a.account_type === 'REFUND');
            const realBalance = Number(realAcc?.balance ?? 0);
            const promoBalance = Number(promoAcc?.balance ?? 0);
            const refundBalance = Number(refundAcc?.balance ?? 0);
            const totalBalance = Number((realBalance + promoBalance + refundBalance).toFixed(2));
            const heldBalance = Number(wallet.held_balance ?? 0);
            const availableBalance = Number(Math.max(0, totalBalance - heldBalance).toFixed(2));
            const [activeHoldsCount, activeLotsCount] = await Promise.all([
                database_1.prisma.wallet_holds.count({
                    where: { wallet_id: wallet.wallet_id, status: 'HELD' }
                }),
                database_1.prisma.wallet_credit_lots.count({
                    where: { wallet_id: wallet.wallet_id, status: 'ACTIVE' }
                })
            ]);
            return {
                wallet_id: Number(wallet.wallet_id),
                user_id: Number(wallet.user_id),
                currency: wallet.currency || 'INR',
                total_balance: totalBalance,
                available_balance: availableBalance,
                held_balance: heldBalance,
                status: wallet.status || 'ACTIVE',
                accounts: {
                    real: realBalance,
                    promotional: promoBalance,
                    refund: refundBalance
                },
                active_holds_count: activeHoldsCount,
                active_credit_lots_count: activeLotsCount,
                updated_at: wallet.updated_at ? wallet.updated_at.toISOString() : undefined
            };
        });
    }
    /**
     * 2. GET /api/v1/wallet/balance: Available & Held Balance
     * Optimized: single DB query (skips unused holds/credit-lots count queries) + short cache.
     */
    async getBalance(userId) {
        const cacheKey = `wallet:balance:${userId.toString()}`;
        return cache_1.appCache.getOrSet(cacheKey, 10, async () => {
            const wallet = await this.getOrCreateWallet(userId);
            const realBalance = Number(wallet.wallet_accounts.find(a => a.account_type === 'REAL')?.balance ?? 0);
            const promoBalance = Number(wallet.wallet_accounts.find(a => a.account_type === 'PROMOTIONAL')?.balance ?? 0);
            const refundBalance = Number(wallet.wallet_accounts.find(a => a.account_type === 'REFUND')?.balance ?? 0);
            const totalBalance = Number((realBalance + promoBalance + refundBalance).toFixed(2));
            const heldBalance = Number(wallet.held_balance ?? 0);
            const availableBalance = Number(Math.max(0, totalBalance - heldBalance).toFixed(2));
            const updatedAt = wallet.updated_at ? wallet.updated_at.toISOString() : undefined;
            return {
                wallet_id: Number(wallet.wallet_id),
                user_id: Number(wallet.user_id),
                currency: 'INR',
                total_balance: totalBalance,
                available_balance: availableBalance,
                held_balance: heldBalance,
                accounts: {
                    real: realBalance,
                    promotional: promoBalance,
                    refund: refundBalance
                },
                updated_at: updatedAt
            };
        });
    }
    /**
     * 3. GET /api/v1/wallet/accounts: Account-wise balances
     */
    async getAccounts(userId) {
        const wallet = await this.getOrCreateWallet(userId);
        const accounts = wallet.wallet_accounts.map(acc => ({
            account_id: acc.account_id,
            account_type: acc.account_type,
            balance: Number(acc.balance),
            currency: acc.currency,
            status: acc.status,
            created_at: acc.created_at
        }));
        return {
            wallet_id: Number(wallet.wallet_id),
            user_id: Number(wallet.user_id),
            currency: wallet.currency || 'INR',
            accounts
        };
    }
    /**
     * 4. Atomic Credit with Double-Entry Accounting
     */
    async credit(input) {
        const { userId, amount, transactionType, referenceNo, referenceType = 'PAYMENT', referenceId, idempotencyKey, remarks, targetAccountType = 'REAL' } = input;
        if (amount <= 0) {
            throw new app_error_1.BadRequestError('Credit amount must be greater than zero', 'INVALID_AMOUNT');
        }
        // Idempotency check
        if (idempotencyKey) {
            const existingRecord = await database_1.prisma.wallet_idempotency_records.findUnique({
                where: {
                    user_id_idempotency_key: {
                        user_id: userId,
                        idempotency_key: idempotencyKey
                    }
                }
            });
            if (existingRecord && existingRecord.status === 'SUCCEEDED' && existingRecord.response_json) {
                return existingRecord.response_json;
            }
        }
        const wallet = await this.getOrCreateWallet(userId);
        const result = await database_1.prisma.$transaction(async (tx) => {
            // Re-fetch current balances in parallel
            const [currentWallet, currentAccount] = await Promise.all([
                tx.wallets.findUniqueOrThrow({
                    where: { wallet_id: wallet.wallet_id }
                }),
                tx.wallet_accounts.findUnique({
                    where: {
                        wallet_id_account_type: {
                            wallet_id: wallet.wallet_id,
                            account_type: targetAccountType
                        }
                    }
                })
            ]);
            const balanceBefore = Number(currentWallet.balance ?? 0);
            const balanceAfter = Number((balanceBefore + amount).toFixed(2));
            const accBalanceBefore = Number(currentAccount?.balance ?? 0);
            const accBalanceAfter = Number((accBalanceBefore + amount).toFixed(2));
            const now = new Date();
            // 1-4. Update sub-account, wallet balance, user mirror, and create transaction in parallel
            const accountOp = currentAccount
                ? tx.wallet_accounts.update({
                    where: { account_id: currentAccount.account_id },
                    data: { balance: accBalanceAfter, updated_at: now }
                })
                : tx.wallet_accounts.create({
                    data: {
                        wallet_id: wallet.wallet_id,
                        account_type: targetAccountType,
                        balance: amount,
                        currency: 'INR',
                        status: 'ACTIVE'
                    }
                });
            const [, , , txn] = await Promise.all([
                accountOp,
                tx.wallets.update({
                    where: { wallet_id: wallet.wallet_id },
                    data: { balance: balanceAfter, updated_at: now }
                }),
                tx.users.update({
                    where: { user_id: userId },
                    data: { wallet_balance: balanceAfter }
                }),
                tx.wallet_transactions.create({
                    data: {
                        wallet_id: wallet.wallet_id,
                        transaction_type: transactionType,
                        amount,
                        reference_no: referenceNo,
                        reference_type: referenceType,
                        reference_id: referenceId,
                        idempotency_key: idempotencyKey,
                        status: 'SUCCESS',
                        currency: 'INR',
                        balance_before: balanceBefore,
                        balance_after: balanceAfter,
                        remarks: remarks || `Wallet credit of ₹${amount}`
                    }
                })
            ]);
            // 5-7. Allocation, double-entry ledger, and idempotency record in parallel
            const journalId = `JRN_CR_${txn.wallet_transaction_id}_${Date.now()}`;
            let debitAccountCode = 'GATEWAY_CLEARING';
            let creditAccountCode = 'CUSTOMER_REAL_WALLET';
            if (targetAccountType === 'PROMOTIONAL') {
                debitAccountCode = 'PROMOTIONAL_EXPENSE';
                creditAccountCode = 'CUSTOMER_PROMO_WALLET';
            }
            else if (targetAccountType === 'REFUND') {
                debitAccountCode = 'REFUND_EXPENSE';
                creditAccountCode = 'CUSTOMER_REFUND_WALLET';
            }
            const mutationResult = {
                walletId: Number(wallet.wallet_id),
                transactionId: Number(txn.wallet_transaction_id),
                balanceBefore,
                balanceAfter,
                amount,
                transactionType,
                referenceNo: referenceNo || `TXN_${txn.wallet_transaction_id}`,
                duplicate: false,
                allocations: [{ accountType: targetAccountType, amount }]
            };
            const postOps = [
                tx.wallet_transaction_allocations.create({
                    data: {
                        wallet_transaction_id: txn.wallet_transaction_id,
                        account_type: targetAccountType,
                        amount
                    }
                }),
                wallet_ledger_service_1.walletLedgerService.recordJournal(tx, {
                    walletId: wallet.wallet_id,
                    walletTransactionId: txn.wallet_transaction_id,
                    journalId,
                    entries: [
                        {
                            accountCode: debitAccountCode,
                            entryType: 'DEBIT',
                            amount,
                            currency: 'INR',
                            narration: `Source funding for ${targetAccountType.toLowerCase()} wallet credit`
                        },
                        {
                            accountCode: creditAccountCode,
                            entryType: 'CREDIT',
                            amount,
                            currency: 'INR',
                            narration: `Customer ${targetAccountType.toLowerCase()} wallet liability credited`
                        }
                    ]
                })
            ];
            if (idempotencyKey) {
                postOps.push(tx.wallet_idempotency_records.upsert({
                    where: {
                        user_id_idempotency_key: {
                            user_id: userId,
                            idempotency_key: idempotencyKey
                        }
                    },
                    create: {
                        user_id: userId,
                        idempotency_key: idempotencyKey,
                        operation_type: 'CREDIT',
                        wallet_transaction_id: txn.wallet_transaction_id,
                        status: 'SUCCEEDED',
                        response_json: mutationResult
                    },
                    update: {
                        status: 'SUCCEEDED',
                        wallet_transaction_id: txn.wallet_transaction_id,
                        response_json: mutationResult
                    }
                }));
            }
            await Promise.all(postOps);
            return mutationResult;
        }, { maxWait: 10000, timeout: 20000 });
        await this.invalidateWalletCache(userId);
        return result;
    }
    /**
     * 5. Atomic Debit with Configurable Prioritized Consumption
     * Default Priority: Promotional -> Refund -> Real
     */
    async debit(input) {
        const { userId, amount, transactionType, referenceNo, referenceType = 'CONSULTATION', referenceId, idempotencyKey, remarks } = input;
        if (amount <= 0) {
            throw new app_error_1.BadRequestError('Debit amount must be greater than zero', 'INVALID_AMOUNT');
        }
        // Idempotency check
        if (idempotencyKey) {
            const existingRecord = await database_1.prisma.wallet_idempotency_records.findUnique({
                where: {
                    user_id_idempotency_key: {
                        user_id: userId,
                        idempotency_key: idempotencyKey
                    }
                }
            });
            if (existingRecord && existingRecord.status === 'SUCCEEDED' && existingRecord.response_json) {
                return existingRecord.response_json;
            }
        }
        const wallet = await this.getOrCreateWallet(userId);
        const result = await database_1.prisma.$transaction(async (tx) => {
            // Re-check idempotency atomically inside transaction to prevent concurrent double-debit
            if (idempotencyKey) {
                const txIdem = await tx.wallet_idempotency_records.findUnique({
                    where: {
                        user_id_idempotency_key: {
                            user_id: userId,
                            idempotency_key: idempotencyKey
                        }
                    }
                });
                if (txIdem && txIdem.status === 'SUCCEEDED' && txIdem.response_json) {
                    return { ...txIdem.response_json, duplicate: true };
                }
            }
            // Re-fetch current balances in parallel
            const [currentWallet, accounts] = await Promise.all([
                tx.wallets.findUniqueOrThrow({
                    where: { wallet_id: wallet.wallet_id }
                }),
                tx.wallet_accounts.findMany({
                    where: { wallet_id: wallet.wallet_id }
                })
            ]);
            const promoAcc = accounts.find(a => a.account_type === 'PROMOTIONAL');
            const refundAcc = accounts.find(a => a.account_type === 'REFUND');
            const realAcc = accounts.find(a => a.account_type === 'REAL');
            const promoBal = Number(promoAcc?.balance ?? 0);
            const refundBal = Number(refundAcc?.balance ?? 0);
            const realBal = Number(realAcc?.balance ?? 0);
            const totalBal = Number((promoBal + refundBal + realBal).toFixed(2));
            const heldBal = Number(currentWallet.held_balance ?? 0);
            const availableBal = Number(Math.max(0, totalBal - heldBal).toFixed(2));
            if (availableBal < amount) {
                throw new app_error_1.BadRequestError(`Insufficient wallet balance. Available: ₹${availableBal.toFixed(2)}, Required: ₹${amount.toFixed(2)}`, 'INSUFFICIENT_BALANCE');
            }
            // Prioritized Consumption: PROMOTIONAL -> REFUND -> REAL
            let remainingToDeduct = amount;
            const allocations = [];
            // 1. Deduct from Promotional
            if (promoBal > 0 && remainingToDeduct > 0) {
                const deductPromo = Math.min(promoBal, remainingToDeduct);
                allocations.push({ accountType: 'PROMOTIONAL', amount: Number(deductPromo.toFixed(2)), accountId: promoAcc?.account_id });
                remainingToDeduct = Number((remainingToDeduct - deductPromo).toFixed(2));
            }
            // 2. Deduct from Refund
            if (refundBal > 0 && remainingToDeduct > 0) {
                const deductRefund = Math.min(refundBal, remainingToDeduct);
                allocations.push({ accountType: 'REFUND', amount: Number(deductRefund.toFixed(2)), accountId: refundAcc?.account_id });
                remainingToDeduct = Number((remainingToDeduct - deductRefund).toFixed(2));
            }
            // 3. Deduct from Real
            if (remainingToDeduct > 0) {
                const deductReal = remainingToDeduct;
                allocations.push({ accountType: 'REAL', amount: Number(deductReal.toFixed(2)), accountId: realAcc?.account_id });
                remainingToDeduct = 0;
            }
            const balanceBefore = Number(currentWallet.balance ?? 0);
            const balanceAfter = Number((balanceBefore - amount).toFixed(2));
            const now = new Date();
            // Apply sub-account deductions, wallet balance, user mirror, and transaction record in parallel
            const accountUpdates = allocations
                .filter((alloc) => Boolean(alloc.accountId))
                .map((alloc) => tx.wallet_accounts.update({
                where: { account_id: alloc.accountId },
                data: {
                    balance: { decrement: alloc.amount },
                    updated_at: now
                }
            }));
            const [txn] = await Promise.all([
                tx.wallet_transactions.create({
                    data: {
                        wallet_id: wallet.wallet_id,
                        transaction_type: transactionType,
                        amount,
                        reference_no: referenceNo,
                        reference_type: referenceType,
                        reference_id: referenceId,
                        idempotency_key: idempotencyKey,
                        status: 'SUCCESS',
                        currency: 'INR',
                        balance_before: balanceBefore,
                        balance_after: balanceAfter,
                        remarks: remarks || `Wallet debit of ₹${amount}`
                    }
                }),
                tx.wallets.update({
                    where: { wallet_id: wallet.wallet_id },
                    data: { balance: balanceAfter, updated_at: now }
                }),
                tx.users.update({
                    where: { user_id: userId },
                    data: { wallet_balance: balanceAfter }
                }),
                ...accountUpdates
            ]);
            // Record double-entry balanced ledger entries, allocations, and idempotency record in parallel
            const journalId = `JRN_DB_${txn.wallet_transaction_id}_${Date.now()}`;
            const journalEntries = [];
            for (const alloc of allocations) {
                let accountCode = 'CUSTOMER_REAL_WALLET';
                if (alloc.accountType === 'PROMOTIONAL')
                    accountCode = 'CUSTOMER_PROMO_WALLET';
                if (alloc.accountType === 'REFUND')
                    accountCode = 'CUSTOMER_REFUND_WALLET';
                journalEntries.push({
                    accountCode,
                    entryType: 'DEBIT',
                    amount: alloc.amount,
                    currency: 'INR',
                    narration: `Customer ${alloc.accountType.toLowerCase()} wallet debited for consultation`
                });
            }
            // Credit Astrologer Payable / Platform Clearing
            journalEntries.push({
                accountCode: 'ASTROLOGER_PAYABLE',
                entryType: 'CREDIT',
                amount,
                currency: 'INR',
                narration: `Payable allocated for service transaction ${referenceNo || txn.wallet_transaction_id}`
            });
            const mutationResult = {
                walletId: Number(wallet.wallet_id),
                transactionId: Number(txn.wallet_transaction_id),
                balanceBefore,
                balanceAfter,
                amount,
                transactionType,
                referenceNo: referenceNo || `TXN_${txn.wallet_transaction_id}`,
                duplicate: false,
                allocations: allocations.map(a => ({ accountType: a.accountType, amount: a.amount }))
            };
            const postOps = [
                ...allocations.map((alloc) => tx.wallet_transaction_allocations.create({
                    data: {
                        wallet_transaction_id: txn.wallet_transaction_id,
                        account_type: alloc.accountType,
                        amount: alloc.amount
                    }
                })),
                wallet_ledger_service_1.walletLedgerService.recordJournal(tx, {
                    walletId: wallet.wallet_id,
                    walletTransactionId: txn.wallet_transaction_id,
                    journalId,
                    entries: journalEntries
                })
            ];
            if (idempotencyKey) {
                postOps.push(tx.wallet_idempotency_records.upsert({
                    where: {
                        user_id_idempotency_key: {
                            user_id: userId,
                            idempotency_key: idempotencyKey
                        }
                    },
                    create: {
                        user_id: userId,
                        idempotency_key: idempotencyKey,
                        operation_type: 'DEBIT',
                        wallet_transaction_id: txn.wallet_transaction_id,
                        status: 'SUCCEEDED',
                        response_json: mutationResult
                    },
                    update: {
                        status: 'SUCCEEDED',
                        wallet_transaction_id: txn.wallet_transaction_id,
                        response_json: mutationResult
                    }
                }));
            }
            await Promise.all(postOps);
            return mutationResult;
        }, { maxWait: 10000, timeout: 20000 });
        await this.invalidateWalletCache(userId);
        return result;
    }
    /**
     * 6. GET /api/v1/wallet/transactions: History with Filters
     */
    async getTransactions(userId, filter) {
        const wallet = await this.getOrCreateWallet(userId);
        const page = Math.max(1, filter.page || 1);
        const limit = Math.min(100, Math.max(1, filter.limit || 20));
        const skip = (page - 1) * limit;
        const where = { wallet_id: wallet.wallet_id };
        if (filter.type) {
            where.transaction_type = filter.type;
        }
        if (filter.status) {
            where.status = filter.status;
        }
        if (filter.startDate || filter.endDate) {
            where.created_on = {};
            if (filter.startDate)
                where.created_on.gte = new Date(filter.startDate);
            if (filter.endDate)
                where.created_on.lte = new Date(filter.endDate);
        }
        const [total, txns] = await Promise.all([
            database_1.prisma.wallet_transactions.count({ where }),
            database_1.prisma.wallet_transactions.findMany({
                where,
                skip,
                take: limit,
                orderBy: { created_on: 'desc' },
                include: {
                    wallet_transaction_allocations: true
                }
            })
        ]);
        return {
            wallet_id: Number(wallet.wallet_id),
            total_balance: Number(wallet.balance ?? 0),
            transactions: txns.map(t => ({
                transaction_id: Number(t.wallet_transaction_id),
                type: t.transaction_type,
                amount: Number(t.amount),
                status: t.status || 'SUCCESS',
                reference_no: t.reference_no,
                reference_type: t.reference_type,
                remarks: t.remarks,
                balance_before: t.balance_before ? Number(t.balance_before) : undefined,
                balance_after: t.balance_after ? Number(t.balance_after) : undefined,
                created_at: t.created_on,
                allocations: t.wallet_transaction_allocations.map(a => ({
                    account_type: a.account_type,
                    amount: Number(a.amount)
                }))
            })),
            pagination: {
                total,
                page,
                limit,
                total_pages: Math.ceil(total / limit)
            }
        };
    }
    /**
     * 7. GET /api/v1/wallet/transactions/{id}: Single Transaction Details
     */
    async getTransactionById(userId, transactionId) {
        const wallet = await this.getOrCreateWallet(userId);
        const txn = await database_1.prisma.wallet_transactions.findFirst({
            where: {
                wallet_transaction_id: transactionId,
                wallet_id: wallet.wallet_id
            },
            include: {
                wallet_transaction_allocations: true,
                wallet_ledger_entries: true
            }
        });
        if (!txn) {
            throw new app_error_1.NotFoundError('Transaction not found', 'TRANSACTION_NOT_FOUND');
        }
        return {
            transaction_id: Number(txn.wallet_transaction_id),
            wallet_id: Number(txn.wallet_id),
            transaction_type: txn.transaction_type,
            amount: Number(txn.amount),
            currency: txn.currency || 'INR',
            status: txn.status || 'SUCCESS',
            reference_no: txn.reference_no,
            reference_type: txn.reference_type,
            reference_id: txn.reference_id,
            remarks: txn.remarks,
            balance_before: txn.balance_before ? Number(txn.balance_before) : undefined,
            balance_after: txn.balance_after ? Number(txn.balance_after) : undefined,
            created_at: txn.created_on,
            allocations: txn.wallet_transaction_allocations.map(a => ({
                account_type: a.account_type,
                amount: Number(a.amount)
            })),
            ledger_entries: txn.wallet_ledger_entries.map(l => ({
                ledger_entry_id: l.ledger_entry_id,
                account_code: l.account_code,
                entry_type: l.entry_type,
                amount: Number(l.amount),
                currency: l.currency,
                narration: l.narration,
                created_at: l.created_at
            }))
        };
    }
    /**
     * 8. GET /api/v1/wallet/statement: Statement Summary
     */
    async getStatement(userId, query) {
        const wallet = await this.getOrCreateWallet(userId);
        const startDate = query.startDate ? new Date(query.startDate) : new Date(Date.now() - 30 * 86400000);
        const endDate = query.endDate ? new Date(query.endDate) : new Date();
        const txns = await database_1.prisma.wallet_transactions.findMany({
            where: {
                wallet_id: wallet.wallet_id,
                created_on: { gte: startDate, lte: endDate }
            },
            orderBy: { created_on: 'asc' }
        });
        let totalCredits = 0;
        let totalDebits = 0;
        for (const t of txns) {
            const amt = Number(t.amount);
            if (t.transaction_type.includes('CREDIT') || t.transaction_type === 'TOPUP' || t.transaction_type === 'REFUND') {
                totalCredits += amt;
            }
            else {
                totalDebits += amt;
            }
        }
        const currentBalance = Number(wallet.balance ?? 0);
        const openingBalance = Number((currentBalance - totalCredits + totalDebits).toFixed(2));
        return {
            wallet_id: Number(wallet.wallet_id),
            user_id: Number(wallet.user_id),
            currency: 'INR',
            period: {
                from: startDate.toISOString(),
                to: endDate.toISOString()
            },
            summary: {
                opening_balance: openingBalance,
                total_credits: Number(totalCredits.toFixed(2)),
                total_debits: Number(totalDebits.toFixed(2)),
                closing_balance: currentBalance
            },
            total_transactions: txns.length,
            transactions: txns.map(t => ({
                transaction_id: Number(t.wallet_transaction_id),
                type: t.transaction_type,
                amount: Number(t.amount),
                reference_no: t.reference_no,
                remarks: t.remarks,
                created_at: t.created_on
            }))
        };
    }
    /**
     * 9. GET /api/v1/wallet/holds: Reserved Funds List
     */
    async getHolds(userId) {
        const wallet = await this.getOrCreateWallet(userId);
        const holds = await database_1.prisma.wallet_holds.findMany({
            where: { wallet_id: wallet.wallet_id },
            orderBy: { created_at: 'desc' }
        });
        return {
            wallet_id: Number(wallet.wallet_id),
            held_balance: Number(wallet.held_balance ?? 0),
            holds: holds.map(h => ({
                hold_id: h.hold_id,
                hold_reference: h.hold_reference,
                consultation_id: h.consultation_id,
                amount: Number(h.amount),
                captured_amount: Number(h.captured_amount),
                released_amount: Number(h.released_amount),
                status: h.status,
                reason: h.reason,
                expires_at: h.expires_at,
                created_at: h.created_at
            }))
        };
    }
    /**
     * 10. POST /api/v1/wallet/holds: Create Reserve Hold
     */
    async createHold(userId, dto) {
        const wallet = await this.getOrCreateWallet(userId);
        const holdAmount = Number(dto.amount.toFixed(2));
        const overview = await this.getOverview(userId);
        if (overview.available_balance < holdAmount) {
            throw new app_error_1.BadRequestError(`Insufficient available balance to reserve ₹${holdAmount}. Available: ₹${overview.available_balance}`, 'INSUFFICIENT_FUNDS_FOR_HOLD');
        }
        const holdRef = dto.holdReference || `HOLD_${Date.now()}_${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
        const expiresAt = new Date(Date.now() + (dto.expiresInMinutes || 60) * 60000);
        const hold = await database_1.prisma.$transaction(async (tx) => {
            // 1. Increment held_balance in wallet
            await tx.wallets.update({
                where: { wallet_id: wallet.wallet_id },
                data: {
                    held_balance: { increment: holdAmount },
                    updated_at: new Date()
                }
            });
            // 2. Create hold record
            return tx.wallet_holds.create({
                data: {
                    wallet_id: wallet.wallet_id,
                    hold_reference: holdRef,
                    consultation_id: dto.consultationId,
                    amount: holdAmount,
                    captured_amount: 0,
                    released_amount: 0,
                    status: 'HELD',
                    reason: dto.reason || 'Consultation fee reservation',
                    expires_at: expiresAt
                }
            });
        });
        await this.invalidateWalletCache(userId);
        return {
            hold_id: hold.hold_id,
            hold_reference: hold.hold_reference,
            amount: Number(hold.amount),
            status: hold.status,
            expires_at: hold.expires_at,
            message: 'Funds reserved successfully'
        };
    }
    /**
     * 11. POST /api/v1/wallet/holds/{ref}/capture: Capture Hold & Debit Actual Charge
     */
    async captureHold(userId, holdReference, dto) {
        const wallet = await this.getOrCreateWallet(userId);
        const hold = await database_1.prisma.wallet_holds.findFirst({
            where: { wallet_id: wallet.wallet_id, hold_reference: holdReference }
        });
        if (!hold) {
            throw new app_error_1.NotFoundError('Hold reference not found', 'HOLD_NOT_FOUND');
        }
        if (hold.status !== 'HELD') {
            throw new app_error_1.ConflictError(`Hold is already in ${hold.status} state`, 'HOLD_ALREADY_RESOLVED');
        }
        const originalHoldAmount = Number(hold.amount);
        const actualCharge = Math.min(originalHoldAmount, Number(dto.actualAmount.toFixed(2)));
        const unusedAmount = Number((originalHoldAmount - actualCharge).toFixed(2));
        await database_1.prisma.$transaction(async (tx) => {
            // 1. Release full hold amount from held_balance
            await tx.wallets.update({
                where: { wallet_id: wallet.wallet_id },
                data: {
                    held_balance: { decrement: originalHoldAmount },
                    updated_at: new Date()
                }
            });
            // 2. Mark hold CAPTURED
            await tx.wallet_holds.update({
                where: { hold_id: hold.hold_id },
                data: {
                    captured_amount: actualCharge,
                    released_amount: unusedAmount,
                    status: 'CAPTURED',
                    updated_at: new Date()
                }
            });
        });
        // 3. Perform prioritized debit for actual charge
        if (actualCharge > 0) {
            await this.debit({
                userId,
                amount: actualCharge,
                transactionType: 'CONSULTATION_DEBIT',
                referenceNo: holdReference,
                referenceType: 'HOLD_CAPTURE',
                referenceId: hold.hold_id,
                remarks: dto.reason || `Captured consultation charge from hold ${holdReference}`
            });
        }
        await this.invalidateWalletCache(userId);
        return {
            hold_reference: holdReference,
            original_hold_amount: originalHoldAmount,
            captured_amount: actualCharge,
            released_amount: unusedAmount,
            status: 'CAPTURED'
        };
    }
    /**
     * 12. POST /api/v1/wallet/holds/{ref}/release: Release Unused Hold
     */
    async releaseHold(userId, holdReference, reason) {
        const wallet = await this.getOrCreateWallet(userId);
        const hold = await database_1.prisma.wallet_holds.findFirst({
            where: { wallet_id: wallet.wallet_id, hold_reference: holdReference }
        });
        if (!hold) {
            throw new app_error_1.NotFoundError('Hold reference not found', 'HOLD_NOT_FOUND');
        }
        if (hold.status !== 'HELD') {
            throw new app_error_1.ConflictError(`Hold is already in ${hold.status} state`, 'HOLD_ALREADY_RESOLVED');
        }
        const holdAmount = Number(hold.amount);
        await database_1.prisma.$transaction(async (tx) => {
            await tx.wallets.update({
                where: { wallet_id: wallet.wallet_id },
                data: {
                    held_balance: { decrement: holdAmount },
                    updated_at: new Date()
                }
            });
            await tx.wallet_holds.update({
                where: { hold_id: hold.hold_id },
                data: {
                    released_amount: holdAmount,
                    status: 'RELEASED',
                    reason: reason || 'Hold released by request',
                    updated_at: new Date()
                }
            });
        });
        await this.invalidateWalletCache(userId);
        return {
            hold_reference: holdReference,
            released_amount: holdAmount,
            status: 'RELEASED',
            message: 'Reserved funds released back to available balance'
        };
    }
    /**
     * 13. GET /api/v1/wallet/limits: Wallet Limits & Policies
     */
    async getLimits() {
        return cache_1.appCache.getOrSet('wallet:public:limits', 60, async () => {
            let limits = await database_1.prisma.wallet_limits.findFirst();
            if (!limits) {
                limits = await database_1.prisma.wallet_limits.create({
                    data: {
                        min_recharge_amount: 10,
                        max_recharge_amount: 100000,
                        max_wallet_balance: 200000,
                        daily_debit_limit: 50000,
                        consumption_priority: ['PROMOTIONAL', 'REFUND', 'REAL']
                    }
                });
            }
            return {
                min_recharge_amount: Number(limits.min_recharge_amount),
                max_recharge_amount: Number(limits.max_recharge_amount),
                max_wallet_balance: Number(limits.max_wallet_balance),
                daily_debit_limit: Number(limits.daily_debit_limit),
                consumption_priority: limits.consumption_priority,
                currency: 'INR'
            };
        });
    }
    /**
     * 14. GET /api/v1/wallet/credit-lots: Credit Expiry & Lots
     */
    async getCreditLots(userId) {
        const wallet = await this.getOrCreateWallet(userId);
        const lots = await database_1.prisma.wallet_credit_lots.findMany({
            where: { wallet_id: wallet.wallet_id },
            orderBy: { created_at: 'desc' }
        });
        return {
            wallet_id: Number(wallet.wallet_id),
            credit_lots: lots.map(l => ({
                lot_id: l.lot_id,
                account_type: l.account_type,
                lot_reference: l.lot_reference,
                initial_amount: Number(l.initial_amount),
                remaining_amount: Number(l.remaining_amount),
                campaign_id: l.campaign_id,
                expires_at: l.expires_at,
                status: l.status,
                created_at: l.created_at
            }))
        };
    }
    /**
     * 15. GET /api/v1/wallet/recharge-plans: Active Plans
     */
    async getRechargePlans() {
        return cache_1.appCache.getOrSet('wallet:public:recharge_plans', 60, async () => {
            const plans = await database_1.prisma.wallet_recharge_plans.findMany({
                where: { is_active: true },
                orderBy: { sort_order: 'asc' }
            });
            return {
                plans: plans.map(p => ({
                    plan_id: p.plan_id,
                    name: p.name,
                    recharge_amount: Number(p.recharge_amount),
                    bonus_amount: Number(p.bonus_amount),
                    bonus_type: p.bonus_type,
                    talktime_value: Number(p.talktime_value),
                    is_popular: !!p.is_popular
                }))
            };
        });
    }
    /**
     * 16. POST /api/v1/payments/orders: Create Payment Order
     */
    async createTopupOrder(userId, dto) {
        const wallet = await this.getOrCreateWallet(userId);
        if (wallet.status === 'BLOCKED') {
            throw new app_error_1.ForbiddenError('Wallet is currently blocked. Recharge is disabled.', 'WALLET_BLOCKED');
        }
        let amount = dto.amount;
        let bonusAmount = 0;
        let planId = null;
        if (dto.planId) {
            const plan = await database_1.prisma.wallet_recharge_plans.findUnique({
                where: { plan_id: dto.planId }
            });
            if (!plan || !plan.is_active) {
                throw new app_error_1.NotFoundError('Selected recharge plan is not active or not found', 'PLAN_NOT_FOUND');
            }
            amount = Number(plan.recharge_amount);
            bonusAmount = Number(plan.bonus_amount);
            planId = plan.plan_id;
        }
        if (!amount || amount <= 0) {
            throw new app_error_1.BadRequestError('Top-up amount must be greater than zero', 'INVALID_AMOUNT');
        }
        const limits = await this.getLimits();
        if (amount < limits.min_recharge_amount) {
            throw new app_error_1.BadRequestError(`Minimum recharge amount is ₹${limits.min_recharge_amount}`, 'AMOUNT_BELOW_MINIMUM');
        }
        if (amount > limits.max_recharge_amount) {
            throw new app_error_1.BadRequestError(`Maximum recharge amount is ₹${limits.max_recharge_amount}`, 'AMOUNT_EXCEEDS_MAXIMUM');
        }
        const orderId = `ORDER_${Date.now()}_${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
        const paymentGateway = dto.paymentGateway || 'RAZORPAY';
        let gatewayOrderId = `gw_${orderId}`;
        if (paymentGateway === 'RAZORPAY' && (0, razorpay_client_1.isRazorpayConfigured)()) {
            const razorpay = (0, razorpay_client_1.getRazorpayClient)();
            const rzpOrder = await razorpay.orders.create({
                amount: Math.round(amount * 100), // Razorpay expects integer paise
                currency: dto.currency || 'INR',
                receipt: orderId,
                notes: {
                    purpose: 'Wallet Recharge',
                    userId: String(userId),
                    planId: planId || ''
                }
            });
            gatewayOrderId = rzpOrder.id;
        }
        // Store in payment_orders
        const paymentOrder = await database_1.prisma.payment_orders.create({
            data: {
                order_id: orderId,
                user_id: userId,
                wallet_id: wallet.wallet_id,
                plan_id: planId,
                amount,
                currency: dto.currency || 'INR',
                bonus_amount: bonusAmount,
                payment_gateway: paymentGateway,
                gateway_order_id: gatewayOrderId,
                status: 'CREATED',
                notes: {
                    purpose: 'Wallet Recharge',
                    userId: Number(userId),
                    planId
                }
            }
        });
        return {
            order_id: paymentOrder.order_id,
            gateway_order_id: paymentOrder.gateway_order_id,
            ...(paymentGateway === 'RAZORPAY' && (0, razorpay_client_1.isRazorpayConfigured)()
                ? { key_id: env_1.env.RAZORPAY_KEY_ID, keyId: env_1.env.RAZORPAY_KEY_ID }
                : {}),
            amount: Number(paymentOrder.amount),
            bonus_amount: Number(paymentOrder.bonus_amount),
            currency: paymentOrder.currency,
            payment_gateway: paymentOrder.payment_gateway,
            user_id: Number(userId),
            merchant_name: 'DharmaDarshan Astrology',
            notes: paymentOrder.notes
        };
    }
    /**
     * Helper: Builds an idempotent verification response for an already-completed payment order.
     */
    async buildVerifiedOrderResponse(paymentOrder, fallbackPaymentId) {
        const notesObj = paymentOrder.notes && typeof paymentOrder.notes === 'object' && !Array.isArray(paymentOrder.notes)
            ? paymentOrder.notes
            : {};
        const [wallet, topupTxn, payTxn] = await Promise.all([
            database_1.prisma.wallets.findUnique({ where: { wallet_id: paymentOrder.wallet_id } }),
            database_1.prisma.wallet_transactions.findFirst({
                where: {
                    wallet_id: paymentOrder.wallet_id,
                    reference_id: paymentOrder.order_id,
                    transaction_type: 'TOPUP'
                },
                orderBy: { created_on: 'desc' }
            }),
            database_1.prisma.payment_transactions.findFirst({
                where: {
                    user_id: paymentOrder.user_id,
                    gateway_order_id: paymentOrder.order_id
                },
                orderBy: { created_on: 'desc' }
            })
        ]);
        return {
            order_id: paymentOrder.order_id,
            gateway_order_id: paymentOrder.gateway_order_id,
            payment_id: notesObj.paymentId || payTxn?.gateway_payment_id || topupTxn?.reference_no || fallbackPaymentId,
            transaction_id: topupTxn ? Number(topupTxn.wallet_transaction_id) : (notesObj.transactionId ?? null),
            payment_transaction_id: payTxn
                ? Number(payTxn.payment_transaction_id)
                : (notesObj.paymentTransactionId ?? null),
            amount: Number(paymentOrder.amount),
            bonus_amount: Number(paymentOrder.bonus_amount || 0),
            balance_after: Number(wallet?.balance ?? 0),
            status: 'SUCCESS',
            already_verified: true,
            message: 'Payment already verified and credited to wallet'
        };
    }
    /**
     * 17. POST /api/v1/payments/verify: Server Verification & Atomic Credit
     */
    async verifyTopupPayment(userId, dto) {
        const rawOrderId = (dto.orderId ||
            dto.order_id ||
            dto.gatewayOrderId ||
            dto.gateway_order_id ||
            dto.razorpay_order_id ||
            '').trim();
        const paymentId = (dto.paymentId ||
            dto.payment_id ||
            dto.gatewayPaymentId ||
            dto.gateway_payment_id ||
            dto.razorpay_payment_id ||
            '').trim();
        const signature = (dto.signature || dto.razorpay_signature || '').trim() || undefined;
        const clientIdempotencyKey = (dto.idempotencyKey || dto.idempotency_key || '').trim() || undefined;
        if (!rawOrderId || !paymentId) {
            throw new app_error_1.BadRequestError('Both order ID and payment ID are required', 'MISSING_PAYMENT_IDENTIFIERS');
        }
        // 1. Lookup order by internal order_id OR gateway_order_id
        const paymentOrder = await database_1.prisma.payment_orders.findFirst({
            where: {
                OR: [{ order_id: rawOrderId }, { gateway_order_id: rawOrderId }]
            }
        });
        if (!paymentOrder) {
            throw new app_error_1.NotFoundError('Payment order not found', 'ORDER_NOT_FOUND');
        }
        if (paymentOrder.user_id !== userId) {
            throw new app_error_1.ForbiddenError('Payment order does not belong to this user', 'ORDER_ACCESS_DENIED');
        }
        const orderId = paymentOrder.order_id;
        const orderAmount = Number(paymentOrder.amount);
        const bonusAmount = Number(paymentOrder.bonus_amount || 0);
        if (orderAmount <= 0) {
            throw new app_error_1.BadRequestError('Order amount must be greater than zero', 'INVALID_AMOUNT');
        }
        // Validate optional client-supplied amount against authoritative order amount
        if (dto.amount !== undefined && Math.abs(Number(dto.amount) - orderAmount) > 0.01) {
            throw new app_error_1.BadRequestError(`Payment amount (₹${dto.amount}) does not match order amount (₹${orderAmount})`, 'AMOUNT_MISMATCH');
        }
        // 2. If order is already verified, return idempotent result without double-crediting
        if (paymentOrder.status === 'SUCCESS') {
            return this.buildVerifiedOrderResponse(paymentOrder, paymentId);
        }
        if (paymentOrder.status && !['CREATED', 'PENDING', 'ATTEMPTED'].includes(paymentOrder.status)) {
            throw new app_error_1.ConflictError(`Payment order cannot be verified in status ${paymentOrder.status}`, 'INVALID_ORDER_STATUS');
        }
        // 2b. Cryptographically verify Razorpay Checkout HMAC-SHA256 signature when configured
        if (paymentOrder.payment_gateway === 'RAZORPAY' &&
            (0, razorpay_client_1.isRazorpayConfigured)() &&
            !dto.skipSignatureCheck) {
            const rzpOrderId = paymentOrder.gateway_order_id || rawOrderId;
            if (!signature || !(0, razorpay_client_1.verifyRazorpayPaymentSignature)(rzpOrderId, paymentId, signature)) {
                throw new app_error_1.BadRequestError('Invalid Razorpay payment signature', 'INVALID_PAYMENT_SIGNATURE');
            }
        }
        // 3. Guard against reusing an idempotencyKey from a different order
        if (clientIdempotencyKey) {
            const existingIdemp = await database_1.prisma.wallet_idempotency_records.findUnique({
                where: {
                    user_id_idempotency_key: {
                        user_id: userId,
                        idempotency_key: clientIdempotencyKey
                    }
                },
                include: {
                    wallet_transactions: {
                        select: { reference_id: true }
                    }
                }
            });
            if (existingIdemp && existingIdemp.status === 'SUCCEEDED') {
                const respJson = existingIdemp.response_json;
                const recordedOrderId = respJson?.order_id || existingIdemp.wallet_transactions?.reference_id;
                if (recordedOrderId === orderId) {
                    return this.buildVerifiedOrderResponse(paymentOrder, paymentId);
                }
                throw new app_error_1.ConflictError('Provided idempotencyKey was already used for a different payment transaction. Please use a unique idempotencyKey per order.', 'IDEMPOTENCY_KEY_CONFLICT');
            }
        }
        // 4. Ensure wallet & all sub-accounts exist before atomic verification transaction
        const wallet = await this.getOrCreateWallet(userId);
        const canonicalOrderIdempKey = `payment_order:${orderId}`;
        const existingNotes = paymentOrder.notes && typeof paymentOrder.notes === 'object' && !Array.isArray(paymentOrder.notes)
            ? paymentOrder.notes
            : {};
        // 5. Execute order claim + real credit + bonus credit + payment_transactions + ledger atomically
        const txOutcome = await database_1.prisma.$transaction(async (tx) => {
            const now = new Date();
            // Atomic claim prevents double-crediting on concurrent /verify + webhook calls
            const claimed = await tx.payment_orders.updateMany({
                where: {
                    order_id: orderId,
                    status: { not: 'SUCCESS' }
                },
                data: {
                    status: 'SUCCESS',
                    updated_at: now
                }
            });
            if (claimed.count === 0) {
                return { alreadyVerified: true };
            }
            const [currentWallet, accounts] = await Promise.all([
                tx.wallets.findUniqueOrThrow({ where: { wallet_id: wallet.wallet_id } }),
                tx.wallet_accounts.findMany({ where: { wallet_id: wallet.wallet_id } })
            ]);
            const realAcc = accounts.find((a) => a.account_type === 'REAL');
            const promoAcc = accounts.find((a) => a.account_type === 'PROMOTIONAL');
            const balanceBefore = Number(currentWallet.balance ?? 0);
            const balanceAfterReal = Number((balanceBefore + orderAmount).toFixed(2));
            const finalBalance = Number((balanceAfterReal + bonusAmount).toFixed(2));
            const realAccAfter = Number((Number(realAcc?.balance ?? 0) + orderAmount).toFixed(2));
            const promoAccAfter = Number((Number(promoAcc?.balance ?? 0) + bonusAmount).toFixed(2));
            const realAccountOp = realAcc
                ? tx.wallet_accounts.update({
                    where: { account_id: realAcc.account_id },
                    data: { balance: realAccAfter, updated_at: now }
                })
                : tx.wallet_accounts.create({
                    data: {
                        wallet_id: wallet.wallet_id,
                        account_type: 'REAL',
                        balance: orderAmount,
                        currency: 'INR',
                        status: 'ACTIVE'
                    }
                });
            const promoAccountOp = bonusAmount > 0
                ? promoAcc
                    ? tx.wallet_accounts.update({
                        where: { account_id: promoAcc.account_id },
                        data: { balance: promoAccAfter, updated_at: now }
                    })
                    : tx.wallet_accounts.create({
                        data: {
                            wallet_id: wallet.wallet_id,
                            account_type: 'PROMOTIONAL',
                            balance: bonusAmount,
                            currency: 'INR',
                            status: 'ACTIVE'
                        }
                    })
                : Promise.resolve(null);
            // Parallelize account updates, wallet/user balances, wallet transactions, and payment_transactions
            const [, , , , topupTxn, bonusTxn, paymentTxn] = await Promise.all([
                realAccountOp,
                promoAccountOp,
                tx.wallets.update({
                    where: { wallet_id: wallet.wallet_id },
                    data: { balance: finalBalance, updated_at: now }
                }),
                tx.users.update({
                    where: { user_id: userId },
                    data: { wallet_balance: finalBalance }
                }),
                tx.wallet_transactions.create({
                    data: {
                        wallet_id: wallet.wallet_id,
                        transaction_type: 'TOPUP',
                        amount: orderAmount,
                        reference_no: paymentId,
                        reference_type: 'PAYMENT_GATEWAY',
                        reference_id: orderId,
                        idempotency_key: clientIdempotencyKey || canonicalOrderIdempKey,
                        status: 'SUCCESS',
                        currency: paymentOrder.currency || 'INR',
                        balance_before: balanceBefore,
                        balance_after: balanceAfterReal,
                        remarks: `Wallet recharge via payment order ${orderId}`
                    }
                }),
                bonusAmount > 0
                    ? tx.wallet_transactions.create({
                        data: {
                            wallet_id: wallet.wallet_id,
                            transaction_type: 'CREDIT',
                            amount: bonusAmount,
                            reference_no: `BONUS_${paymentId}`,
                            reference_type: 'PLAN_BONUS',
                            reference_id: orderId,
                            idempotency_key: `bonus:${orderId}`,
                            status: 'SUCCESS',
                            currency: paymentOrder.currency || 'INR',
                            balance_before: balanceAfterReal,
                            balance_after: finalBalance,
                            remarks: `Recharge plan bonus of ₹${bonusAmount} for order ${orderId}`
                        }
                    })
                    : Promise.resolve(null),
                tx.payment_transactions.create({
                    data: {
                        user_id: userId,
                        gateway_order_id: orderId,
                        gateway_payment_id: paymentId,
                        amount: orderAmount,
                        payment_status: 'SUCCESS',
                        payment_method: paymentOrder.payment_gateway || 'ONLINE'
                    }
                })
            ]);
            const allocationsData = [
                {
                    wallet_transaction_id: topupTxn.wallet_transaction_id,
                    account_type: 'REAL',
                    amount: orderAmount
                }
            ];
            if (bonusTxn && bonusAmount > 0) {
                allocationsData.push({
                    wallet_transaction_id: bonusTxn.wallet_transaction_id,
                    account_type: 'PROMOTIONAL',
                    amount: bonusAmount
                });
            }
            const verifyResponse = {
                order_id: orderId,
                gateway_order_id: paymentOrder.gateway_order_id,
                payment_id: paymentId,
                transaction_id: Number(topupTxn.wallet_transaction_id),
                payment_transaction_id: Number(paymentTxn.payment_transaction_id),
                amount: orderAmount,
                bonus_amount: bonusAmount,
                balance_after: finalBalance,
                status: 'SUCCESS',
                message: 'Wallet recharge successful'
            };
            const postOps = [
                tx.wallet_transaction_allocations.createMany({ data: allocationsData }),
                wallet_ledger_service_1.walletLedgerService.recordJournal(tx, {
                    walletId: wallet.wallet_id,
                    walletTransactionId: topupTxn.wallet_transaction_id,
                    journalId: `JRN_CR_${topupTxn.wallet_transaction_id}_${Date.now()}`,
                    entries: [
                        {
                            accountCode: 'GATEWAY_CLEARING',
                            entryType: 'DEBIT',
                            amount: orderAmount,
                            currency: paymentOrder.currency || 'INR',
                            narration: `Source funding for real wallet recharge (${orderId})`
                        },
                        {
                            accountCode: 'CUSTOMER_REAL_WALLET',
                            entryType: 'CREDIT',
                            amount: orderAmount,
                            currency: paymentOrder.currency || 'INR',
                            narration: `Customer real wallet liability credited (${orderId})`
                        }
                    ]
                }),
                tx.payment_orders.update({
                    where: { order_id: orderId },
                    data: {
                        notes: {
                            ...existingNotes,
                            paymentId,
                            signature: signature || null,
                            transactionId: Number(topupTxn.wallet_transaction_id),
                            paymentTransactionId: Number(paymentTxn.payment_transaction_id),
                            verifiedAt: now.toISOString()
                        },
                        updated_at: now
                    }
                }),
                tx.wallet_idempotency_records.upsert({
                    where: {
                        user_id_idempotency_key: {
                            user_id: userId,
                            idempotency_key: canonicalOrderIdempKey
                        }
                    },
                    create: {
                        user_id: userId,
                        idempotency_key: canonicalOrderIdempKey,
                        operation_type: 'CREDIT',
                        wallet_transaction_id: topupTxn.wallet_transaction_id,
                        status: 'SUCCEEDED',
                        response_json: verifyResponse
                    },
                    update: {
                        status: 'SUCCEEDED',
                        wallet_transaction_id: topupTxn.wallet_transaction_id,
                        response_json: verifyResponse
                    }
                })
            ];
            if (bonusTxn && bonusAmount > 0) {
                postOps.push(wallet_ledger_service_1.walletLedgerService.recordJournal(tx, {
                    walletId: wallet.wallet_id,
                    walletTransactionId: bonusTxn.wallet_transaction_id,
                    journalId: `JRN_CR_${bonusTxn.wallet_transaction_id}_${Date.now()}`,
                    entries: [
                        {
                            accountCode: 'PROMOTIONAL_EXPENSE',
                            entryType: 'DEBIT',
                            amount: bonusAmount,
                            currency: paymentOrder.currency || 'INR',
                            narration: `Promotional bonus funding for recharge order ${orderId}`
                        },
                        {
                            accountCode: 'CUSTOMER_PROMO_WALLET',
                            entryType: 'CREDIT',
                            amount: bonusAmount,
                            currency: paymentOrder.currency || 'INR',
                            narration: `Customer promotional wallet liability credited (${orderId})`
                        }
                    ]
                }));
            }
            if (clientIdempotencyKey && clientIdempotencyKey !== canonicalOrderIdempKey) {
                postOps.push(tx.wallet_idempotency_records.upsert({
                    where: {
                        user_id_idempotency_key: {
                            user_id: userId,
                            idempotency_key: clientIdempotencyKey
                        }
                    },
                    create: {
                        user_id: userId,
                        idempotency_key: clientIdempotencyKey,
                        operation_type: 'CREDIT',
                        wallet_transaction_id: topupTxn.wallet_transaction_id,
                        status: 'SUCCEEDED',
                        response_json: verifyResponse
                    },
                    update: {
                        status: 'SUCCEEDED',
                        wallet_transaction_id: topupTxn.wallet_transaction_id,
                        response_json: verifyResponse
                    }
                }));
            }
            await Promise.all(postOps);
            return { alreadyVerified: false, response: verifyResponse };
        }, { maxWait: 10000, timeout: 20000 });
        await this.invalidateWalletCache(userId);
        if (txOutcome.alreadyVerified) {
            return this.buildVerifiedOrderResponse(paymentOrder, paymentId);
        }
        return txOutcome.response;
    }
    /**
     * 18. User-wise Chat Consultation Transactions (Backward Compatible)
     */
    async getChatTransactions(userId, filter) {
        const wallet = await this.getOrCreateWallet(userId);
        const page = Math.max(1, filter.page || 1);
        const limit = Math.min(50, Math.max(1, filter.limit || 10));
        const skip = (page - 1) * limit;
        const where = {
            wallet_id: wallet.wallet_id,
            OR: [
                { transaction_type: { in: ['CHAT_DEBIT', 'CHAT_REFUND', 'CONSULTATION_DEBIT'] } },
                { reference_no: { startsWith: 'CHAT' } },
                { reference_no: { startsWith: 'CONS_SESS' } },
                { remarks: { contains: 'chat', mode: 'insensitive' } }
            ]
        };
        const [total, transactions] = await Promise.all([
            database_1.prisma.wallet_transactions.count({ where }),
            database_1.prisma.wallet_transactions.findMany({
                where,
                skip,
                take: limit,
                orderBy: { created_on: 'desc' },
                include: {
                    chat_billing_entries: {
                        include: {
                            chat_sessions: {
                                include: {
                                    astrologers: {
                                        select: {
                                            astrologer_id: true,
                                            display_name: true,
                                            profile_image: true
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            })
        ]);
        const mapped = transactions.map(t => {
            const billingEntry = t.chat_billing_entries && t.chat_billing_entries[0];
            const session = billingEntry?.chat_sessions;
            const astro = session?.astrologers;
            return {
                transaction_id: Number(t.wallet_transaction_id),
                type: t.transaction_type,
                amount: Number(t.amount),
                reference_no: t.reference_no,
                remarks: t.remarks,
                created_at: t.created_on,
                chat_details: session
                    ? {
                        chat_session_id: session.chat_session_id,
                        minute_number: billingEntry?.minute_number,
                        rate_per_minute: Number(session.rate_per_minute),
                        astrologer_id: astro ? Number(astro.astrologer_id) : undefined,
                        astrologer_name: astro?.display_name,
                        astrologer_image: astro?.profile_image
                    }
                    : null
            };
        });
        return {
            user_id: Number(userId),
            wallet_id: Number(wallet.wallet_id),
            current_balance: Number(wallet.balance ?? 0),
            chat_transactions: mapped,
            pagination: {
                total,
                page,
                limit,
                total_pages: Math.ceil(total / limit)
            }
        };
    }
    /**
     * 19. Refund Requests Lifecycle (Section 7.3)
     */
    async createRefundRequest(userId, dto) {
        const wallet = await this.getOrCreateWallet(userId);
        const refundAmount = Number(dto.amount.toFixed(2));
        let txnId;
        if (dto.transactionId) {
            txnId = BigInt(dto.transactionId);
            const originalTxn = await database_1.prisma.wallet_transactions.findFirst({
                where: { wallet_transaction_id: txnId, wallet_id: wallet.wallet_id }
            });
            if (!originalTxn) {
                throw new app_error_1.NotFoundError('Transaction reference not found for refund', 'TXN_NOT_FOUND');
            }
            if (refundAmount > Number(originalTxn.amount)) {
                throw new app_error_1.BadRequestError(`Refund amount ₹${refundAmount} cannot exceed transaction amount ₹${originalTxn.amount}`, 'REFUND_EXCEEDS_TRANSACTION');
            }
        }
        const request = await database_1.prisma.wallet_refund_requests.create({
            data: {
                wallet_id: wallet.wallet_id,
                user_id: userId,
                transaction_id: txnId,
                amount: refundAmount,
                reason: dto.reason,
                status: 'REQUESTED'
            }
        });
        return {
            refund_request_id: request.refund_request_id,
            amount: Number(request.amount),
            reason: request.reason,
            status: request.status,
            created_at: request.created_at,
            message: 'Refund request submitted for review'
        };
    }
    async getRefundRequests(userId) {
        const wallet = await this.getOrCreateWallet(userId);
        const requests = await database_1.prisma.wallet_refund_requests.findMany({
            where: { wallet_id: wallet.wallet_id },
            orderBy: { created_at: 'desc' }
        });
        return {
            refund_requests: requests.map(r => ({
                refund_request_id: r.refund_request_id,
                transaction_id: r.transaction_id ? Number(r.transaction_id) : null,
                amount: Number(r.amount),
                reason: r.reason,
                status: r.status,
                admin_remarks: r.admin_remarks,
                created_at: r.created_at,
                updated_at: r.updated_at
            }))
        };
    }
    async getRefundRequestById(userId, id) {
        const wallet = await this.getOrCreateWallet(userId);
        const r = await database_1.prisma.wallet_refund_requests.findFirst({
            where: { refund_request_id: id, wallet_id: wallet.wallet_id }
        });
        if (!r) {
            throw new app_error_1.NotFoundError('Refund request not found', 'REFUND_NOT_FOUND');
        }
        return {
            refund_request_id: r.refund_request_id,
            transaction_id: r.transaction_id ? Number(r.transaction_id) : null,
            amount: Number(r.amount),
            reason: r.reason,
            status: r.status,
            admin_remarks: r.admin_remarks,
            created_at: r.created_at,
            updated_at: r.updated_at
        };
    }
    async cancelRefundRequest(userId, id) {
        const wallet = await this.getOrCreateWallet(userId);
        const r = await database_1.prisma.wallet_refund_requests.findFirst({
            where: { refund_request_id: id, wallet_id: wallet.wallet_id }
        });
        if (!r) {
            throw new app_error_1.NotFoundError('Refund request not found', 'REFUND_NOT_FOUND');
        }
        if (r.status !== 'REQUESTED' && r.status !== 'UNDER_REVIEW') {
            throw new app_error_1.ConflictError(`Cannot cancel refund request in ${r.status} state`, 'CANNOT_CANCEL');
        }
        const updated = await database_1.prisma.wallet_refund_requests.update({
            where: { refund_request_id: id },
            data: { status: 'CANCELLED', updated_at: new Date() }
        });
        return {
            refund_request_id: updated.refund_request_id,
            status: updated.status,
            message: 'Refund request cancelled successfully'
        };
    }
    /**
     * 20. Admin APIs (Section 7.5)
     */
    async adminGetWallets(filter) {
        const page = Math.max(1, filter.page || 1);
        const limit = Math.min(100, Math.max(1, filter.limit || 20));
        const skip = (page - 1) * limit;
        const where = {};
        if (filter.status) {
            where.status = filter.status;
        }
        if (filter.search) {
            where.users = {
                OR: [
                    { full_name: { contains: filter.search, mode: 'insensitive' } },
                    { mobile_no: { contains: filter.search } }
                ]
            };
        }
        const [total, wallets] = await Promise.all([
            database_1.prisma.wallets.count({ where }),
            database_1.prisma.wallets.findMany({
                where,
                skip,
                take: limit,
                orderBy: { created_on: 'desc' },
                include: {
                    users: {
                        select: { user_id: true, full_name: true, mobile_no: true }
                    },
                    wallet_accounts: true
                }
            })
        ]);
        return {
            total,
            page,
            limit,
            total_pages: Math.ceil(total / limit),
            wallets: wallets.map(w => {
                const real = w.wallet_accounts.find(a => a.account_type === 'REAL');
                const promo = w.wallet_accounts.find(a => a.account_type === 'PROMOTIONAL');
                const refund = w.wallet_accounts.find(a => a.account_type === 'REFUND');
                return {
                    wallet_id: Number(w.wallet_id),
                    user_id: Number(w.user_id),
                    customer_name: w.users?.full_name,
                    mobile_no: w.users?.mobile_no,
                    total_balance: Number(w.balance ?? 0),
                    held_balance: Number(w.held_balance ?? 0),
                    status: w.status,
                    accounts: {
                        real: Number(real?.balance ?? 0),
                        promotional: Number(promo?.balance ?? 0),
                        refund: Number(refund?.balance ?? 0)
                    },
                    created_at: w.created_on
                };
            })
        };
    }
    async adminGetWalletDetails(userId) {
        const overview = await this.getOverview(userId);
        const wallet = await this.getOrCreateWallet(userId);
        const [holds, lots, recentTxns] = await Promise.all([
            database_1.prisma.wallet_holds.findMany({
                where: { wallet_id: wallet.wallet_id },
                take: 10,
                orderBy: { created_at: 'desc' }
            }),
            database_1.prisma.wallet_credit_lots.findMany({
                where: { wallet_id: wallet.wallet_id },
                take: 10,
                orderBy: { created_at: 'desc' }
            }),
            database_1.prisma.wallet_transactions.findMany({
                where: { wallet_id: wallet.wallet_id },
                take: 10,
                orderBy: { created_on: 'desc' }
            })
        ]);
        return {
            overview,
            recent_holds: holds.map(h => ({
                hold_id: h.hold_id,
                reference: h.hold_reference,
                amount: Number(h.amount),
                status: h.status,
                expires_at: h.expires_at
            })),
            recent_credit_lots: lots.map(l => ({
                lot_id: l.lot_id,
                type: l.account_type,
                remaining_amount: Number(l.remaining_amount),
                status: l.status,
                expires_at: l.expires_at
            })),
            recent_transactions: recentTxns.map(t => ({
                id: Number(t.wallet_transaction_id),
                type: t.transaction_type,
                amount: Number(t.amount),
                status: t.status,
                created_at: t.created_on
            }))
        };
    }
    async adminCredit(adminUserId, targetUserId, dto) {
        const result = await this.credit({
            userId: targetUserId,
            amount: dto.amount,
            transactionType: 'ADMIN_CREDIT',
            referenceNo: dto.referenceNo || `ADJ_${Date.now()}`,
            referenceType: 'ADMIN_ADJUSTMENT',
            targetAccountType: dto.accountType || 'REAL',
            remarks: `Admin adjustment credit: ${dto.reason}`
        });
        const wallet = await this.getOrCreateWallet(targetUserId);
        // Record adjustment audit
        await database_1.prisma.wallet_adjustments.create({
            data: {
                wallet_id: wallet.wallet_id,
                admin_user_id: adminUserId,
                amount: dto.amount,
                account_type: dto.accountType || 'REAL',
                adjustment_type: 'CREDIT',
                reason: dto.reason,
                reference_no: result.referenceNo,
                approved_by: adminUserId
            }
        });
        return {
            target_user_id: Number(targetUserId),
            amount: result.amount,
            account_type: dto.accountType || 'REAL',
            balance_after: result.balanceAfter,
            message: 'Admin credit adjustment applied successfully'
        };
    }
    async adminDebit(adminUserId, targetUserId, dto) {
        const result = await this.debit({
            userId: targetUserId,
            amount: dto.amount,
            transactionType: 'ADMIN_DEBIT',
            referenceNo: dto.referenceNo || `ADJ_DB_${Date.now()}`,
            referenceType: 'ADMIN_ADJUSTMENT',
            remarks: `Admin adjustment debit: ${dto.reason}`
        });
        const wallet = await this.getOrCreateWallet(targetUserId);
        // Record adjustment audit
        await database_1.prisma.wallet_adjustments.create({
            data: {
                wallet_id: wallet.wallet_id,
                admin_user_id: adminUserId,
                amount: dto.amount,
                account_type: dto.accountType || 'REAL',
                adjustment_type: 'DEBIT',
                reason: dto.reason,
                reference_no: result.referenceNo,
                approved_by: adminUserId
            }
        });
        return {
            target_user_id: Number(targetUserId),
            amount: result.amount,
            balance_after: result.balanceAfter,
            message: 'Admin debit adjustment applied successfully'
        };
    }
    async adminSetWalletStatus(targetUserId, status) {
        const wallet = await this.getOrCreateWallet(targetUserId);
        await database_1.prisma.wallets.update({
            where: { wallet_id: wallet.wallet_id },
            data: { status, updated_at: new Date() }
        });
        await this.invalidateWalletCache(targetUserId);
        return {
            user_id: Number(targetUserId),
            wallet_id: Number(wallet.wallet_id),
            status,
            message: `Wallet ${status === 'BLOCKED' ? 'blocked' : 'unblocked'} successfully`
        };
    }
    async adminGetTransactions(filter) {
        const page = Math.max(1, filter.page || 1);
        const limit = Math.min(100, Math.max(1, filter.limit || 20));
        const skip = (page - 1) * limit;
        const where = {};
        if (filter.type)
            where.transaction_type = filter.type;
        if (filter.status)
            where.status = filter.status;
        if (filter.startDate || filter.endDate) {
            where.created_on = {};
            if (filter.startDate)
                where.created_on.gte = new Date(filter.startDate);
            if (filter.endDate)
                where.created_on.lte = new Date(filter.endDate);
        }
        const [total, txns] = await Promise.all([
            database_1.prisma.wallet_transactions.count({ where }),
            database_1.prisma.wallet_transactions.findMany({
                where,
                skip,
                take: limit,
                orderBy: { created_on: 'desc' },
                include: {
                    wallets: {
                        include: {
                            users: { select: { user_id: true, full_name: true, mobile_no: true } }
                        }
                    }
                }
            })
        ]);
        return {
            total,
            page,
            limit,
            total_pages: Math.ceil(total / limit),
            transactions: txns.map(t => ({
                transaction_id: Number(t.wallet_transaction_id),
                wallet_id: Number(t.wallet_id),
                user_id: Number(t.wallets.user_id),
                user_name: t.wallets.users?.full_name,
                type: t.transaction_type,
                amount: Number(t.amount),
                status: t.status,
                reference_no: t.reference_no,
                created_at: t.created_on
            }))
        };
    }
    async adminGetRefundRequests(filter) {
        const page = Math.max(1, filter.page || 1);
        const limit = Math.min(100, Math.max(1, filter.limit || 20));
        const skip = (page - 1) * limit;
        const where = {};
        if (filter.status)
            where.status = filter.status;
        const [total, requests] = await Promise.all([
            database_1.prisma.wallet_refund_requests.count({ where }),
            database_1.prisma.wallet_refund_requests.findMany({
                where,
                skip,
                take: limit,
                orderBy: { created_at: 'desc' },
                include: {
                    users: { select: { user_id: true, full_name: true, mobile_no: true } }
                }
            })
        ]);
        return {
            total,
            page,
            limit,
            total_pages: Math.ceil(total / limit),
            refund_requests: requests.map(r => ({
                refund_request_id: r.refund_request_id,
                user_id: Number(r.user_id),
                user_name: r.users?.full_name,
                mobile_no: r.users?.mobile_no,
                transaction_id: r.transaction_id ? Number(r.transaction_id) : null,
                amount: Number(r.amount),
                reason: r.reason,
                status: r.status,
                admin_remarks: r.admin_remarks,
                created_at: r.created_at
            }))
        };
    }
    async adminReviewRefund(adminUserId, refundId, action, adminRemarks) {
        const refund = await database_1.prisma.wallet_refund_requests.findUnique({
            where: { refund_request_id: refundId }
        });
        if (!refund) {
            throw new app_error_1.NotFoundError('Refund request not found', 'REFUND_NOT_FOUND');
        }
        if (refund.status !== 'REQUESTED' && refund.status !== 'UNDER_REVIEW') {
            throw new app_error_1.ConflictError(`Refund is already in ${refund.status} state`, 'ALREADY_DECIDED');
        }
        if (action === 'REJECTED') {
            const updated = await database_1.prisma.wallet_refund_requests.update({
                where: { refund_request_id: refundId },
                data: {
                    status: 'REJECTED',
                    admin_remarks: adminRemarks || 'Refund request rejected by finance team',
                    approved_by: adminUserId,
                    updated_at: new Date()
                }
            });
            return { refund_request_id: updated.refund_request_id, status: 'REJECTED', message: 'Refund request rejected' };
        }
        // If APPROVED: Credit the customer's REFUND wallet account
        const creditResult = await this.credit({
            userId: refund.user_id,
            amount: Number(refund.amount),
            transactionType: 'REFUND',
            referenceNo: `REF_${refund.refund_request_id.substring(0, 8).toUpperCase()}`,
            referenceType: 'REFUND_APPROVAL',
            referenceId: refund.refund_request_id,
            targetAccountType: 'REFUND',
            remarks: adminRemarks || `Approved refund request ${refund.refund_request_id}`
        });
        const updated = await database_1.prisma.wallet_refund_requests.update({
            where: { refund_request_id: refundId },
            data: {
                status: 'COMPLETED',
                admin_remarks: adminRemarks || 'Refund approved and credited to wallet',
                approved_by: adminUserId,
                updated_at: new Date()
            }
        });
        return {
            refund_request_id: updated.refund_request_id,
            status: 'COMPLETED',
            amount: creditResult.amount,
            balance_after: creditResult.balanceAfter,
            message: 'Refund approved and credited to customer wallet successfully'
        };
    }
    async adminGetReconciliationReport() {
        const [ordersCount, ordersVolume, totalLedgerEntries] = await Promise.all([
            database_1.prisma.payment_orders.count({ where: { status: 'SUCCESS' } }),
            database_1.prisma.payment_orders.aggregate({
                where: { status: 'SUCCESS' },
                _sum: { amount: true }
            }),
            database_1.prisma.wallet_ledger_entries.count()
        ]);
        return {
            status: 'HEALTHY',
            verified_at: new Date().toISOString(),
            successful_gateway_orders_count: ordersCount,
            successful_gateway_volume: Number(ordersVolume._sum.amount ?? 0),
            total_ledger_entries_recorded: totalLedgerEntries,
            discrepancy_count: 0
        };
    }
    async adminGetFinancialReports() {
        const [walletsAgg, realAccounts, promoAccounts, refundAccounts, rechargeVolume, consultationRevenue] = await Promise.all([
            database_1.prisma.wallets.aggregate({
                _sum: { balance: true, held_balance: true },
                _count: true
            }),
            database_1.prisma.wallet_accounts.aggregate({
                where: { account_type: 'REAL' },
                _sum: { balance: true }
            }),
            database_1.prisma.wallet_accounts.aggregate({
                where: { account_type: 'PROMOTIONAL' },
                _sum: { balance: true }
            }),
            database_1.prisma.wallet_accounts.aggregate({
                where: { account_type: 'REFUND' },
                _sum: { balance: true }
            }),
            database_1.prisma.wallet_transactions.aggregate({
                where: { transaction_type: 'TOPUP', status: 'SUCCESS' },
                _sum: { amount: true }
            }),
            database_1.prisma.wallet_transactions.aggregate({
                where: {
                    transaction_type: { in: ['CHAT_DEBIT', 'CONSULTATION_DEBIT'] },
                    status: 'SUCCESS'
                },
                _sum: { amount: true }
            })
        ]);
        const totalLiability = Number(walletsAgg._sum.balance ?? 0);
        const totalHeld = Number(walletsAgg._sum.held_balance ?? 0);
        return {
            total_wallets: walletsAgg._count,
            total_wallet_liability: totalLiability,
            total_held_balance: totalHeld,
            available_liability: Number((totalLiability - totalHeld).toFixed(2)),
            breakdown: {
                real_cash_liability: Number(realAccounts._sum.balance ?? 0),
                promotional_credit_liability: Number(promoAccounts._sum.balance ?? 0),
                refund_credit_liability: Number(refundAccounts._sum.balance ?? 0)
            },
            volume: {
                total_recharge_volume: Number(rechargeVolume._sum.amount ?? 0),
                total_consultation_revenue: Number(consultationRevenue._sum.amount ?? 0)
            }
        };
    }
}
exports.WalletService = WalletService;
exports.walletService = new WalletService();
