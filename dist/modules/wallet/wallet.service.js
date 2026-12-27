"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.walletService = exports.WalletService = void 0;
const client_1 = require("@prisma/client");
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
     * Acquires a PostgreSQL row-level exclusive lock (SELECT ... FOR UPDATE) on the primary wallets row
     * inside an interactive Prisma transaction, serializing concurrent credits/debits/holds on the same wallet.
     */
    async lockWalletRow(tx, walletId) {
        if (typeof tx.$queryRaw === 'function') {
            const rows = await tx.$queryRaw `SELECT wallet_id, balance, held_balance, status FROM wallets WHERE wallet_id = ${walletId} FOR UPDATE`;
            if (!rows || rows.length === 0) {
                throw new app_error_1.NotFoundError('Wallet not found', 'WALLET_NOT_FOUND');
            }
            return rows[0];
        }
        return tx.wallets.findUniqueOrThrow({ where: { wallet_id: walletId } });
    }
    /**
     * Executes an atomic double-entry wallet credit within an already-open Prisma transaction,
     * locking the wallets row with SELECT ... FOR UPDATE.
     */
    async creditInTx(tx, walletId, input) {
        const { userId, amount, transactionType, referenceNo, referenceType = 'PAYMENT', referenceId, idempotencyKey, remarks, targetAccountType = 'REAL' } = input;
        if (amount <= 0) {
            throw new app_error_1.BadRequestError('Credit amount must be greater than zero', 'INVALID_AMOUNT');
        }
        if (idempotencyKey) {
            const existingRecord = await tx.wallet_idempotency_records.findUnique({
                where: {
                    user_id_idempotency_key: {
                        user_id: userId,
                        idempotency_key: idempotencyKey
                    }
                }
            });
            if (existingRecord && existingRecord.status === 'SUCCEEDED' && existingRecord.response_json) {
                return {
                    ...existingRecord.response_json,
                    duplicate: true
                };
            }
        }
        const currentWallet = await this.lockWalletRow(tx, walletId);
        const currentAccount = await tx.wallet_accounts.findUnique({
            where: {
                wallet_id_account_type: {
                    wallet_id: walletId,
                    account_type: targetAccountType
                }
            }
        });
        const amountDec = new client_1.Prisma.Decimal(amount).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        const balanceBeforeDec = new client_1.Prisma.Decimal(currentWallet.balance ?? 0).toDecimalPlaces(2);
        const balanceAfterDec = balanceBeforeDec.add(amountDec).toDecimalPlaces(2);
        const accBalanceBeforeDec = new client_1.Prisma.Decimal(currentAccount?.balance ?? 0).toDecimalPlaces(2);
        const accBalanceAfterDec = accBalanceBeforeDec.add(amountDec).toDecimalPlaces(2);
        const balanceBefore = balanceBeforeDec.toNumber();
        const balanceAfter = balanceAfterDec.toNumber();
        const normalizedAmount = amountDec.toNumber();
        const now = new Date();
        const accountOp = currentAccount
            ? tx.wallet_accounts.update({
                where: { account_id: currentAccount.account_id },
                data: { balance: accBalanceAfterDec, updated_at: now }
            })
            : tx.wallet_accounts.create({
                data: {
                    wallet_id: walletId,
                    account_type: targetAccountType,
                    balance: amountDec,
                    currency: 'INR',
                    status: 'ACTIVE'
                }
            });
        const [, , , txn] = await Promise.all([
            accountOp,
            tx.wallets.update({
                where: { wallet_id: walletId },
                data: { balance: balanceAfterDec, updated_at: now }
            }),
            tx.users.update({
                where: { user_id: userId },
                data: { wallet_balance: balanceAfterDec }
            }),
            tx.wallet_transactions.create({
                data: {
                    wallet_id: walletId,
                    transaction_type: transactionType,
                    amount: amountDec,
                    reference_no: referenceNo,
                    reference_type: referenceType,
                    reference_id: referenceId,
                    idempotency_key: idempotencyKey,
                    status: 'SUCCESS',
                    currency: 'INR',
                    balance_before: balanceBeforeDec,
                    balance_after: balanceAfterDec,
                    remarks: remarks || `Wallet credit of ₹${normalizedAmount}`
                }
            })
        ]);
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
            walletId: Number(walletId),
            transactionId: Number(txn.wallet_transaction_id),
            balanceBefore,
            balanceAfter,
            amount: normalizedAmount,
            transactionType,
            referenceNo: referenceNo || `TXN_${txn.wallet_transaction_id}`,
            duplicate: false,
            allocations: [{ accountType: targetAccountType, amount: normalizedAmount }]
        };
        const postOps = [
            tx.wallet_transaction_allocations.create({
                data: {
                    wallet_transaction_id: txn.wallet_transaction_id,
                    account_type: targetAccountType,
                    amount: amountDec
                }
            }),
            wallet_ledger_service_1.walletLedgerService.recordJournal(tx, {
                walletId,
                walletTransactionId: txn.wallet_transaction_id,
                journalId,
                entries: [
                    {
                        accountCode: debitAccountCode,
                        entryType: 'DEBIT',
                        amount: normalizedAmount,
                        currency: 'INR',
                        narration: `Source funding for ${targetAccountType.toLowerCase()} wallet credit`
                    },
                    {
                        accountCode: creditAccountCode,
                        entryType: 'CREDIT',
                        amount: normalizedAmount,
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
    }
    /**
     * 4. Atomic Credit with Double-Entry Accounting
     */
    async credit(input) {
        if (input.amount <= 0) {
            throw new app_error_1.BadRequestError('Credit amount must be greater than zero', 'INVALID_AMOUNT');
        }
        if (input.idempotencyKey) {
            const existingRecord = await database_1.prisma.wallet_idempotency_records.findUnique({
                where: {
                    user_id_idempotency_key: {
                        user_id: input.userId,
                        idempotency_key: input.idempotencyKey
                    }
                }
            });
            if (existingRecord && existingRecord.status === 'SUCCEEDED' && existingRecord.response_json) {
                return existingRecord.response_json;
            }
        }
        const wallet = await this.getOrCreateWallet(input.userId);
        const result = await database_1.prisma.$transaction(async (tx) => this.creditInTx(tx, wallet.wallet_id, input), { maxWait: 10000, timeout: 20000 });
        await this.invalidateWalletCache(input.userId);
        return result;
    }
    /**
     * Executes an atomic double-entry wallet debit within an already-open Prisma transaction:
     * - Acquires row-level lock (SELECT ... FOR UPDATE) on wallets
     * - Rejects debits when wallet.status !== 'ACTIVE' (WALLET_BLOCKED)
     * - Supports explicit targetAccountType (e.g., adminDebit targeting REAL/PROMOTIONAL/REFUND)
     *   or default priority consumption (PROMOTIONAL -> REFUND -> REAL).
     */
    async debitInTx(tx, walletId, input) {
        const { userId, amount, transactionType, referenceNo, referenceType = 'CONSULTATION', referenceId, idempotencyKey, remarks, targetAccountType } = input;
        if (amount <= 0) {
            throw new app_error_1.BadRequestError('Debit amount must be greater than zero', 'INVALID_AMOUNT');
        }
        if (idempotencyKey) {
            const existingRecord = await tx.wallet_idempotency_records.findUnique({
                where: {
                    user_id_idempotency_key: {
                        user_id: userId,
                        idempotency_key: idempotencyKey
                    }
                }
            });
            if (existingRecord && existingRecord.status === 'SUCCEEDED' && existingRecord.response_json) {
                return {
                    ...existingRecord.response_json,
                    duplicate: true
                };
            }
        }
        const currentWallet = await this.lockWalletRow(tx, walletId);
        if ((currentWallet.status || 'ACTIVE') !== 'ACTIVE') {
            throw new app_error_1.ForbiddenError('Wallet is currently blocked. Debits and holds are disabled.', 'WALLET_BLOCKED');
        }
        const accounts = await tx.wallet_accounts.findMany({
            where: { wallet_id: walletId }
        });
        const promoAcc = accounts.find((a) => a.account_type === 'PROMOTIONAL');
        const refundAcc = accounts.find((a) => a.account_type === 'REFUND');
        const realAcc = accounts.find((a) => a.account_type === 'REAL');
        const amountDec = new client_1.Prisma.Decimal(amount).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        const promoBalDec = new client_1.Prisma.Decimal(promoAcc?.balance ?? 0).toDecimalPlaces(2);
        const refundBalDec = new client_1.Prisma.Decimal(refundAcc?.balance ?? 0).toDecimalPlaces(2);
        const realBalDec = new client_1.Prisma.Decimal(realAcc?.balance ?? 0).toDecimalPlaces(2);
        const totalBalDec = promoBalDec.add(refundBalDec).add(realBalDec).toDecimalPlaces(2);
        const heldBalDec = new client_1.Prisma.Decimal(currentWallet.held_balance ?? 0).toDecimalPlaces(2);
        const rawAvailableDec = totalBalDec.sub(heldBalDec);
        const availableBalDec = rawAvailableDec.gt(0) ? rawAvailableDec : new client_1.Prisma.Decimal(0);
        if (availableBalDec.lt(amountDec)) {
            throw new app_error_1.BadRequestError(`Insufficient wallet balance. Available: ₹${availableBalDec.toFixed(2)}, Required: ₹${amountDec.toFixed(2)}`, 'INSUFFICIENT_BALANCE');
        }
        const allocations = [];
        if (targetAccountType) {
            const targetAcc = accounts.find((a) => a.account_type === targetAccountType);
            const targetBalDec = new client_1.Prisma.Decimal(targetAcc?.balance ?? 0).toDecimalPlaces(2);
            if (!targetAcc || targetBalDec.lt(amountDec)) {
                throw new app_error_1.BadRequestError(`Insufficient ${targetAccountType} wallet sub-account balance. Available: ₹${targetBalDec.toFixed(2)}, Required: ₹${amountDec.toFixed(2)}`, 'INSUFFICIENT_SUBACCOUNT_BALANCE');
            }
            allocations.push({
                accountType: targetAccountType,
                amount: amountDec,
                accountId: targetAcc.account_id
            });
        }
        else {
            // Prioritized Consumption: PROMOTIONAL -> REFUND -> REAL
            let remainingDec = amountDec;
            if (promoBalDec.gt(0) && remainingDec.gt(0)) {
                const deductPromo = client_1.Prisma.Decimal.min(promoBalDec, remainingDec).toDecimalPlaces(2);
                allocations.push({ accountType: 'PROMOTIONAL', amount: deductPromo, accountId: promoAcc?.account_id });
                remainingDec = remainingDec.sub(deductPromo).toDecimalPlaces(2);
            }
            if (refundBalDec.gt(0) && remainingDec.gt(0)) {
                const deductRefund = client_1.Prisma.Decimal.min(refundBalDec, remainingDec).toDecimalPlaces(2);
                allocations.push({ accountType: 'REFUND', amount: deductRefund, accountId: refundAcc?.account_id });
                remainingDec = remainingDec.sub(deductRefund).toDecimalPlaces(2);
            }
            if (remainingDec.gt(0)) {
                if (!realAcc || realBalDec.lt(remainingDec)) {
                    throw new app_error_1.BadRequestError(`Insufficient REAL wallet sub-account balance. Available: ₹${realBalDec.toFixed(2)}, Required: ₹${remainingDec.toFixed(2)}`, 'INSUFFICIENT_BALANCE');
                }
                allocations.push({ accountType: 'REAL', amount: remainingDec, accountId: realAcc.account_id });
                remainingDec = new client_1.Prisma.Decimal(0);
            }
        }
        const now = new Date();
        for (const alloc of allocations) {
            if (alloc.accountId) {
                await tx.wallet_accounts.update({
                    where: { account_id: alloc.accountId },
                    data: {
                        balance: { decrement: alloc.amount },
                        updated_at: now
                    }
                });
            }
        }
        const balanceBeforeDec = new client_1.Prisma.Decimal(currentWallet.balance ?? 0).toDecimalPlaces(2);
        const balanceAfterDec = balanceBeforeDec.sub(amountDec).toDecimalPlaces(2);
        const balanceBefore = balanceBeforeDec.toNumber();
        const balanceAfter = balanceAfterDec.toNumber();
        const normalizedAmount = amountDec.toNumber();
        await tx.wallets.update({
            where: { wallet_id: walletId },
            data: { balance: balanceAfterDec, updated_at: now }
        });
        await tx.users.update({
            where: { user_id: userId },
            data: { wallet_balance: balanceAfterDec }
        });
        const txn = await tx.wallet_transactions.create({
            data: {
                wallet_id: walletId,
                transaction_type: transactionType,
                amount: amountDec,
                reference_no: referenceNo,
                reference_type: referenceType,
                reference_id: referenceId,
                idempotency_key: idempotencyKey,
                status: 'SUCCESS',
                currency: 'INR',
                balance_before: balanceBeforeDec,
                balance_after: balanceAfterDec,
                remarks: remarks || `Wallet debit of ₹${normalizedAmount}`
            }
        });
        for (const alloc of allocations) {
            await tx.wallet_transaction_allocations.create({
                data: {
                    wallet_transaction_id: txn.wallet_transaction_id,
                    account_type: alloc.accountType,
                    amount: alloc.amount
                }
            });
        }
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
                amount: alloc.amount.toNumber(),
                currency: 'INR',
                narration: `Customer ${alloc.accountType.toLowerCase()} wallet debited (${transactionType})`
            });
        }
        journalEntries.push({
            accountCode: 'ASTROLOGER_PAYABLE',
            entryType: 'CREDIT',
            amount: normalizedAmount,
            currency: 'INR',
            narration: `Payable allocated for service transaction ${referenceNo || txn.wallet_transaction_id}`
        });
        await wallet_ledger_service_1.walletLedgerService.recordJournal(tx, {
            walletId,
            walletTransactionId: txn.wallet_transaction_id,
            journalId,
            entries: journalEntries
        });
        const mutationResult = {
            walletId: Number(walletId),
            transactionId: Number(txn.wallet_transaction_id),
            balanceBefore,
            balanceAfter,
            amount: normalizedAmount,
            transactionType,
            referenceNo: referenceNo || `TXN_${txn.wallet_transaction_id}`,
            duplicate: false,
            allocations: allocations.map((a) => ({ accountType: a.accountType, amount: a.amount.toNumber() }))
        };
        if (idempotencyKey) {
            await tx.wallet_idempotency_records.upsert({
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
            });
        }
        return mutationResult;
    }
    /**
     * 5. Atomic Debit with Configurable Prioritized Consumption
     * Default Priority: Promotional -> Refund -> Real
     */
    async debit(input) {
        if (input.amount <= 0) {
            throw new app_error_1.BadRequestError('Debit amount must be greater than zero', 'INVALID_AMOUNT');
        }
        if (input.idempotencyKey) {
            const existingRecord = await database_1.prisma.wallet_idempotency_records.findUnique({
                where: {
                    user_id_idempotency_key: {
                        user_id: input.userId,
                        idempotency_key: input.idempotencyKey
                    }
                }
            });
            if (existingRecord && existingRecord.status === 'SUCCEEDED' && existingRecord.response_json) {
                return existingRecord.response_json;
            }
        }
        const wallet = await this.getOrCreateWallet(input.userId);
        const result = await database_1.prisma.$transaction(async (tx) => this.debitInTx(tx, wallet.wallet_id, input), { maxWait: 10000, timeout: 20000 });
        await this.invalidateWalletCache(input.userId);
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
     * 10. POST /api/v1/wallet/holds: Create Reserve Hold (Row-locked & active-wallet enforced)
     */
    async createHold(userId, dto) {
        if (dto.amount <= 0) {
            throw new app_error_1.BadRequestError('Hold amount must be greater than zero', 'INVALID_AMOUNT');
        }
        const wallet = await this.getOrCreateWallet(userId);
        const holdAmountDec = new client_1.Prisma.Decimal(dto.amount).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        const holdAmount = holdAmountDec.toNumber();
        const holdRef = dto.holdReference || `HOLD_${Date.now()}_${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
        const expiresAt = new Date(Date.now() + (dto.expiresInMinutes || 60) * 60000);
        const hold = await database_1.prisma.$transaction(async (tx) => {
            const lockedWallet = await this.lockWalletRow(tx, wallet.wallet_id);
            if ((lockedWallet.status || 'ACTIVE') !== 'ACTIVE') {
                throw new app_error_1.ForbiddenError('Wallet is currently blocked. Debits and holds are disabled.', 'WALLET_BLOCKED');
            }
            const accounts = await tx.wallet_accounts.findMany({
                where: { wallet_id: wallet.wallet_id }
            });
            const totalSubBalDec = accounts.reduce((acc, item) => acc.add(new client_1.Prisma.Decimal(item.balance ?? 0)), new client_1.Prisma.Decimal(0));
            const heldBalDec = new client_1.Prisma.Decimal(lockedWallet.held_balance ?? 0);
            const availableDec = totalSubBalDec.sub(heldBalDec);
            if (availableDec.lt(holdAmountDec)) {
                throw new app_error_1.BadRequestError(`Insufficient available balance to reserve ₹${holdAmount}. Available: ₹${client_1.Prisma.Decimal.max(0, availableDec).toFixed(2)}`, 'INSUFFICIENT_FUNDS_FOR_HOLD');
            }
            await tx.wallets.update({
                where: { wallet_id: wallet.wallet_id },
                data: {
                    held_balance: { increment: holdAmountDec },
                    updated_at: new Date()
                }
            });
            return tx.wallet_holds.create({
                data: {
                    wallet_id: wallet.wallet_id,
                    hold_reference: holdRef,
                    consultation_id: dto.consultationId,
                    amount: holdAmountDec,
                    captured_amount: 0,
                    released_amount: 0,
                    status: 'HELD',
                    reason: dto.reason || 'Consultation fee reservation',
                    expires_at: expiresAt
                }
            });
        }, { maxWait: 10000, timeout: 20000 });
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
     * 11. POST /api/v1/wallet/holds/{ref}/capture: Atomic Capture Hold & Debit Actual Charge
     * Executes hold release + full actualAmount debit in ONE row-locked transaction without truncating at initial 5-min hold.
     */
    async captureHold(userId, holdReference, dto) {
        if (dto.actualAmount < 0) {
            throw new app_error_1.BadRequestError('Capture amount cannot be negative', 'INVALID_AMOUNT');
        }
        const wallet = await this.getOrCreateWallet(userId);
        const requestedChargeDec = new client_1.Prisma.Decimal(dto.actualAmount).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        const requestedCharge = requestedChargeDec.toNumber();
        const outcome = await database_1.prisma.$transaction(async (tx) => {
            const lockedWallet = await this.lockWalletRow(tx, wallet.wallet_id);
            if ((lockedWallet.status || 'ACTIVE') !== 'ACTIVE') {
                throw new app_error_1.ForbiddenError('Wallet is currently blocked. Debits and holds are disabled.', 'WALLET_BLOCKED');
            }
            let hold = null;
            if (typeof tx.$queryRaw === 'function') {
                const holdRows = await tx.$queryRaw `SELECT hold_id, amount, status FROM wallet_holds WHERE wallet_id = ${wallet.wallet_id} AND hold_reference = ${holdReference} FOR UPDATE`;
                hold = holdRows[0] ?? null;
            }
            else {
                hold = await tx.wallet_holds.findFirst({
                    where: { wallet_id: wallet.wallet_id, hold_reference: holdReference }
                });
            }
            if (!hold) {
                throw new app_error_1.NotFoundError('Hold reference not found', 'HOLD_NOT_FOUND');
            }
            if (hold.status !== 'HELD') {
                throw new app_error_1.ConflictError(`Hold is already in ${hold.status} state`, 'HOLD_ALREADY_RESOLVED');
            }
            const originalHoldDec = new client_1.Prisma.Decimal(hold.amount).toDecimalPlaces(2);
            const currentHeldDec = new client_1.Prisma.Decimal(lockedWallet.held_balance ?? 0).toDecimalPlaces(2);
            const newHeldDec = client_1.Prisma.Decimal.max(0, currentHeldDec.sub(originalHoldDec)).toDecimalPlaces(2);
            const unusedDec = client_1.Prisma.Decimal.max(0, originalHoldDec.sub(requestedChargeDec)).toDecimalPlaces(2);
            const now = new Date();
            // 1. Release original hold from held_balance inside the same transaction BEFORE debit checks available balance
            await tx.wallets.update({
                where: { wallet_id: wallet.wallet_id },
                data: {
                    held_balance: newHeldDec,
                    updated_at: now
                }
            });
            // 2. Mark hold CAPTURED
            await tx.wallet_holds.update({
                where: { hold_id: hold.hold_id },
                data: {
                    captured_amount: requestedChargeDec,
                    released_amount: unusedDec,
                    status: 'CAPTURED',
                    updated_at: now
                }
            });
            // 3. Perform full prioritized debit for requestedCharge inside the SAME transaction (never silently capping at 5-min hold)
            if (requestedChargeDec.gt(0)) {
                await this.debitInTx(tx, wallet.wallet_id, {
                    userId,
                    amount: requestedCharge,
                    transactionType: 'CONSULTATION_DEBIT',
                    referenceNo: holdReference,
                    referenceType: 'HOLD_CAPTURE',
                    referenceId: hold.hold_id,
                    idempotencyKey: `hold_capture:${hold.hold_id}`,
                    remarks: dto.reason || `Captured consultation charge from hold ${holdReference}`
                });
            }
            return {
                originalHoldAmount: originalHoldDec.toNumber(),
                capturedAmount: requestedCharge,
                releasedAmount: unusedDec.toNumber()
            };
        }, { maxWait: 10000, timeout: 20000 });
        await this.invalidateWalletCache(userId);
        return {
            hold_reference: holdReference,
            original_hold_amount: outcome.originalHoldAmount,
            captured_amount: outcome.capturedAmount,
            released_amount: outcome.releasedAmount,
            status: 'CAPTURED'
        };
    }
    /**
     * 12. POST /api/v1/wallet/holds/{ref}/release: Release Unused Hold (Row-locked)
     */
    async releaseHold(userId, holdReference, reason) {
        const wallet = await this.getOrCreateWallet(userId);
        const holdAmount = await database_1.prisma.$transaction(async (tx) => {
            const lockedWallet = await this.lockWalletRow(tx, wallet.wallet_id);
            let hold = null;
            if (typeof tx.$queryRaw === 'function') {
                const holdRows = await tx.$queryRaw `SELECT hold_id, amount, status FROM wallet_holds WHERE wallet_id = ${wallet.wallet_id} AND hold_reference = ${holdReference} FOR UPDATE`;
                hold = holdRows[0] ?? null;
            }
            else {
                hold = await tx.wallet_holds.findFirst({
                    where: { wallet_id: wallet.wallet_id, hold_reference: holdReference }
                });
            }
            if (!hold) {
                throw new app_error_1.NotFoundError('Hold reference not found', 'HOLD_NOT_FOUND');
            }
            if (hold.status !== 'HELD') {
                throw new app_error_1.ConflictError(`Hold is already in ${hold.status} state`, 'HOLD_ALREADY_RESOLVED');
            }
            const holdDec = new client_1.Prisma.Decimal(hold.amount).toDecimalPlaces(2);
            const currentHeldDec = new client_1.Prisma.Decimal(lockedWallet.held_balance ?? 0).toDecimalPlaces(2);
            const newHeldDec = client_1.Prisma.Decimal.max(0, currentHeldDec.sub(holdDec)).toDecimalPlaces(2);
            const now = new Date();
            await tx.wallets.update({
                where: { wallet_id: wallet.wallet_id },
                data: {
                    held_balance: newHeldDec,
                    updated_at: now
                }
            });
            await tx.wallet_holds.update({
                where: { hold_id: hold.hold_id },
                data: {
                    released_amount: holdDec,
                    status: 'RELEASED',
                    reason: reason || 'Hold released by request',
                    updated_at: now
                }
            });
            return holdDec.toNumber();
        }, { maxWait: 10000, timeout: 20000 });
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
     * Resolves authoritative GST percentage (defaults to locked 18.00%; reads platform_settings.gst_pct when present).
     */
    async getConfiguredGstPercentage() {
        try {
            const rows = await database_1.prisma.$queryRaw `
        SELECT value_json FROM platform_settings WHERE key = 'gst_pct' LIMIT 1
      `;
            if (rows.length > 0 && rows[0].value_json !== null && rows[0].value_json !== undefined) {
                const rawVal = typeof rows[0].value_json === 'object' && rows[0].value_json !== null && 'value' in rows[0].value_json
                    ? rows[0].value_json.value
                    : rows[0].value_json;
                const parsed = new client_1.Prisma.Decimal(String(rawVal));
                if (parsed.gte(0) && parsed.lte(100)) {
                    return parsed.toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
                }
            }
        }
        catch {
            // platform_settings table may not exist prior to T-0014 migration; fall back to locked 18%
        }
        return new client_1.Prisma.Decimal('18.00');
    }
    /**
     * 16. POST /api/v1/payments/orders: Create Payment Order
     * Constitution D-0005: 18% GST added ON TOP of recharge (pay 118, get 100 credit).
     * Closes G-01: Rejects non-Razorpay gateways and fails closed when Razorpay is unconfigured.
     */
    async createTopupOrder(userId, dto) {
        const paymentGateway = (dto.paymentGateway || 'RAZORPAY').toString().trim().toUpperCase();
        if (paymentGateway !== 'RAZORPAY') {
            throw new app_error_1.BadRequestError(`Unsupported payment gateway "${paymentGateway}". Only RAZORPAY is supported.`, 'UNSUPPORTED_PAYMENT_GATEWAY');
        }
        if (!(0, razorpay_client_1.isRazorpayConfigured)()) {
            throw new app_error_1.AppError('Payment gateway is currently not configured', 503, 'PAYMENT_GATEWAY_NOT_CONFIGURED');
        }
        const [wallet, plan, limits, gstPercentage] = await Promise.all([
            this.getOrCreateWallet(userId),
            dto.planId
                ? database_1.prisma.wallet_recharge_plans.findUnique({
                    where: { plan_id: dto.planId },
                })
                : Promise.resolve(null),
            this.getLimits(),
            this.getConfiguredGstPercentage(),
        ]);
        if (wallet.status === 'BLOCKED') {
            throw new app_error_1.ForbiddenError('Wallet is currently blocked. Recharge is disabled.', 'WALLET_BLOCKED');
        }
        let rawBaseAmount = dto.amount;
        let bonusDecimal = new client_1.Prisma.Decimal(0);
        let planId = null;
        if (dto.planId) {
            if (!plan || !plan.is_active) {
                throw new app_error_1.NotFoundError('Selected recharge plan is not active or not found', 'PLAN_NOT_FOUND');
            }
            rawBaseAmount = Number(plan.recharge_amount);
            bonusDecimal = new client_1.Prisma.Decimal(plan.bonus_amount ?? 0).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
            planId = plan.plan_id;
        }
        if (!rawBaseAmount || rawBaseAmount <= 0 || !Number.isFinite(rawBaseAmount)) {
            throw new app_error_1.BadRequestError('Top-up amount must be greater than zero', 'INVALID_AMOUNT');
        }
        const baseAmount = new client_1.Prisma.Decimal(rawBaseAmount).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        if (baseAmount.lt(limits.min_recharge_amount)) {
            throw new app_error_1.BadRequestError(`Minimum recharge amount is ₹${limits.min_recharge_amount}`, 'AMOUNT_BELOW_MINIMUM');
        }
        if (baseAmount.gt(limits.max_recharge_amount)) {
            throw new app_error_1.BadRequestError(`Maximum recharge amount is ₹${limits.max_recharge_amount}`, 'AMOUNT_EXCEEDS_MAXIMUM');
        }
        const gstAmount = baseAmount
            .mul(gstPercentage)
            .div(100)
            .toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        const totalPayable = baseAmount.add(gstAmount).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        const totalPayablePaise = totalPayable
            .mul(100)
            .toDecimalPlaces(0, client_1.Prisma.Decimal.ROUND_HALF_UP)
            .toNumber();
        const orderId = `ORDER_${Date.now()}_${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
        const razorpay = (0, razorpay_client_1.getRazorpayClient)();
        const rzpOrder = await razorpay.orders.create({
            amount: totalPayablePaise, // Razorpay expects integer paise including 18% GST on top
            currency: dto.currency || 'INR',
            receipt: orderId,
            notes: {
                purpose: 'Wallet Recharge',
                userId: String(userId),
                planId: planId || '',
                baseAmount: baseAmount.toFixed(2),
                gstPercentage: gstPercentage.toFixed(2),
                gstAmount: gstAmount.toFixed(2),
                totalPayable: totalPayable.toFixed(2)
            }
        });
        if (!rzpOrder?.id) {
            throw new app_error_1.AppError('Failed to create payment gateway order', 502, 'GATEWAY_ORDER_CREATION_FAILED');
        }
        // Store in payment_orders (amount = base wallet credit; total_payable = base + GST charged at gateway)
        const paymentOrder = await database_1.prisma.payment_orders.create({
            data: {
                order_id: orderId,
                user_id: userId,
                wallet_id: wallet.wallet_id,
                plan_id: planId,
                amount: baseAmount,
                base_amount: baseAmount,
                gst_percentage: gstPercentage,
                gst_amount: gstAmount,
                total_payable: totalPayable,
                currency: dto.currency || 'INR',
                bonus_amount: bonusDecimal,
                payment_gateway: 'RAZORPAY',
                gateway_order_id: rzpOrder.id,
                status: 'CREATED',
                notes: {
                    purpose: 'Wallet Recharge',
                    userId: Number(userId),
                    planId,
                    baseAmount: baseAmount.toNumber(),
                    gstPercentage: gstPercentage.toNumber(),
                    gstAmount: gstAmount.toNumber(),
                    totalPayable: totalPayable.toNumber()
                }
            }
        });
        return {
            order_id: paymentOrder.order_id,
            gateway_order_id: paymentOrder.gateway_order_id,
            key_id: env_1.env.RAZORPAY_KEY_ID,
            keyId: env_1.env.RAZORPAY_KEY_ID,
            amount: totalPayable.toNumber(),
            base_amount: baseAmount.toNumber(),
            baseAmount: baseAmount.toNumber(),
            gst_percentage: gstPercentage.toNumber(),
            gstPercentage: gstPercentage.toNumber(),
            gst_amount: gstAmount.toNumber(),
            gstAmount: gstAmount.toNumber(),
            total_payable: totalPayable.toNumber(),
            totalPayable: totalPayable.toNumber(),
            bonus_amount: bonusDecimal.toNumber(),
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
        const baseCredit = Number(paymentOrder.base_amount ?? paymentOrder.amount);
        const gstPct = Number(paymentOrder.gst_percentage ?? 0);
        const gstAmt = Number(paymentOrder.gst_amount ?? 0);
        const totalPaid = Number(paymentOrder.total_payable ?? baseCredit + gstAmt);
        return {
            order_id: paymentOrder.order_id,
            gateway_order_id: paymentOrder.gateway_order_id,
            payment_id: notesObj.paymentId || payTxn?.gateway_payment_id || topupTxn?.reference_no || fallbackPaymentId,
            transaction_id: topupTxn ? Number(topupTxn.wallet_transaction_id) : (notesObj.transactionId ?? null),
            payment_transaction_id: payTxn
                ? Number(payTxn.payment_transaction_id)
                : (notesObj.paymentTransactionId ?? null),
            amount: baseCredit,
            base_amount: baseCredit,
            gst_percentage: gstPct,
            gst_amount: gstAmt,
            total_payable: totalPaid,
            bonus_amount: Number(paymentOrder.bonus_amount || 0),
            balance_after: Number(wallet?.balance ?? 0),
            status: 'SUCCESS',
            already_verified: true,
            message: 'Payment already verified and credited to wallet'
        };
    }
    /**
     * 17. POST /api/v1/payments/verify: Server Verification & Atomic Credit
     * Credits base_amount to customer REAL wallet and records gst_amount to GST_PAYABLE liability.
     */
    async verifyTopupPayment(userId, dto, internalOpts) {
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
        const isTrustedServerCall = Boolean(internalOpts?.trustedServerVerification);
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
        if ((paymentOrder.payment_gateway || '').toUpperCase() !== 'RAZORPAY') {
            throw new app_error_1.BadRequestError(`Unsupported payment gateway "${paymentOrder.payment_gateway}" on order`, 'UNSUPPORTED_PAYMENT_GATEWAY');
        }
        const orderId = paymentOrder.order_id;
        const baseAmountDec = new client_1.Prisma.Decimal(paymentOrder.base_amount ?? paymentOrder.amount).toDecimalPlaces(2);
        const gstPercentageDec = new client_1.Prisma.Decimal(paymentOrder.gst_percentage ?? 0).toDecimalPlaces(2);
        const gstAmountDec = new client_1.Prisma.Decimal(paymentOrder.gst_amount ?? 0).toDecimalPlaces(2);
        const totalPayableDec = new client_1.Prisma.Decimal(paymentOrder.total_payable ?? baseAmountDec.add(gstAmountDec)).toDecimalPlaces(2);
        const bonusAmountDec = new client_1.Prisma.Decimal(paymentOrder.bonus_amount ?? 0).toDecimalPlaces(2);
        const baseAmount = baseAmountDec.toNumber();
        const gstAmount = gstAmountDec.toNumber();
        const totalPayable = totalPayableDec.toNumber();
        const bonusAmount = bonusAmountDec.toNumber();
        if (baseAmountDec.lte(0)) {
            throw new app_error_1.BadRequestError('Order amount must be greater than zero', 'INVALID_AMOUNT');
        }
        // Validate optional supplied amount:
        // - Server webhook/poll MUST match totalPayable charged at Razorpay.
        // - Client /verify (additionally protected by Razorpay HMAC signature) accepts totalPayable or baseAmount.
        if (dto.amount !== undefined) {
            const suppliedDec = new client_1.Prisma.Decimal(dto.amount).toDecimalPlaces(2);
            const matchesTotal = suppliedDec.sub(totalPayableDec).abs().lte('0.01');
            const matchesBase = !isTrustedServerCall && suppliedDec.sub(baseAmountDec).abs().lte('0.01');
            if (!matchesTotal && !matchesBase) {
                throw new app_error_1.BadRequestError(`Payment amount (₹${dto.amount}) does not match payable order amount (₹${totalPayable})`, 'AMOUNT_MISMATCH');
            }
        }
        // 2. If order is already verified, return idempotent result without double-crediting
        if (paymentOrder.status === 'SUCCESS') {
            return this.buildVerifiedOrderResponse(paymentOrder, paymentId);
        }
        if (paymentOrder.status && !['CREATED', 'PENDING', 'ATTEMPTED'].includes(paymentOrder.status)) {
            throw new app_error_1.ConflictError(`Payment order cannot be verified in status ${paymentOrder.status}`, 'INVALID_ORDER_STATUS');
        }
        // 2b. Fail-closed cryptographic verification of Razorpay Checkout HMAC-SHA256 signature
        if (!isTrustedServerCall) {
            if (!(0, razorpay_client_1.isRazorpayConfigured)()) {
                throw new app_error_1.AppError('Payment gateway is currently not configured', 503, 'PAYMENT_GATEWAY_NOT_CONFIGURED');
            }
            if (!paymentOrder.gateway_order_id || paymentOrder.gateway_order_id.startsWith('gw_')) {
                throw new app_error_1.BadRequestError('Order lacks a valid Razorpay gateway order ID', 'INVALID_GATEWAY_ORDER');
            }
            if (!signature || !(0, razorpay_client_1.verifyRazorpayPaymentSignature)(paymentOrder.gateway_order_id, paymentId, signature)) {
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
        // 5. Execute order claim + real base credit + bonus credit + payment_transactions + GST-separated ledger atomically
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
                this.lockWalletRow(tx, wallet.wallet_id),
                tx.wallet_accounts.findMany({ where: { wallet_id: wallet.wallet_id } })
            ]);
            const realAcc = accounts.find((a) => a.account_type === 'REAL');
            const promoAcc = accounts.find((a) => a.account_type === 'PROMOTIONAL');
            const balanceBeforeDec = new client_1.Prisma.Decimal(currentWallet.balance ?? 0).toDecimalPlaces(2);
            const balanceAfterRealDec = balanceBeforeDec.add(baseAmountDec).toDecimalPlaces(2);
            const finalBalanceDec = balanceAfterRealDec.add(bonusAmountDec).toDecimalPlaces(2);
            const realAccAfterDec = new client_1.Prisma.Decimal(realAcc?.balance ?? 0).add(baseAmountDec).toDecimalPlaces(2);
            const promoAccAfterDec = new client_1.Prisma.Decimal(promoAcc?.balance ?? 0).add(bonusAmountDec).toDecimalPlaces(2);
            const balanceBefore = balanceBeforeDec.toNumber();
            const balanceAfterReal = balanceAfterRealDec.toNumber();
            const finalBalance = finalBalanceDec.toNumber();
            const realAccountOp = realAcc
                ? tx.wallet_accounts.update({
                    where: { account_id: realAcc.account_id },
                    data: { balance: realAccAfterDec, updated_at: now }
                })
                : tx.wallet_accounts.create({
                    data: {
                        wallet_id: wallet.wallet_id,
                        account_type: 'REAL',
                        balance: baseAmountDec,
                        currency: 'INR',
                        status: 'ACTIVE'
                    }
                });
            const promoAccountOp = bonusAmountDec.gt(0)
                ? promoAcc
                    ? tx.wallet_accounts.update({
                        where: { account_id: promoAcc.account_id },
                        data: { balance: promoAccAfterDec, updated_at: now }
                    })
                    : tx.wallet_accounts.create({
                        data: {
                            wallet_id: wallet.wallet_id,
                            account_type: 'PROMOTIONAL',
                            balance: bonusAmountDec,
                            currency: 'INR',
                            status: 'ACTIVE'
                        }
                    })
                : Promise.resolve(null);
            // Parallelize account updates, wallet/user balances, wallet transactions (baseAmount), and payment_transactions (totalPayable)
            const [, , , , topupTxn, bonusTxn, paymentTxn] = await Promise.all([
                realAccountOp,
                promoAccountOp,
                tx.wallets.update({
                    where: { wallet_id: wallet.wallet_id },
                    data: { balance: finalBalanceDec, updated_at: now }
                }),
                tx.users.update({
                    where: { user_id: userId },
                    data: { wallet_balance: finalBalanceDec }
                }),
                tx.wallet_transactions.create({
                    data: {
                        wallet_id: wallet.wallet_id,
                        transaction_type: 'TOPUP',
                        amount: baseAmountDec,
                        reference_no: paymentId,
                        reference_type: 'PAYMENT_GATEWAY',
                        reference_id: orderId,
                        idempotency_key: clientIdempotencyKey || canonicalOrderIdempKey,
                        status: 'SUCCESS',
                        currency: paymentOrder.currency || 'INR',
                        balance_before: balanceBeforeDec,
                        balance_after: balanceAfterRealDec,
                        remarks: gstAmount > 0
                            ? `Wallet recharge ₹${baseAmount.toFixed(2)} (+₹${gstAmount.toFixed(2)} GST paid) via order ${orderId}`
                            : `Wallet recharge via payment order ${orderId}`
                    }
                }),
                bonusAmountDec.gt(0)
                    ? tx.wallet_transactions.create({
                        data: {
                            wallet_id: wallet.wallet_id,
                            transaction_type: 'CREDIT',
                            amount: bonusAmountDec,
                            reference_no: `BONUS_${paymentId}`,
                            reference_type: 'PLAN_BONUS',
                            reference_id: orderId,
                            idempotency_key: `bonus:${orderId}`,
                            status: 'SUCCESS',
                            currency: paymentOrder.currency || 'INR',
                            balance_before: balanceAfterRealDec,
                            balance_after: finalBalanceDec,
                            remarks: `Recharge plan bonus of ₹${bonusAmount} for order ${orderId}`
                        }
                    })
                    : Promise.resolve(null),
                tx.payment_transactions.create({
                    data: {
                        user_id: userId,
                        gateway_order_id: orderId,
                        gateway_payment_id: paymentId,
                        amount: totalPayableDec,
                        payment_status: 'SUCCESS',
                        payment_method: paymentOrder.payment_gateway || 'RAZORPAY'
                    }
                })
            ]);
            const allocationsData = [
                {
                    wallet_transaction_id: topupTxn.wallet_transaction_id,
                    account_type: 'REAL',
                    amount: baseAmount
                }
            ];
            if (bonusTxn && bonusAmountDec.gt(0)) {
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
                amount: baseAmount,
                base_amount: baseAmount,
                gst_percentage: gstPercentageDec.toNumber(),
                gst_amount: gstAmount,
                total_payable: totalPayable,
                bonus_amount: bonusAmount,
                balance_after: finalBalance,
                status: 'SUCCESS',
                message: 'Wallet recharge successful'
            };
            const rechargeLedgerEntries = [
                {
                    accountCode: 'GATEWAY_CLEARING',
                    entryType: 'DEBIT',
                    amount: totalPayable,
                    currency: paymentOrder.currency || 'INR',
                    narration: `Gateway cash inflow for recharge order (${orderId})`
                },
                {
                    accountCode: 'CUSTOMER_REAL_WALLET',
                    entryType: 'CREDIT',
                    amount: baseAmount,
                    currency: paymentOrder.currency || 'INR',
                    narration: `Customer real wallet liability credited (${orderId})`
                }
            ];
            if (gstAmountDec.gt(0)) {
                rechargeLedgerEntries.push({
                    accountCode: 'GST_PAYABLE',
                    entryType: 'CREDIT',
                    amount: gstAmount,
                    currency: paymentOrder.currency || 'INR',
                    narration: `Pass-through GST (${gstPercentageDec.toFixed(2)}%) collected on recharge (${orderId})`
                });
            }
            const postOps = [
                tx.wallet_transaction_allocations.createMany({ data: allocationsData }),
                wallet_ledger_service_1.walletLedgerService.recordJournal(tx, {
                    walletId: wallet.wallet_id,
                    walletTransactionId: topupTxn.wallet_transaction_id,
                    journalId: `JRN_CR_${topupTxn.wallet_transaction_id}_${Date.now()}`,
                    entries: rechargeLedgerEntries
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
                            baseAmount,
                            gstPercentage: gstPercentageDec.toNumber(),
                            gstAmount,
                            totalPayable,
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
        const wallet = await this.getOrCreateWallet(targetUserId);
        const targetAccountType = dto.accountType || 'REAL';
        const refNo = dto.referenceNo || `ADJ_${Date.now()}`;
        const idemKey = dto.idempotencyKey || dto.referenceNo;
        const balanceBefore = Number(wallet.balance ?? 0);
        if (idemKey) {
            const existingTx = await database_1.prisma.wallet_transactions.findFirst({
                where: { wallet_id: wallet.wallet_id, idempotency_key: idemKey },
            });
            if (existingTx) {
                return {
                    target_user_id: Number(targetUserId),
                    amount: Number(existingTx.amount),
                    account_type: targetAccountType,
                    balance_before: Number(existingTx.balance_before ?? balanceBefore),
                    balance_after: Number(existingTx.balance_after ?? balanceBefore),
                    idempotentReplay: true,
                    message: 'Admin credit adjustment already applied (idempotent replay)',
                };
            }
        }
        const result = await database_1.prisma.$transaction(async (tx) => {
            const creditRes = await this.creditInTx(tx, wallet.wallet_id, {
                userId: targetUserId,
                amount: dto.amount,
                transactionType: 'ADMIN_CREDIT',
                referenceNo: refNo,
                referenceType: 'ADMIN_ADJUSTMENT',
                idempotencyKey: idemKey,
                targetAccountType,
                remarks: `Admin adjustment credit: ${dto.reason}`
            });
            await tx.wallet_adjustments.create({
                data: {
                    wallet_id: wallet.wallet_id,
                    admin_user_id: adminUserId,
                    amount: dto.amount,
                    account_type: targetAccountType,
                    adjustment_type: 'CREDIT',
                    reason: dto.reason,
                    reference_no: creditRes.referenceNo,
                    approved_by: adminUserId
                }
            });
            return creditRes;
        }, { maxWait: 10000, timeout: 20000 });
        await this.invalidateWalletCache(targetUserId);
        return {
            target_user_id: Number(targetUserId),
            amount: result.amount,
            account_type: targetAccountType,
            balance_before: balanceBefore,
            balance_after: result.balanceAfter,
            message: 'Admin credit adjustment applied successfully'
        };
    }
    async adminDebit(adminUserId, targetUserId, dto) {
        const wallet = await this.getOrCreateWallet(targetUserId);
        const targetAccountType = dto.accountType || 'REAL';
        const refNo = dto.referenceNo || `ADJ_DB_${Date.now()}`;
        const idemKey = dto.idempotencyKey || dto.referenceNo;
        const balanceBefore = Number(wallet.balance ?? 0);
        if (idemKey) {
            const existingTx = await database_1.prisma.wallet_transactions.findFirst({
                where: { wallet_id: wallet.wallet_id, idempotency_key: idemKey },
            });
            if (existingTx) {
                return {
                    target_user_id: Number(targetUserId),
                    amount: Number(existingTx.amount),
                    account_type: targetAccountType,
                    balance_before: Number(existingTx.balance_before ?? balanceBefore),
                    balance_after: Number(existingTx.balance_after ?? balanceBefore),
                    idempotentReplay: true,
                    message: 'Admin debit adjustment already applied (idempotent replay)',
                };
            }
        }
        const result = await database_1.prisma.$transaction(async (tx) => {
            const debitRes = await this.debitInTx(tx, wallet.wallet_id, {
                userId: targetUserId,
                amount: dto.amount,
                transactionType: 'ADMIN_DEBIT',
                referenceNo: refNo,
                referenceType: 'ADMIN_ADJUSTMENT',
                idempotencyKey: idemKey,
                targetAccountType,
                remarks: `Admin adjustment debit (${targetAccountType}): ${dto.reason}`
            });
            await tx.wallet_adjustments.create({
                data: {
                    wallet_id: wallet.wallet_id,
                    admin_user_id: adminUserId,
                    amount: dto.amount,
                    account_type: targetAccountType,
                    adjustment_type: 'DEBIT',
                    reason: dto.reason,
                    reference_no: debitRes.referenceNo,
                    approved_by: adminUserId
                }
            });
            return debitRes;
        }, { maxWait: 10000, timeout: 20000 });
        await this.invalidateWalletCache(targetUserId);
        return {
            target_user_id: Number(targetUserId),
            amount: result.amount,
            account_type: targetAccountType,
            balance_before: balanceBefore,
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
        const outcome = await database_1.prisma.$transaction(async (tx) => {
            let refund = null;
            if (typeof tx.$queryRaw === 'function') {
                const rows = await tx.$queryRaw `SELECT refund_request_id, wallet_id, user_id, amount, status FROM wallet_refund_requests WHERE refund_request_id = ${refundId}::uuid FOR UPDATE`;
                refund = rows[0] ?? null;
            }
            else {
                refund = await tx.wallet_refund_requests.findUnique({
                    where: { refund_request_id: refundId }
                });
            }
            if (!refund) {
                throw new app_error_1.NotFoundError('Refund request not found', 'REFUND_NOT_FOUND');
            }
            if (!['REQUESTED', 'UNDER_REVIEW', 'PENDING'].includes(refund.status || '')) {
                throw new app_error_1.ConflictError(`Refund is already in ${refund.status} state`, 'ALREADY_DECIDED');
            }
            if (action === 'REJECTED') {
                const updated = await tx.wallet_refund_requests.update({
                    where: { refund_request_id: refundId },
                    data: {
                        status: 'REJECTED',
                        admin_remarks: adminRemarks || 'Refund request rejected by finance team',
                        approved_by: adminUserId,
                        updated_at: new Date()
                    }
                });
                return {
                    userId: refund.user_id,
                    response: {
                        refund_request_id: updated.refund_request_id,
                        status: 'REJECTED',
                        message: 'Refund request rejected'
                    }
                };
            }
            // APPROVED: Credit customer's REFUND sub-account AND mark COMPLETED inside the SAME locked transaction
            const creditResult = await this.creditInTx(tx, refund.wallet_id, {
                userId: refund.user_id,
                amount: Number(refund.amount),
                transactionType: 'REFUND',
                referenceNo: `REF_${refund.refund_request_id.substring(0, 8).toUpperCase()}`,
                referenceType: 'REFUND_APPROVAL',
                referenceId: refund.refund_request_id,
                idempotencyKey: `wallet_refund_approve:${refund.refund_request_id}`,
                targetAccountType: 'REFUND',
                remarks: adminRemarks || `Approved refund request ${refund.refund_request_id}`
            });
            const updated = await tx.wallet_refund_requests.update({
                where: { refund_request_id: refundId },
                data: {
                    status: 'COMPLETED',
                    admin_remarks: adminRemarks || 'Refund approved and credited to wallet',
                    approved_by: adminUserId,
                    updated_at: new Date()
                }
            });
            return {
                userId: refund.user_id,
                response: {
                    refund_request_id: updated.refund_request_id,
                    status: 'COMPLETED',
                    amount: creditResult.amount,
                    balance_after: creditResult.balanceAfter,
                    message: 'Refund approved and credited to customer wallet successfully'
                }
            };
        }, { maxWait: 10000, timeout: 20000 });
        await this.invalidateWalletCache(outcome.userId);
        return outcome.response;
    }
    async adminGetReconciliationReport() {
        const [ordersCount, ordersVolume, topupAgg, totalLedgerEntries] = await Promise.all([
            database_1.prisma.payment_orders.count({ where: { status: 'SUCCESS' } }),
            database_1.prisma.payment_orders.aggregate({
                where: { status: 'SUCCESS' },
                _sum: { amount: true, base_amount: true, gst_amount: true, total_payable: true },
            }),
            database_1.prisma.wallet_transactions.aggregate({
                where: { transaction_type: 'TOPUP', status: 'SUCCESS' },
                _sum: { amount: true },
            }),
            database_1.prisma.wallet_ledger_entries.count(),
        ]);
        const gatewayTotalPaise = Math.round(Number(ordersVolume._sum.total_payable ?? ordersVolume._sum.amount ?? 0) * 100);
        const gatewayBaseCreditedPaise = Math.round(Number(ordersVolume._sum.base_amount ?? ordersVolume._sum.amount ?? 0) * 100);
        const topupLedgerPaise = Math.round(Number(topupAgg._sum.amount ?? 0) * 100);
        const discrepancyPaise = gatewayBaseCreditedPaise - topupLedgerPaise;
        return {
            status: discrepancyPaise === 0 ? 'HEALTHY' : 'DISCREPANCY_DETECTED',
            verified_at: new Date().toISOString(),
            successful_gateway_orders_count: ordersCount,
            successful_gateway_volume: Number((gatewayTotalPaise / 100).toFixed(2)),
            gateway_base_credited_inr: Number((gatewayBaseCreditedPaise / 100).toFixed(2)),
            topup_ledger_credited_inr: Number((topupLedgerPaise / 100).toFixed(2)),
            discrepancy_amount_inr: Number((discrepancyPaise / 100).toFixed(2)),
            total_ledger_entries_recorded: totalLedgerEntries,
            discrepancy_count: discrepancyPaise === 0 ? 0 : 1,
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
