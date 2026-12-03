# Configurable Bank & Wallet Refund Management System — Deployment & Integration Guide

## 1. Architecture Overview

- **Dynamic PostgreSQL Configuration (`refund_configurations` & `refund_configuration_history`):** Admins update Bank and Wallet minimum/maximum refund limits, enable/disable flags, and maximum-exceeded policies (`ADMIN_REVIEW`, `SPLIT_REFUND`, `REJECT_METHOD`) at runtime with zero redeployment and full audit history.
- **Centralized Calculation Engine (`RefundCalculationService`):** Preserves existing cancellation fee rules (`hoursUntilSlot < cutoffHours` $\rightarrow$ 25% late penalty, else 0%; unpaid `PENDING_PAYMENT` $\rightarrow$ ₹0) and evaluates both `BANK_ACCOUNT` and `WALLET` methods without ever silently discarding refund entitlement.
- **Transactional Integrity:**
  - `SELECT ... FOR UPDATE` row-level locks on `pooja_bookings` and `booking_refund_requests`.
  - Database partial unique index `uq_brr_one_active_per_booking` prevents duplicate active refunds for the same booking.
  - Wallet refunds call `walletService.credit` with `transactionType: 'BOOKING_REFUND'`, double-entry ledger journal, and deterministic `idempotencyKey`.
  - Bank refunds submit to the payment gateway original source, transition to `PROCESSING`, and reconcile idempotently via `POST /api/v1/payments/webhooks/:provider` (`refund.processed` / `refund.failed`).

## 2. Safe AWS Ubuntu Deployment Steps

```bash
# 1. Backup database before migration
pg_dump "$DIRECT_URL" --format=custom --file="backup_refunds_$(date +%Y%m%d_%H%M%S).dump"

# 2. Pull code & install dependencies
cd /path/to/faith_tech_webapi
git pull origin master
npm ci --omit=dev=false

# 3. Apply 100% additive SQL migration (zero DROP / TRUNCATE)
psql "$DIRECT_URL" -f prisma/migrations/20261203_add_configurable_refund_system/migration.sql

# 4. Regenerate Prisma Client & build TypeScript
npx prisma generate
npm run build

# 5. Reload PM2 cleanly
pm2 reload faithtech-api --update-env
pm2 save
```
