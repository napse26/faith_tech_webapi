# Astrologer Service-Wise Pricing & Maker-Checker Approval — Deployment & Integration Guide

## 1. Workflow & Security Model

```
Astrologer (Maker) ──POST /submit or PUT /:serviceType──► PENDING Request
       │                                                       │
       │ (Old approved price stays active;                     │ (Concurrent-safe
       │  customers NEVER see PENDING prices)                  │  FOR UPDATE lock;
       ▼                                                       │  checker != maker)
  Can Cancel? ──► CANCELLED                                    ▼
                                                Admin Checker Review
                                              ┌──────────┴──────────┐
                                              ▼                     ▼
                                          APPROVED              REJECTED
                                    • Activates offer price   • Keeps old active price
                                    • Writes audit history    • Writes audit history
                                    • Emits customer update   • Notifies astrologer ONLY
```

### Financial Integrity Guarantees
- **Decimal Arithmetic:** All discount calculations use `Prisma.Decimal` (zero IEEE-754 floating-point drift).
- **Never Trust Frontend Prices:** Both `chat.service.ts` (`requestChat`) and `billing.service.ts` (`startBilling`) resolve the authoritative approved rate from `astrologer_service_pricing` server-side.
- **Immutable Consultation Snapshots:** Every consultation locks `{ basePrice, offerPrice, chargedPrice, discountAmount, discountPercentage, currency, pricingType, pricingRequestId, lockedAt }` at booking/start so mid-session price approvals never alter ongoing sessions, and refunds always reference actual `wallet_transactions` amounts.
- **Automatic Offer Expiry:** `pricing-offer-expiry.worker.ts` sweeps expired offers (`effective_until <= NOW()`), clears them back to base pricing, records `OFFER_EXPIRED` in `astrologer_pricing_history`, and broadcasts `customer:pricing:updated`.

---

## 2. Safe AWS Ubuntu Deployment Commands

```bash
# 1. Backup database before migration
pg_dump "$DIRECT_URL" --format=custom --file="backup_pricing_$(date +%Y%m%d_%H%M%S).dump"

# 2. Pull latest code
cd /path/to/faith_tech_webapi
git pull origin master
npm ci --omit=dev=false

# 3. Apply 100% additive SQL migration (zero DROP / TRUNCATE)
psql "$DIRECT_URL" -f prisma/migrations/20261203_add_astrologer_service_pricing/migration.sql

# 4. Regenerate Prisma client & compile TypeScript
npx prisma generate
npm run build

# 5. Reload PM2 cleanly
pm2 reload faithtech-api --update-env
pm2 save
pm2 logs faithtech-api --lines 50
```

---

## 3. Socket.IO Real-Time Pricing Events

| Event | Audience Room | Trigger |
| :--- | :--- | :--- |
| `astrologer:pricing:submitted` | `astrologer:{id}` | Maker submits/revises offer price |
| `admin:pricing:request:created` | `admin:presence` | Maker submits/revises offer price |
| `astrologer:pricing:approved` | `astrologer:{id}`, `admin:presence` | Checker approves request |
| `astrologer:pricing:rejected` | `astrologer:{id}`, `admin:presence` | Checker rejects request (includes `rejectionReason`) |
| `customer:pricing:updated` | `presence:astrologer:{id}`, `admin:presence` | Checker approves offer OR offer expires (NEVER on pending/rejected!) |
