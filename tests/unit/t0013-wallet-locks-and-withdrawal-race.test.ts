import { Prisma } from '@prisma/client';
import { walletService } from '../../src/modules/wallet/wallet.service';
import { walletLedgerService } from '../../src/modules/wallet/wallet-ledger.service';
import { partnerService } from '../../src/modules/partner/partner.service';
import { prisma } from '../../src/config/database';

describe('T-0013: Wallet Concurrency Locks, Blocked-Wallet Enforcement & Partner Withdrawal Race Hotfix', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('G-10: Blocked-Wallet Enforcement on Debits and Holds', () => {
    it('rejects debit with 403 WALLET_BLOCKED when locked wallet status is BLOCKED', async () => {
      jest.spyOn(walletService, 'getOrCreateWallet').mockResolvedValue({
        wallet_id: 11n,
        user_id: 2n,
        status: 'BLOCKED'
      } as any);

      const queryRawMock = jest.fn().mockResolvedValue([
        {
          wallet_id: 11n,
          balance: new Prisma.Decimal('500.00'),
          held_balance: new Prisma.Decimal('0.00'),
          status: 'BLOCKED'
        }
      ]);

      jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        return cb({
          $queryRaw: queryRawMock,
          wallet_idempotency_records: { findUnique: jest.fn().mockResolvedValue(null) }
        });
      });

      await expect(
        walletService.debit({
          userId: 2n,
          amount: 50,
          transactionType: 'CHAT_DEBIT'
        })
      ).rejects.toMatchObject({
        statusCode: 403,
        errorCode: 'WALLET_BLOCKED'
      });

      expect(queryRawMock).toHaveBeenCalledTimes(1);
    });

    it('rejects createHold with 403 WALLET_BLOCKED when locked wallet status is BLOCKED', async () => {
      jest.spyOn(walletService, 'getOrCreateWallet').mockResolvedValue({
        wallet_id: 11n,
        user_id: 2n,
        status: 'BLOCKED'
      } as any);

      jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        return cb({
          $queryRaw: jest.fn().mockResolvedValue([
            {
              wallet_id: 11n,
              balance: new Prisma.Decimal('500.00'),
              held_balance: new Prisma.Decimal('0.00'),
              status: 'BLOCKED'
            }
          ])
        });
      });

      await expect(
        walletService.createHold(2n, { amount: 100, reason: 'Call hold' })
      ).rejects.toMatchObject({
        statusCode: 403,
        errorCode: 'WALLET_BLOCKED'
      });
    });
  });

  describe('G-10: adminDebit Sub-Account Targeting', () => {
    it('deducts strictly from the requested accountType (PROMOTIONAL) and records adjustment atomically', async () => {
      jest.spyOn(walletService, 'getOrCreateWallet').mockResolvedValue({
        wallet_id: 20n,
        user_id: 9n,
        status: 'ACTIVE'
      } as any);
      jest.spyOn(walletLedgerService, 'recordJournal').mockResolvedValue({ count: 2 } as any);

      const accountUpdateMock = jest.fn().mockResolvedValue({});
      const adjustmentCreateMock = jest.fn().mockResolvedValue({});

      jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        return cb({
          $queryRaw: jest.fn().mockResolvedValue([
            {
              wallet_id: 20n,
              balance: new Prisma.Decimal('300.00'),
              held_balance: new Prisma.Decimal('0.00'),
              status: 'ACTIVE'
            }
          ]),
          wallet_accounts: {
            findMany: jest.fn().mockResolvedValue([
              { account_id: 'acc-real', account_type: 'REAL', balance: new Prisma.Decimal('200.00') },
              { account_id: 'acc-promo', account_type: 'PROMOTIONAL', balance: new Prisma.Decimal('100.00') },
              { account_id: 'acc-refund', account_type: 'REFUND', balance: new Prisma.Decimal('0.00') }
            ]),
            update: accountUpdateMock
          },
          wallets: { update: jest.fn().mockResolvedValue({}) },
          users: { update: jest.fn().mockResolvedValue({}) },
          wallet_transactions: { create: jest.fn().mockResolvedValue({ wallet_transaction_id: 55n }) },
          wallet_transaction_allocations: { create: jest.fn().mockResolvedValue({}) },
          wallet_adjustments: { create: adjustmentCreateMock }
        });
      });

      const res = await walletService.adminDebit(1n, 9n, {
        amount: 40,
        accountType: 'PROMOTIONAL',
        reason: 'Clawback expired promo credit'
      });

      expect(res.account_type).toBe('PROMOTIONAL');
      expect(res.balance_after).toBe(260);
      expect(accountUpdateMock).toHaveBeenCalledTimes(1);
      expect(accountUpdateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { account_id: 'acc-promo' },
          data: expect.objectContaining({
            balance: { decrement: new Prisma.Decimal('40.00') }
          })
        })
      );
      expect(adjustmentCreateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            account_type: 'PROMOTIONAL',
            adjustment_type: 'DEBIT',
            amount: 40
          })
        })
      );
    });

    it('rejects adminDebit when requested accountType lacks balance even if other sub-accounts have funds', async () => {
      jest.spyOn(walletService, 'getOrCreateWallet').mockResolvedValue({
        wallet_id: 20n,
        user_id: 9n,
        status: 'ACTIVE'
      } as any);

      jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        return cb({
          $queryRaw: jest.fn().mockResolvedValue([
            {
              wallet_id: 20n,
              balance: new Prisma.Decimal('500.00'),
              held_balance: new Prisma.Decimal('0.00'),
              status: 'ACTIVE'
            }
          ]),
          wallet_accounts: {
            findMany: jest.fn().mockResolvedValue([
              { account_id: 'acc-real', account_type: 'REAL', balance: new Prisma.Decimal('500.00') },
              { account_id: 'acc-refund', account_type: 'REFUND', balance: new Prisma.Decimal('10.00') }
            ])
          }
        });
      });

      await expect(
        walletService.adminDebit(1n, 9n, {
          amount: 50,
          accountType: 'REFUND',
          reason: 'Debit refund bucket'
        })
      ).rejects.toMatchObject({
        statusCode: 400,
        errorCode: 'INSUFFICIENT_SUBACCOUNT_BALANCE'
      });
    });
  });

  describe('G-10: Atomic captureHold (>5-min charge without silent cap) & Atomic adminReviewRefund', () => {
    it('captures full actualAmount (> initial 5-min hold) in ONE transaction when wallet balance suffices', async () => {
      jest.spyOn(walletService, 'getOrCreateWallet').mockResolvedValue({
        wallet_id: 30n,
        user_id: 12n,
        status: 'ACTIVE'
      } as any);
      jest.spyOn(walletLedgerService, 'recordJournal').mockResolvedValue({ count: 2 } as any);

      let heldBalanceState = new Prisma.Decimal('100.00'); // Initial 5-min hold = ₹100
      const txSpy = jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        const queryRawMock = jest.fn().mockImplementation((strings: TemplateStringsArray) => {
          const sql = strings.join('?');
          if (sql.includes('FROM wallet_holds')) {
            return Promise.resolve([
              { hold_id: 'hold-uuid-1', amount: new Prisma.Decimal('100.00'), status: 'HELD' }
            ]);
          }
          return Promise.resolve([
            {
              wallet_id: 30n,
              balance: new Prisma.Decimal('400.00'),
              held_balance: heldBalanceState,
              status: 'ACTIVE'
            }
          ]);
        });

        return cb({
          $queryRaw: queryRawMock,
          wallets: {
            update: jest.fn().mockImplementation(({ data }: any) => {
              if (data.held_balance !== undefined) {
                heldBalanceState = new Prisma.Decimal(data.held_balance);
              }
              return Promise.resolve({});
            })
          },
          wallet_holds: { update: jest.fn().mockResolvedValue({}) },
          wallet_idempotency_records: {
            findUnique: jest.fn().mockResolvedValue(null),
            upsert: jest.fn().mockResolvedValue({})
          },
          wallet_accounts: {
            findMany: jest.fn().mockResolvedValue([
              { account_id: 'acc-real', account_type: 'REAL', balance: new Prisma.Decimal('400.00') }
            ]),
            update: jest.fn().mockResolvedValue({})
          },
          users: { update: jest.fn().mockResolvedValue({}) },
          wallet_transactions: { create: jest.fn().mockResolvedValue({ wallet_transaction_id: 88n }) },
          wallet_transaction_allocations: { create: jest.fn().mockResolvedValue({}) }
        });
      });

      // Actual 15-minute call charge = ₹300 (3x the ₹100 initial hold)
      const res = await walletService.captureHold(12n, 'HOLD_REF_15MIN', {
        actualAmount: 300,
        reason: '15-minute call settlement'
      });

      expect(txSpy).toHaveBeenCalledTimes(1); // Single atomic transaction!
      expect(res.original_hold_amount).toBe(100);
      expect(res.captured_amount).toBe(300); // Full ₹300 captured, NOT capped at ₹100!
      expect(res.released_amount).toBe(0);
    });

    it('prevents double-credit on adminReviewRefund when locked status is already COMPLETED', async () => {
      jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        return cb({
          $queryRaw: jest.fn().mockResolvedValue([
            {
              refund_request_id: '00000000-0000-0000-0000-000000000001',
              wallet_id: 30n,
              user_id: 12n,
              amount: new Prisma.Decimal('150.00'),
              status: 'COMPLETED'
            }
          ])
        });
      });

      await expect(
        walletService.adminReviewRefund(
          1n,
          '00000000-0000-0000-0000-000000000001',
          'APPROVED'
        )
      ).rejects.toMatchObject({
        statusCode: 409,
        errorCode: 'ALREADY_DECIDED'
      });
    });
  });

  describe('G-06: Partner Withdrawal Row-Locked Balance Verification', () => {
    it('acquires FOR UPDATE lock on astrologers row inside $transaction and rejects over-withdrawal', async () => {
      jest.spyOn(prisma.astrologers, 'findUnique').mockResolvedValue({
        astrologer_id: 77n,
        user_id: 770n,
        astrologer_kyc: [
          {
            account_holder_name: 'Acharya Dev',
            account_number: '123456789012',
            bank_name: 'HDFC',
            ifsc_code: 'HDFC0001234',
            payout_method: 'BANK_TRANSFER'
          }
        ]
      } as any);
      jest.spyOn(prisma.astrologer_withdrawals, 'findUnique').mockResolvedValue(null);

      const lockSpy = jest.fn().mockResolvedValue([{ astrologer_id: 77n }]);
      jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
        return cb({
          $queryRaw: lockSpy,
          astrologer_withdrawals: {
            findUnique: jest.fn().mockResolvedValue(null),
            aggregate: jest.fn().mockResolvedValue({ _sum: { gross_amount: new Prisma.Decimal('800.00') } }),
            create: jest.fn()
          },
          chat_sessions: {
            aggregate: jest.fn().mockResolvedValue({ _sum: { astrologer_earning: new Prisma.Decimal('1000.00') } })
          }
        });
      });

      // Earned ₹1000 - already requested ₹800 = ₹200 remaining; requesting ₹500 must fail under row lock
      await expect(
        partnerService.createWithdrawal(770n, { amount: 500 }, 'idemp-wd-1')
      ).rejects.toMatchObject({
        statusCode: 400,
        errorCode: 'INSUFFICIENT_BALANCE'
      });

      expect(lockSpy).toHaveBeenCalledTimes(1);
    });
  });
});
