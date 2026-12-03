# DharmaDarshan / FaithTech — Wallet Backend End-to-End Integration Guide (for Antigravity AI)

> **Purpose:** This document is a single-source-of-truth backend specification for integrating the **DharmaDarshan Wallet, Recharge/Payments, Consultation Billing, Configurable Bank/Wallet Refunds, and Real-Time Socket.IO** modules into the Customer Mobile/Web App (React Native / Flutter / Next.js / React) using **Antigravity AI**.
> Every endpoint, payload field, response key, status enum, business rule, and error code below is verified directly against the live `FaithTechAPI` backend codebase.

---

## 0. How to Use This Document with Antigravity AI

Copy-paste the following prompt into Antigravity inside your frontend App workspace alongside this file:

```text
Read WALLET_BACKEND_AI_INTEGRATION_GUIDE.md completely before writing code.
Implement the Wallet API client, TypeScript models, state/cache layer, Socket.IO listeners, and UI screens strictly matching the documented endpoints, request/response keys, error codes, and business rules.
Never invent endpoints, never send authoritative prices or refund amounts from the client, always pass an idempotencyKey on payment verification and booking cancellation retries, and always display available_balance (not total_balance) as spendable balance.
```

---

## 1. Environment, Base URL, Authentication & Response Envelope

### 1.1 Base URLs & Live OpenAPI Spec
Configure `API_BASE_URL` via app environment variables (never hardcode):

| Resource | URL |
|---|---|
| **Staging / Current EC2 Base URL** | `https://ec2-13-48-80-159.eu-north-1.compute.amazonaws.com` |
| **API Prefix** | `${API_BASE_URL}/api/v1` |
| **Socket.IO URL** | `${API_BASE_URL}` (default Socket.IO path `/socket.io`) |
| **Interactive Swagger UI** | `${API_BASE_URL}/api/docs/` |
| **Raw OpenAPI JSON** | `${API_BASE_URL}/api/docs.json` |
| **Health Check** | `GET ${API_BASE_URL}/health` |

### 1.2 Authentication Headers
- All authenticated endpoints require a JWT Bearer token issued by `/api/v1/auth/*`:
  ```http
  Authorization: Bearer <accessToken>
  Content-Type: application/json
  Accept: application/json
  ```
- **Token TTL:** Access tokens currently have a **24-hour (`86400`s)** expiration (for testing). Always read `expiresIn` from the login/refresh response rather than hardcoding expiry.
- **JWT Metadata:** Algorithm `HS256`, issuer `dharmadarshan-api`, audience `dharmadarshan-mobile`.
- **401 Handling:** If any wallet API returns HTTP `401`, trigger your token refresh flow (`/api/v1/auth/refresh`) once, retry the request, or redirect to login.

### 1.3 Standard API Response Envelope
**Every** REST endpoint returns the same outer JSON wrapper:

#### Success Response (`200 OK` / `201 Created`)
```json
{
  "success": true,
  "message": "Wallet overview retrieved successfully",
  "data": { },
  "traceId": "803af095-9a08-452e-bd8c-d4b2b496641c"
}
```

#### Error Response (`400` / `401` / `403` / `404` / `409` / `422` / `500`)
```json
{
  "success": false,
  "message": "Insufficient wallet balance. Available: ₹40.00, Required: ₹100.00",
  "data": null,
  "error": {
    "code": "INSUFFICIENT_BALANCE",
    "details": [
      {
        "code": "INSUFFICIENT_BALANCE",
        "field": "amount",
        "message": "Insufficient wallet balance. Available: ₹40.00, Required: ₹100.00"
      }
    ]
  },
  "errors": [
    {
      "code": "INSUFFICIENT_BALANCE",
      "field": "amount",
      "message": "Insufficient wallet balance. Available: ₹40.00, Required: ₹100.00"
    }
  ],
  "traceId": "803af095-9a08-452e-bd8c-d4b2b496641c"
}
```

> **AI Implementation Rule:** Always unwrap `response.data` when `response.success === true`. On errors, inspect `response.error?.code` (or `response.errors?.[0]?.code`) to branch UI behavior, and log `traceId` for backend debugging.

---

## 2. Core Wallet Domain Rules (Must Be Respected by Frontend)

1. **Three Sub-Accounts (Double-Entry Ledger):**
   Every customer wallet automatically provisions 3 sub-accounts in `INR`:
   - `REAL`: Paid cash added via Razorpay / Cashfree / Paytm recharges.
   - `PROMOTIONAL`: Bonus cash from recharge plans or promo campaigns (may carry `expires_at` via Credit Lots).
   - `REFUND`: Credits from cancelled bookings or approved refund requests.
2. **Prioritized Deduction Order:**
   When the backend debits a customer wallet (e.g., consultation charge), it automatically consumes balances in this order:
   **`PROMOTIONAL` → `REFUND` → `REAL`**
   Each transaction includes an `allocations[]` array showing the exact split across sub-accounts.
3. **Available Balance vs. Held Balance vs. Total Balance:**
   - `total_balance = accounts.real + accounts.promotional + accounts.refund`
   - `held_balance` = funds temporarily locked for ongoing/pending consultations.
   - `available_balance = max(0, total_balance - held_balance)`
   - **UI Rule:** Always display `available_balance` as the primary spendable balance. If `held_balance > 0`, show a subtle pill/tooltip (e.g., `"₹150.00 reserved for active consultation"`).
4. **Wallet Status:**
   `status` is `"ACTIVE"` or `"BLOCKED"`. If `"BLOCKED"`, disable recharge/consultation initiation and show a support notice.
5. **Server-Authoritative Pricing & Refunds:**
   - **Never trust or compute authoritative prices/refunds on the client.**
   - Consultation billing ignores any client-provided `ratePerMinute` and resolves the approved active rate (or active offer rate) on the server, returning a locked `pricing_snapshot`.
   - Booking cancellation ignores any client-provided refund amount and calculates `paidAmount`, `cancellationFee`, `eligibleRefundAmount`, and method eligibility on the server.
6. **Idempotency:**
   - Always generate a stable deterministic or UUID `idempotencyKey` per payment verification attempt and per booking cancellation attempt, and reuse the **same** key if the user retries after a network timeout.
7. **Currency & Precision:**
   - Currency is `INR` (`₹`). All monetary values in REST APIs are in **Rupees** (decimal numbers with max 2 decimal places, e.g., `500` or `149.50`) — **NOT paise** (only Razorpay's own SDK expects `amount * 100` in paise when opening the native checkout modal).

---

## 3. Ready-to-Use TypeScript Models (`src/types/wallet.ts`)

```ts
export type CurrencyCode = 'INR';
export type WalletStatus = 'ACTIVE' | 'BLOCKED';
export type WalletAccountType = 'REAL' | 'PROMOTIONAL' | 'REFUND';
export type PaymentGateway = 'RAZORPAY' | 'CASHFREE' | 'PAYTM';
export type HoldStatus = 'HELD' | 'CAPTURED' | 'RELEASED' | 'EXPIRED';
export type CreditLotStatus = 'ACTIVE' | 'CONSUMED' | 'EXPIRED';
export type ConsultationType = 'CHAT' | 'CALL' | 'VOICE' | 'VIDEO' | 'OTHER';
export type BillingStatus = 'ACTIVE' | 'PAUSED' | 'COMPLETED';

export type WalletTransactionType =
  | 'TOPUP'
  | 'CREDIT'
  | 'DEBIT'
  | 'CHAT_DEBIT'
  | 'CHAT_REFUND'
  | 'CONSULTATION_DEBIT'
  | 'REFUND'
  | 'BOOKING_REFUND'
  | 'ADMIN_CREDIT'
  | 'ADMIN_DEBIT';

export type RefundMethod = 'WALLET' | 'BANK_ACCOUNT';
export type RefundMaximumPolicy = 'REJECT_METHOD' | 'SPLIT_REFUND' | 'ADMIN_REVIEW';
export type BookingRefundStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'SUCCESS'
  | 'PARTIALLY_SUCCESS'
  | 'FAILED'
  | 'REJECTED'
  | 'CANCELLED';

export type WalletRefundRequestStatus =
  | 'REQUESTED'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED';

export interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
  error?: {
    code: string;
    details?: Array<{ code: string; field?: string; message: string }>;
  };
  errors?: Array<{ code: string; field?: string; message: string }>;
  traceId: string;
}

export interface WalletAccountBreakdown {
  real: number;
  promotional: number;
  refund: number;
}

export interface WalletOverview {
  wallet_id: number;
  user_id: number;
  currency: CurrencyCode;
  total_balance: number;
  available_balance: number;
  held_balance: number;
  status: WalletStatus;
  accounts: WalletAccountBreakdown;
  active_holds_count: number;
  active_credit_lots_count: number;
  updated_at?: string;
}

export interface WalletBalance {
  currency: CurrencyCode;
  total_balance: number;
  available_balance: number;
  held_balance: number;
  balance: number; // alias of available_balance
  userId: number;
  walletId: number;
  accounts: WalletAccountBreakdown;
  updatedAt?: string;
}

export interface WalletAccountItem {
  account_id: string;
  account_type: WalletAccountType;
  balance: number;
  currency: CurrencyCode;
  status: string;
  created_at: string;
}

export interface WalletLimits {
  min_recharge_amount: number;
  max_recharge_amount: number;
  max_wallet_balance: number;
  daily_debit_limit: number;
  consumption_priority: WalletAccountType[];
  currency: CurrencyCode;
}

export interface RechargePlan {
  plan_id: string;
  name: string;
  recharge_amount: number;
  bonus_amount: number;
  bonus_type: string;
  talktime_value: number;
  is_popular: boolean;
}

export interface CreatePaymentOrderRequest {
  amount?: number; // required if planId is omitted
  planId?: string; // UUID from /wallet/recharge-plans; required if amount is omitted
  currency?: CurrencyCode;
  paymentGateway?: PaymentGateway;
}

export interface CreatePaymentOrderResponse {
  orderId: string;
  order_id: string;
  gatewayOrderId: string;
  gateway_order_id: string;
  amount: number;
  bonusAmount: number;
  bonus_amount: number;
  currency: CurrencyCode;
  paymentGateway: PaymentGateway;
  payment_gateway: PaymentGateway;
  userId: number;
  merchantName: string;
  notes: {
    purpose: string;
    userId: number;
    planId: string | null;
  };
}

export interface VerifyPaymentRequest {
  orderId: string; // also accepts order_id or razorpay_order_id
  paymentId: string; // also accepts payment_id or razorpay_payment_id
  signature?: string; // also accepts razorpay_signature
  amount?: number;
  idempotencyKey?: string;
}

export interface VerifyPaymentResponse {
  orderId: string;
  order_id: string;
  paymentId: string;
  payment_id: string;
  transactionId: number;
  transaction_id: number;
  razorpay_order_id: string;
  razorpay_payment_id: string;
  amount: number;
  bonusAmount: number;
  bonus_amount: number;
  balanceAfter: number;
  new_balance: number;
  status: 'SUCCESS';
  message: string;
}

export interface WalletAllocation {
  account_type: WalletAccountType;
  amount: number;
}

export interface WalletTransaction {
  transaction_id: number;
  type: WalletTransactionType | string;
  amount: number;
  status: string;
  reference_no: string | null;
  reference_type: string | null;
  remarks: string | null;
  balance_before?: number;
  balance_after?: number;
  created_at: string;
  allocations: WalletAllocation[];
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  total_pages: number;
}

export interface WalletTransactionsResponse {
  wallet_id: number;
  total_balance: number;
  transactions: WalletTransaction[];
  pagination: PaginationMeta;
}

export interface WalletHold {
  hold_id: string;
  hold_reference: string;
  consultation_id: string | null;
  amount: number;
  captured_amount: number;
  released_amount: number;
  status: HoldStatus;
  reason: string | null;
  expires_at: string;
  created_at: string;
}

export interface WalletCreditLot {
  lot_id: string;
  account_type: WalletAccountType;
  lot_reference: string | null;
  initial_amount: number;
  remaining_amount: number;
  campaign_id: string | null;
  expires_at: string | null;
  status: CreditLotStatus;
  created_at: string;
}

export interface RefundOptionEvaluation {
  method: RefundMethod;
  eligible: boolean;
  minimumAmount?: number;
  maximumAmount?: number;
  refundAmount?: number;
  immediateAmount?: number;
  remainingAmount?: number;
  requiresAdminReview?: boolean;
  isSplitRefund?: boolean;
  processingMode?: string;
  estimatedDays?: number;
  reasonCode?: string;
  message?: string;
}

export interface BookingRefundEligibility {
  bookingId: string;
  bookingNumber: string;
  bookingStatus: string;
  paidAmount: number;
  cancellationFee: number;
  cancellationPenaltyPercentage: number;
  eligibleRefundAmount: number;
  hoursUntilSlot: number | null;
  cutoffHours: number;
  currency: CurrencyCode;
  refundOptions: RefundOptionEvaluation[];
}

export interface BookingRefundSummary {
  refundId: string;
  customerId: number;
  bookingId: string;
  bookingType: string;
  paymentId: string | null;
  refundMethod: RefundMethod;
  requestedAmount: number;
  eligibleRefundAmount: number;
  processedAmount: number;
  remainingAmount: number;
  currency: CurrencyCode;
  status: BookingRefundStatus;
  refundReason: string | null;
  paymentGatewayRefundId: string | null;
  walletTransactionId: number | null;
  approvedBy: number | null;
  approvedAt: string | null;
  processedAt: string | null;
  failureReason: string | null;
  rejectionReason: string | null;
  retryCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface CancelBookingResponse {
  bookingId: string;
  bookingNumber?: string;
  status: 'CANCELLED' | 'REFUNDED';
  duplicate?: boolean;
  paidAmount?: number;
  cancellationFee?: number;
  eligibleRefundAmount?: number;
  refundAmount?: number;
  processedAmount?: number;
  remainingAmount?: number;
  refundStatus?: BookingRefundStatus;
  refund: BookingRefundSummary | null;
  message: string;
}

export interface RefundSocketPayload {
  refundId: string;
  bookingId: string;
  refundMethod: RefundMethod;
  status: BookingRefundStatus;
  amount: number;
  processedAmount: number;
  remainingAmount: number;
  currency: CurrencyCode;
  message: string;
  reason: string | null;
  timestamp: string;
}
```

---

## 4. End-to-End REST API Reference

### Section A — Public Wallet Configuration (No Auth Required)

#### A1. Get Wallet Limits & Policies
- **Endpoint:** `GET /api/v1/wallet/limits`
- **Auth:** Public (no token required)
- **Use For:** Client-side recharge input validation (`min_recharge_amount`, `max_recharge_amount`) and displaying deduction priority info.
- **Response `data`:**
  ```json
  {
    "min_recharge_amount": 10,
    "max_recharge_amount": 100000,
    "max_wallet_balance": 200000,
    "daily_debit_limit": 50000,
    "consumption_priority": ["PROMOTIONAL", "REFUND", "REAL"],
    "currency": "INR"
  }
  ```

#### A2. Get Active Recharge Plans
- **Endpoint:** `GET /api/v1/wallet/recharge-plans`
- **Auth:** Public (no token required)
- **Use For:** Rendering the Recharge Pack Grid (with `"Popular"` badge and `"Extra ₹X Bonus"` tags).
- **Response `data`:**
  ```json
  {
    "plans": [
      {
        "plan_id": "550e8400-e29b-41d4-a716-446655440000",
        "name": "Starter Pack",
        "recharge_amount": 100,
        "bonus_amount": 20,
        "bonus_type": "FIXED",
        "talktime_value": 120,
        "is_popular": true
      }
    ]
  }
  ```

---

### Section B — Customer Wallet Balances & Sub-Accounts (Auth Required)

#### B1. Get Complete Wallet Overview
- **Endpoint:** `GET /api/v1/wallet`
- **Auth:** `Bearer <token>`
- **Use For:** Main Wallet Dashboard screen (shows spendable balance, held balance, sub-account split, active holds & credit lots count).
- **Response `data`:**
  ```json
  {
    "wallet_id": 12,
    "user_id": 41,
    "currency": "INR",
    "total_balance": 620.0,
    "available_balance": 520.0,
    "held_balance": 100.0,
    "status": "ACTIVE",
    "accounts": {
      "real": 500.0,
      "promotional": 70.0,
      "refund": 50.0
    },
    "active_holds_count": 1,
    "active_credit_lots_count": 2,
    "updated_at": "2026-12-03T10:15:00.000Z"
  }
  ```

#### B2. Get Lightweight Wallet Balance
- **Endpoint:** `GET /api/v1/wallet/balance`
- **Auth:** `Bearer <token>`
- **Use For:** Header badge, pre-chat/call balance check, and quick refresh after recharge or consultation end.
- **Response `data`:**
  ```json
  {
    "currency": "INR",
    "total_balance": 620.0,
    "available_balance": 520.0,
    "held_balance": 100.0,
    "balance": 520.0,
    "userId": 41,
    "walletId": 12,
    "accounts": {
      "real": 500.0,
      "promotional": 70.0,
      "refund": 50.0
    },
    "updatedAt": "2026-12-03T10:15:00.000Z"
  }
  ```

#### B3. Get Sub-Account Breakdown
- **Endpoint:** `GET /api/v1/wallet/accounts`
- **Auth:** `Bearer <token>`
- **Response `data`:**
  ```json
  {
    "wallet_id": 12,
    "user_id": 41,
    "currency": "INR",
    "accounts": [
      {
        "account_id": "uuid-1",
        "account_type": "REAL",
        "balance": 500.0,
        "currency": "INR",
        "status": "ACTIVE",
        "created_at": "2026-12-01T08:00:00.000Z"
      },
      {
        "account_id": "uuid-2",
        "account_type": "PROMOTIONAL",
        "balance": 70.0,
        "currency": "INR",
        "status": "ACTIVE",
        "created_at": "2026-12-01T08:00:00.000Z"
      },
      {
        "account_id": "uuid-3",
        "account_type": "REFUND",
        "balance": 50.0,
        "currency": "INR",
        "status": "ACTIVE",
        "created_at": "2026-12-01T08:00:00.000Z"
      }
    ]
  }
  ```

#### B4. Get Credit Lots (Bonus / Expiring Credits)
- **Endpoint:** `GET /api/v1/wallet/credit-lots`
- **Auth:** `Bearer <token>`
- **Use For:** Showing promotional credit expiry warnings (`"₹50 bonus expires on Dec 31"`).
- **Response `data`:**
  ```json
  {
    "wallet_id": 12,
    "credit_lots": [
      {
        "lot_id": "uuid-lot-1",
        "account_type": "PROMOTIONAL",
        "lot_reference": "BONUS_ORDER_123",
        "initial_amount": 100.0,
        "remaining_amount": 70.0,
        "campaign_id": "DIWALI_2026",
        "expires_at": "2026-12-31T23:59:59.000Z",
        "status": "ACTIVE",
        "created_at": "2026-12-01T08:15:00.000Z"
      }
    ]
  }
  ```

---

### Section C — Wallet Recharge & Payments End-to-End Flow

```mermaid
sequenceDiagram
    participant App as Customer App
    participant API as FaithTechAPI
    participant GW as Payment Gateway SDK (Razorpay/Cashfree/Paytm)

    App->>API: 1. GET /api/v1/wallet/recharge-plans & /limits
    App->>API: 2. POST /api/v1/payments/orders ({ planId } or { amount })
    API-->>App: Returns { orderId, gatewayOrderId, amount, bonusAmount, currency }
    App->>GW: 3. Launch Checkout SDK (amount * 100 paise for Razorpay)
    GW-->>App: Returns { paymentId, orderId, signature }
    App->>API: 4. POST /api/v1/payments/verify (with idempotencyKey)
    API-->>App: Atomically credits REAL + PROMOTIONAL bonus -> returns new_balance
    App->>API: 5. Refresh GET /api/v1/wallet/balance
```

#### C1. Create Payment / Recharge Order
- **Endpoint:** `POST /api/v1/payments/orders` *(Legacy alias: `POST /api/v1/wallet/topup/order`)*
- **Auth:** `Bearer <token>`
- **Request Body** *(pass EITHER `planId` OR `amount`; if `planId` is passed, backend resolves `amount` and `bonusAmount` from DB)*:
  ```json
  {
    "planId": "550e8400-e29b-41d4-a716-446655440000",
    "currency": "INR",
    "paymentGateway": "RAZORPAY"
  }
  ```
  *Or custom amount:*
  ```json
  {
    "amount": 500,
    "currency": "INR",
    "paymentGateway": "RAZORPAY"
  }
  ```
  *Supported `paymentGateway` values:* `"RAZORPAY"` (default), `"CASHFREE"`, `"PAYTM"`.
- **Response `data` (`201 Created`):**
  ```json
  {
    "orderId": "ORDER_1796152000123_A1B2C3",
    "order_id": "ORDER_1796152000123_A1B2C3",
    "gatewayOrderId": "gw_ORDER_1796152000123_A1B2C3",
    "gateway_order_id": "gw_ORDER_1796152000123_A1B2C3",
    "amount": 500,
    "bonusAmount": 50,
    "bonus_amount": 50,
    "currency": "INR",
    "paymentGateway": "RAZORPAY",
    "payment_gateway": "RAZORPAY",
    "userId": 41,
    "merchantName": "DharmaDarshan Astrology",
    "notes": {
      "purpose": "Wallet Recharge",
      "userId": 41,
      "planId": "550e8400-e29b-41d4-a716-446655440000"
    }
  }
  ```

#### C2. Verify Payment & Credit Wallet
- **Endpoint:** `POST /api/v1/payments/verify` *(Legacy alias: `POST /api/v1/wallet/topup/verify`)*
- **Auth:** `Bearer <token>`
- **Request Body:** Accepts camelCase (`orderId`, `paymentId`, `signature`, `idempotencyKey`), snake_case (`order_id`, `payment_id`, `idempotency_key`), OR Razorpay native keys (`razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature`).
  ```json
  {
    "orderId": "ORDER_1796152000123_A1B2C3",
    "paymentId": "pay_P9xAbCdEf12345",
    "signature": "9ef4dffbfd84f1318f6739a3ce19f9d85851857ae648f114332d8401e0949a3d",
    "amount": 500,
    "idempotencyKey": "topup:ORDER_1796152000123_A1B2C3:pay_P9xAbCdEf12345"
  }
  ```
- **Response `data` (`200 OK`):**
  ```json
  {
    "orderId": "ORDER_1796152000123_A1B2C3",
    "order_id": "ORDER_1796152000123_A1B2C3",
    "paymentId": "pay_P9xAbCdEf12345",
    "payment_id": "pay_P9xAbCdEf12345",
    "transactionId": 1042,
    "transaction_id": 1042,
    "razorpay_order_id": "ORDER_1796152000123_A1B2C3",
    "razorpay_payment_id": "pay_P9xAbCdEf12345",
    "amount": 500,
    "bonusAmount": 50,
    "bonus_amount": 50,
    "balanceAfter": 1070,
    "new_balance": 1070,
    "status": "SUCCESS",
    "message": "Wallet recharge successful"
  }
  ```
- **Idempotency Note:** Re-submitting the same `idempotencyKey` (or same `orderId` + `paymentId`) returns the original succeeded result safely without double-crediting.

#### C3. Check Payment Order Status (Fallback Polling)
- **Endpoint:** `GET /api/v1/payments/orders/:id`
- **Auth:** `Bearer <token>`
- **Use For:** Recovering if the app crashes or loses network between gateway checkout and `/verify` (webhook `POST /api/v1/payments/webhooks/:provider` also credits the wallet server-side).
- **Response `data`:**
  ```json
  {
    "order_id": "ORDER_1796152000123_A1B2C3",
    "user_id": 41,
    "amount": 500,
    "currency": "INR",
    "bonus_amount": 50,
    "payment_gateway": "RAZORPAY",
    "gateway_order_id": "pay_P9xAbCdEf12345",
    "status": "SUCCESS",
    "created_at": "2026-12-03T10:00:00.000Z",
    "updated_at": "2026-12-03T10:01:12.000Z"
  }
  ```

#### C4. Get Payment Transaction Receipt
- **Endpoint:** `GET /api/v1/payments/transactions/:id`
- **Auth:** `Bearer <token>`
- **Response `data`:**
  ```json
  {
    "payment_transaction_id": 1042,
    "transaction_id": 1042,
    "user_id": 41,
    "gateway_order_id": "ORDER_1796152000123_A1B2C3",
    "gateway_payment_id": "pay_P9xAbCdEf12345",
    "amount": 500,
    "payment_status": "SUCCESS",
    "status": "SUCCESS",
    "payment_method": "ONLINE",
    "created_at": "2026-12-03T10:01:12.000Z"
  }
  ```

---

### Section D — Transactions, Statements & Chat History (Auth Required)

#### D1. List Wallet Transactions (Paginated & Filterable)
- **Endpoint:** `GET /api/v1/wallet/transactions`
- **Query Params:**
  - `page` (default `1`)
  - `limit` (default `20`, max `100`)
  - `type` (optional, e.g. `TOPUP`, `CREDIT`, `CONSULTATION_DEBIT`, `CHAT_DEBIT`, `BOOKING_REFUND`, `REFUND`, `ADMIN_CREDIT`, `ADMIN_DEBIT`)
  - `status` (optional, e.g. `SUCCESS`)
  - `startDate` (optional ISO date string, e.g. `2026-11-01T00:00:00.000Z`)
  - `endDate` (optional ISO date string)
- **Response `data`:**
  ```json
  {
    "wallet_id": 12,
    "total_balance": 620.0,
    "transactions": [
      {
        "transaction_id": 1045,
        "type": "CONSULTATION_DEBIT",
        "amount": 75.0,
        "status": "SUCCESS",
        "reference_no": "CONS_HOLD_sess_99_1796152500",
        "reference_type": "HOLD_CAPTURE",
        "remarks": "Final settlement for consultation sess_99",
        "balance_before": 695.0,
        "balance_after": 620.0,
        "created_at": "2026-12-03T10:20:00.000Z",
        "allocations": [
          { "account_type": "PROMOTIONAL", "amount": 50.0 },
          { "account_type": "REAL", "amount": 25.0 }
        ]
      }
    ],
    "pagination": {
      "total": 42,
      "page": 1,
      "limit": 20,
      "total_pages": 3
    }
  }
  ```

> **Credit vs. Debit UI Indicator Helper:**
> Treat transaction as **Credit (`+₹`, green)** if `type` is `TOPUP`, `CREDIT`, `REFUND`, `BOOKING_REFUND`, `CHAT_REFUND`, or `ADMIN_CREDIT` (i.e., `type.includes('CREDIT') || type.includes('REFUND') || type === 'TOPUP'`). Treat all others (`DEBIT`, `CHAT_DEBIT`, `CONSULTATION_DEBIT`, `ADMIN_DEBIT`) as **Debit (`-₹`, red)**.

#### D2. Get Single Transaction Details (with Ledger & Allocations)
- **Endpoint:** `GET /api/v1/wallet/transactions/:id`
- **Response `data`:**
  ```json
  {
    "transaction_id": 1045,
    "wallet_id": 12,
    "transaction_type": "CONSULTATION_DEBIT",
    "amount": 75.0,
    "currency": "INR",
    "status": "SUCCESS",
    "reference_no": "CONS_HOLD_sess_99_1796152500",
    "reference_type": "HOLD_CAPTURE",
    "reference_id": "hold-uuid-1",
    "remarks": "Final settlement for consultation sess_99",
    "balance_before": 695.0,
    "balance_after": 620.0,
    "created_at": "2026-12-03T10:20:00.000Z",
    "allocations": [
      { "account_type": "PROMOTIONAL", "amount": 50.0 },
      { "account_type": "REAL", "amount": 25.0 }
    ],
    "ledger_entries": [
      {
        "ledger_entry_id": "le-uuid-1",
        "account_code": "CUSTOMER_PROMO_WALLET",
        "entry_type": "DEBIT",
        "amount": 50.0,
        "currency": "INR",
        "narration": "Customer promotional wallet debited for consultation",
        "created_at": "2026-12-03T10:20:00.000Z"
      }
    ]
  }
  ```

#### D3. Get Wallet Statement Summary
- **Endpoint:** `GET /api/v1/wallet/statement?startDate=2026-11-01&endDate=2026-12-03&format=json`
- **Notes:** Defaults to last 30 days if dates are omitted.
- **Response `data`:**
  ```json
  {
    "wallet_id": 12,
    "user_id": 41,
    "currency": "INR",
    "period": {
      "from": "2026-11-03T00:00:00.000Z",
      "to": "2026-12-03T10:30:00.000Z"
    },
    "summary": {
      "opening_balance": 200.0,
      "total_credits": 1000.0,
      "total_debits": 580.0,
      "closing_balance": 620.0
    },
    "total_transactions": 14,
    "transactions": [
      {
        "transaction_id": 1042,
        "type": "TOPUP",
        "amount": 500.0,
        "reference_no": "pay_P9xAbCdEf12345",
        "remarks": "Wallet recharge via payment order ORDER_...",
        "created_at": "2026-12-03T10:01:12.000Z"
      }
    ]
  }
  ```

#### D4. Get User-Wise Chat Consultation Transaction History
- **Endpoint:** `GET /api/v1/wallet/chat-transactions?page=1&limit=10`
- **Use For:** Dedicated "Consultation / Chat Billing History" tab showing astrologer avatar, name, minute number, and rate per minute.
- **Response `data`:**
  ```json
  {
    "user_id": 41,
    "wallet_id": 12,
    "current_balance": 620.0,
    "chat_transactions": [
      {
        "transaction_id": 1045,
        "type": "CHAT_DEBIT",
        "amount": 25.0,
        "reference_no": "CHAT_SESS_55_MIN_1",
        "remarks": "Chat consultation minute 1",
        "created_at": "2026-12-03T10:18:00.000Z",
        "chat_details": {
          "chat_session_id": "sess-uuid-55",
          "minute_number": 1,
          "rate_per_minute": 25.0,
          "astrologer_id": 7,
          "astrologer_name": "Pandit Rajesh Sharma",
          "astrologer_image": "https://cdn.example.com/astro/7.jpg"
        }
      }
    ],
    "transactions": [],
    "pagination": {
      "total": 8,
      "page": 1,
      "limit": 10,
      "total_pages": 1
    }
  }
  ```

---

### Section E — Wallet Holds (Reserve / Capture / Release)

> **Note:** For standard consultations, **Section F (Consultation Billing)** automatically creates, captures, and releases holds for you. Use Section E directly if you need to display active holds in the Wallet UI or manage custom reservations.

| Action | Method & Path | Request Body | Key Response Fields |
|---|---|---|---|
| **List Holds** | `GET /api/v1/wallet/holds` | — | `{ wallet_id, held_balance, holds: WalletHold[] }` |
| **Create Hold** | `POST /api/v1/wallet/holds` | `{ amount, consultationId?, holdReference?, reason?, expiresInMinutes? }` *(default 60m, max 1440m)* | `{ hold_id, hold_reference, amount, status: "HELD", expires_at, message }` |
| **Capture Hold** | `POST /api/v1/wallet/holds/:ref/capture` | `{ actualAmount, reason? }` *(also accepts `capture_amount` / `amount`)* | `{ hold_reference, original_hold_amount, captured_amount, released_amount, status: "CAPTURED" }` |
| **Release Hold** | `POST /api/v1/wallet/holds/:ref/release` | `{ reason? }` | `{ hold_reference, released_amount, status: "RELEASED", message }` |

---

### Section F — Consultation Billing Lifecycle (Chat / Call / Video)

The Consultation Billing APIs tie together **Authoritative Astrologer Service Pricing**, **Wallet Holds**, **Astrologer Concurrency Lock**, and **Real-Time Presence (`ON_CHAT` / `ON_CALL` / `BUSY`)**.

#### F1. Start Consultation Billing
- **Endpoint:** `POST /api/v1/consultations/:id/billing/start`
- **Auth:** `Bearer <token>` (Customer)
- **Request Body:**
  ```json
  {
    "astrologerId": 7,
    "consultationType": "CHAT",
    "reserveMinutes": 5
  }
  ```
  - `consultationType`: `"CHAT"` | `"CALL"` | `"VOICE"` | `"VIDEO"` | `"OTHER"` (defaults to `"CHAT"`).
  - `reserveMinutes`: optional (defaults to `5`). Backend reserves `approvedRate * reserveMinutes` from customer's `available_balance`.
  - **Important:** Do **not** rely on sending `ratePerMinute`. The backend always resolves the approved active service/offer price from `astrologer_service_pricing` and locks it into `pricing_snapshot`.
- **Response `data` (`200 OK`):**
  ```json
  {
    "session_id": "sess_99",
    "billing_session_id": "sess_99",
    "status": "ACTIVE",
    "billing_state": "ACTIVE",
    "rate_per_minute": 20.0,
    "pricing_snapshot": {
      "serviceType": "CHAT",
      "pricingType": "OFFER",
      "basePrice": 30.0,
      "offerPrice": 20.0,
      "chargedPrice": 20.0,
      "currency": "INR",
      "pricingRequestId": "uuid-pricing-req"
    },
    "hold_reference": "CONS_HOLD_sess_99_1796152500",
    "reserved_amount": 100.0,
    "billing_started_at": "2026-12-03T10:15:00.000Z"
  }
  ```
- **Failure Safety:** If the astrologer is already busy/offline, the backend automatically releases the wallet hold before returning the error.

#### F2. Pause / Resume / Stop / Summary / Entries

| Action | Method & Path | Request Body | Response `data` Highlights |
|---|---|---|---|
| **Pause Billing** | `POST /api/v1/consultations/:id/billing/pause` | `{}` | `{ session_id, status: "PAUSED", billing_paused_at }` |
| **Resume Billing** | `POST /api/v1/consultations/:id/billing/resume` | `{}` | `{ session_id, status: "ACTIVE", total_paused_seconds }` |
| **Stop & Settle** | `POST /api/v1/consultations/:id/billing/stop` | `{ reason?: "Ended by user" }` | `{ session_id, status: "COMPLETED", billable_seconds, billable_minutes, rate_per_minute, total_charge, astrologer_earning, platform_commission, ended_at }` |
| **Live Summary** | `GET /api/v1/consultations/:id/billing` | — | `{ session_id, consultation_type, status, rate_per_minute, billable_seconds, billable_minutes, current_charge, total_charge, hold_reference, total_paused_seconds, billing_started_at, ended_at }` |
| **Billing Entries** | `GET /api/v1/consultations/:id/billing/entries` | — | `Array<{ entry_id, interval_index, interval_start_seconds, interval_end_seconds, amount, status, billed_at }>` |

---

### Section G — Booking Cancellation & Configurable Bank / Wallet Refunds

Used when a customer cancels a Pooja / Service booking and selects whether to receive the refund in their **Wallet** (`WALLET`, instant credit to `REFUND` sub-account) or **Original Bank Account** (`BANK_ACCOUNT`, processed via payment gateway).

#### G1. Check Refund Eligibility Before Showing Cancellation Modal
- **Endpoint:** `GET /api/v1/refunds/eligibility/:bookingId`
- **Auth:** `Bearer <token>` (must own the booking)
- **Use For:** Call this **before** rendering the Cancel Booking sheet so the UI knows exact `cancellationFee`, `eligibleRefundAmount`, and which refund methods (`WALLET` vs `BANK_ACCOUNT`) are enabled/disabled and why.
- **Response `data` (`200 OK`):**
  ```json
  {
    "bookingId": "b7c4f2a1-1234-4567-89ab-cdef01234567",
    "bookingNumber": "PB-2026-000142",
    "bookingStatus": "CONFIRMED",
    "paidAmount": 1500,
    "cancellationFee": 0,
    "cancellationPenaltyPercentage": 0,
    "eligibleRefundAmount": 1500,
    "hoursUntilSlot": 48,
    "cutoffHours": 24,
    "currency": "INR",
    "refundOptions": [
      {
        "method": "BANK_ACCOUNT",
        "eligible": true,
        "minimumAmount": 100,
        "maximumAmount": 25000,
        "refundAmount": 1500,
        "immediateAmount": 1500,
        "remainingAmount": 0,
        "requiresAdminReview": false,
        "isSplitRefund": false,
        "processingMode": "GATEWAY_ORIGINAL_SOURCE",
        "estimatedDays": 5,
        "message": "Refund of ₹1500.00 will be initiated to your original bank/payment source (typically 5 business days)."
      },
      {
        "method": "WALLET",
        "eligible": true,
        "minimumAmount": 1,
        "maximumAmount": 50000,
        "refundAmount": 1500,
        "immediateAmount": 1500,
        "remainingAmount": 0,
        "requiresAdminReview": false,
        "isSplitRefund": false,
        "processingMode": "INSTANT_CREDIT",
        "estimatedDays": 0,
        "message": "Refund of ₹1500.00 will be credited instantly to your DharmaDarshan Wallet."
      }
    ]
  }
  ```

#### G2. Cancel Booking & Execute Refund
- **Endpoint:** `POST /api/v1/bookings/:bookingId/cancel` *(Alias: `POST /api/v1/pooja-bookings/:bookingId/cancel`)*
- **Auth:** `Bearer <token>`
- **Request Body:**
  ```json
  {
    "cancellationReason": "Plans changed due to family travel",
    "refundMethod": "WALLET",
    "idempotencyKey": "cancel:b7c4f2a1-1234-4567-89ab-cdef01234567:attempt1"
  }
  ```
  - `cancellationReason` (or `reason`): required, 3–500 chars.
  - `refundMethod`: `"WALLET"` | `"BANK_ACCOUNT"` (required when `eligibleRefundAmount > 0`; if omitted on legacy clients, backend selects first eligible method preferring `WALLET`).
  - `idempotencyKey`: strongly recommended on every cancellation call to safely handle retries/double-taps.
- **Response `data` (`200 OK`):**
  ```json
  {
    "bookingId": "b7c4f2a1-1234-4567-89ab-cdef01234567",
    "bookingNumber": "PB-2026-000142",
    "status": "REFUNDED",
    "paidAmount": 1500,
    "cancellationFee": 0,
    "eligibleRefundAmount": 1500,
    "refundAmount": 1500,
    "processedAmount": 1500,
    "remainingAmount": 0,
    "refundStatus": "SUCCESS",
    "refund": {
      "refundId": "ref-uuid-987",
      "customerId": 41,
      "bookingId": "b7c4f2a1-1234-4567-89ab-cdef01234567",
      "bookingType": "POOJA",
      "paymentId": "pay_P9xAbCdEf12345",
      "refundMethod": "WALLET",
      "requestedAmount": 1500,
      "eligibleRefundAmount": 1500,
      "processedAmount": 1500,
      "remainingAmount": 0,
      "currency": "INR",
      "status": "SUCCESS",
      "refundReason": "Plans changed due to family travel",
      "paymentGatewayRefundId": null,
      "walletTransactionId": 1049,
      "approvedBy": null,
      "approvedAt": null,
      "processedAt": "2026-12-03T10:35:00.000Z",
      "failureReason": null,
      "rejectionReason": null,
      "retryCount": 0,
      "createdAt": "2026-12-03T10:35:00.000Z",
      "updatedAt": "2026-12-03T10:35:00.000Z"
    },
    "message": "Booking cancelled and refund credited successfully."
  }
  ```

#### G3. How Frontend MUST Render `refundOptions[]` Edge Cases
Each item in `refundOptions[]` can have one of these states — render directly from the backend flags without hardcoding limits:

| Condition from `eligibility` API | UI Behavior |
|---|---|
| `eligible === false` (e.g., `reasonCode: "BELOW_MINIMUM_REFUND_AMOUNT"` or `"EXCEEDS_MAXIMUM_REFUND_AMOUNT"` or `"REFUND_METHOD_DISABLED"`) | Disable that radio card and show `option.message` underneath (e.g., `"Minimum ₹100 required for bank refund. Choose Wallet for instant refund."`). |
| `eligible === true && requiresAdminReview === true` | Allow selection, show amber badge `"Requires Finance Approval"` and `option.message`. After submit, `refundStatus` will be `"PENDING"`. |
| `eligible === true && isSplitRefund === true` | Allow selection, show breakdown: `"₹{immediateAmount} processed now, remaining ₹{remainingAmount} settled by finance"`. After submit, `refundStatus` will be `"PARTIALLY_SUCCESS"`. |
| `eligible === true && method === "WALLET"` | Show green badge `"Instant Credit"`. After submit, refresh `GET /api/v1/wallet/balance`. |
| `eligible === true && method === "BANK_ACCOUNT"` | Show info badge `"Est. {estimatedDays} business days"`. After submit, `refundStatus` will be `"PROCESSING"` until gateway webhook completes it. |

---

### Section H — Manual Wallet Refund Tickets (Support / Dispute Refunds)

For general wallet/consultation dispute refund requests (separate from Pooja booking cancellations):

| Action | Method & Path | Body / Params | Response `data` |
|---|---|---|---|
| **Submit Refund Ticket** | `POST /api/v1/wallet/refund-requests` | `{ amount, reason (min 5 chars), transactionId?, bankDetails? }` | `{ refund_request_id, amount, reason, status: "REQUESTED", created_at, message }` |
| **List My Refund Tickets** | `GET /api/v1/wallet/refund-requests` | — | `{ refund_requests: [{ refund_request_id, transaction_id, amount, reason, status, admin_remarks, created_at, updated_at }] }` |
| **Get Ticket Detail** | `GET /api/v1/wallet/refund-requests/:id` | — | Single ticket object |
| **Cancel Pending Ticket** | `POST /api/v1/wallet/refund-requests/:id/cancel` | `{}` | `{ refund_request_id, status: "CANCELLED", message }` *(allowed only in `REQUESTED` / `UNDER_REVIEW`)* |

---

### Section I — Admin Panel Wallet & Refund APIs (Quick Reference)

> Include this section only if building the **Admin Dashboard**; customer apps do **not** call `/api/v1/admin/*`.
> Admin Refund endpoints enforce `requireRole('ADMIN', 'SUPER_ADMIN', 'FINANCE_ADMIN')`.

| Module | Method & Path | Purpose |
|---|---|---|
| **Admin Wallet** | `GET /api/v1/admin/wallets?page=1&limit=20&status=&search=` | Search customer wallets |
| **Admin Wallet** | `GET /api/v1/admin/wallets/:userId` | Overview + recent holds, credit lots & transactions |
| **Admin Wallet** | `POST /api/v1/admin/wallets/:userId/credit` | Manual credit `{ amount, accountType: "REAL"\|"PROMOTIONAL"\|"REFUND", reason, referenceNo? }` |
| **Admin Wallet** | `POST /api/v1/admin/wallets/:userId/debit` | Manual debit `{ amount, accountType?, reason, referenceNo? }` |
| **Admin Wallet** | `POST /api/v1/admin/wallets/:userId/block` | Block wallet (`{ reason? }`) |
| **Admin Wallet** | `POST /api/v1/admin/wallets/:userId/unblock` | Unblock wallet |
| **Admin Wallet** | `GET /api/v1/admin/wallet/transactions` | Global ledger transactions |
| **Admin Wallet** | `GET /api/v1/admin/wallet/refunds` | Manual wallet refund tickets |
| **Admin Wallet** | `POST /api/v1/admin/wallet/refunds/:id/approve` / `reject` | Approve (credits `REFUND` account) or reject manual ticket |
| **Admin Wallet** | `GET /api/v1/admin/wallet/reconciliation` | Payment gateway vs ledger reconciliation health |
| **Admin Wallet** | `GET /api/v1/admin/wallet/reports` | Liability breakdown (`REAL`/`PROMOTIONAL`/`REFUND`) & volume |
| **Admin Refunds** | `GET /api/v1/admin/refunds/configuration` | Active min/max limits & policy for `bankRefund` and `walletRefund` |
| **Admin Refunds** | `PUT /api/v1/admin/refunds/configuration` | Dynamically update limits & policies (persisted in DB + audit log) |
| **Admin Refunds** | `GET /api/v1/admin/refunds/configuration/history` | Configuration change audit trail |
| **Admin Refunds** | `GET /api/v1/admin/refunds/summary` | Pending/Processing/Success/Failed counts & totals |
| **Admin Refunds** | `GET /api/v1/admin/refunds?method=&status=&customerId=&bookingId=&from=&to=&page=&limit=` | Filterable booking refund queue |
| **Admin Refunds** | `GET /api/v1/admin/refunds/:refundId` | Refund details + audit logs |
| **Admin Refunds** | `POST /api/v1/admin/refunds/:refundId/approve` | Approve `PENDING` high-value refund `{ remarks? }` |
| **Admin Refunds** | `POST /api/v1/admin/refunds/:refundId/reject` | Reject refund `{ rejectionReason (min 5 chars) }` |
| **Admin Refunds** | `POST /api/v1/admin/refunds/:refundId/retry` | Retry `FAILED` gateway refund `{ fallbackToWallet?: boolean, remarks? }` |
| **Admin Refunds** | `POST /api/v1/admin/refunds/:refundId/settle` | Settle remaining balance on `PARTIALLY_SUCCESS` `{ amount?, method?, gatewayReference?, remarks? }` |

---

## 5. Real-Time Socket.IO Integration (Wallet, Refunds & Chat Billing)

### 5.1 Connection Setup
```ts
import { io, Socket } from 'socket.io-client';

export function createWalletSocket(apiBaseUrl: string, accessToken: string): Socket {
  return io(apiBaseUrl, {
    auth: { token: accessToken },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 1500
  });
}
```
When authenticated, the server automatically joins the customer socket to `user:{userId}` and `customer:{userId}`.

### 5.2 Events to Listen For & Cache Invalidation Actions

| Socket Event | Payload Shape | Required Frontend Action |
|---|---|---|
| `refund:submitted` | `RefundSocketPayload` | Show toast (`payload.message`), update booking refund badge to `PENDING`. |
| `refund:approved` | `RefundSocketPayload` | Show toast, refresh booking refund status. |
| `refund:processing` | `RefundSocketPayload` | Update bank refund tracker to `"Processing with Bank"`. |
| `refund:wallet_credited` | `RefundSocketPayload` | Show success banner & **immediately refetch `GET /api/v1/wallet/balance` and `/transactions`**. |
| `refund:bank_success` | `RefundSocketPayload` | Show success notification & mark booking `REFUNDED`. |
| `refund:partial_settlement_pending` | `RefundSocketPayload` | Show `"₹{processedAmount} refunded, ₹{remainingAmount} pending"`, refresh balance if `WALLET`. |
| `refund:failed` | `RefundSocketPayload` | Show alert with `payload.reason` and support contact option. |
| `refund:rejected` | `RefundSocketPayload` | Show alert with `payload.reason`, update refund badge to `REJECTED`. |
| `chat:session:started` | Chat session object | Refetch `GET /api/v1/wallet/balance` (to reflect new `held_balance`). |
| `chat:session:ended` | Chat session summary | Refetch `GET /api/v1/wallet/balance`, `/transactions`, and `/chat-transactions`. |

---

## 6. Error Code → Frontend UI Action Matrix

| HTTP | `error.code` | Recommended UI Action |
|---|---|---|
| `400` | `INSUFFICIENT_BALANCE` | Open **"Low Wallet Balance" Bottom Sheet** showing required amount vs `available_balance` with 1-tap **"Add Money"** CTA (pre-filled with shortfall or nearest recharge plan). |
| `400` | `INSUFFICIENT_FUNDS_FOR_HOLD` | Same as above — prompt recharge before starting consultation. |
| `400` | `AMOUNT_BELOW_MINIMUM` | Show inline validation error referencing `min_recharge_amount` from `/wallet/limits`. |
| `400` | `AMOUNT_EXCEEDS_MAXIMUM` | Show inline validation error referencing `max_recharge_amount` from `/wallet/limits`. |
| `404` | `PLAN_NOT_FOUND` | Refresh `GET /api/v1/wallet/recharge-plans` and ask user to re-select a plan. |
| `400` | `MISSING_PAYMENT_IDENTIFIERS` | Check gateway callback mapping; ensure `orderId` and `paymentId` are non-empty. |
| `400` | `BELOW_MINIMUM_REFUND_AMOUNT` | Re-fetch `GET /api/v1/refunds/eligibility/:bookingId` and guide user to choose `WALLET`. |
| `400` | `EXCEEDS_MAXIMUM_REFUND_AMOUNT` | Re-fetch eligibility; disable ineligible method and show server message. |
| `400` | `REFUND_METHOD_DISABLED` | Hide/disable the selected refund method and suggest the enabled method. |
| `409` | `BOOKING_ALREADY_FINALIZED` | Refresh booking detail screen (already cancelled/refunded). |
| `409` | `DUPLICATE_REFUND_REQUEST` | Show existing refund status instead of creating a new one. |
| `409` | `BILLING_ALREADY_ACTIVE` | Re-attach to existing session via `GET /api/v1/consultations/:id/billing`. |
| `409` | `HOLD_ALREADY_RESOLVED` | Refresh `GET /api/v1/wallet/holds` and balance. |
| `401` | `UNAUTHORIZED` / `TOKEN_EXPIRED` | Refresh JWT access token and retry once; otherwise sign out. |
| `422` / `400` | `VALIDATION_ERROR` | Map `errors[].field` and `errors[].message` directly onto form fields. |

---

## 7. Recommended Frontend Screens & Integration Checklist

1. **Wallet Home Screen**
   - Fetch in parallel on mount: `GET /api/v1/wallet` + `GET /api/v1/wallet/transactions?page=1&limit=20`.
   - Display `available_balance` prominently, `held_balance` pill if `> 0`, and expandable breakdown of `REAL`, `PROMOTIONAL`, and `REFUND` balances.
   - Link `"Expiring Credits"` banner when `active_credit_lots_count > 0` → `GET /api/v1/wallet/credit-lots`.
2. **Add Money / Recharge Screen**
   - Fetch in parallel: `GET /api/v1/wallet/recharge-plans` + `GET /api/v1/wallet/limits`.
   - Render selectable plan cards (highlight `is_popular`, show `"Pay ₹{recharge_amount} • Get ₹{talktime_value}"`) plus custom amount input validated against `min_recharge_amount` / `max_recharge_amount`.
   - On Pay: `POST /api/v1/payments/orders` → open Gateway SDK (for Razorpay, pass `amount: order.amount * 100`, `order_id: order.gatewayOrderId`) → on gateway success, call `POST /api/v1/payments/verify` with stable `idempotencyKey` → invalidate Wallet Balance & Transactions cache.
   - On network drop during `/verify`: poll `GET /api/v1/payments/orders/:orderId` or allow user to tap `"Verify Payment"` retrying with the exact same `idempotencyKey`.
3. **Transaction History & Receipt Modal**
   - Tabs: **All Transactions** (`GET /api/v1/wallet/transactions`), **Consultations** (`GET /api/v1/wallet/chat-transactions`), **Refund Tickets** (`GET /api/v1/wallet/refund-requests`).
   - Tap any row → `GET /api/v1/wallet/transactions/:id` to display `allocations[]` (how much came from Promo vs Refund vs Real) and `reference_no`.
   - Download / View Statement → `GET /api/v1/wallet/statement?startDate=...&endDate=...&format=json`.
4. **Pre-Consultation Balance Gate & Live Billing**
   - Before starting Chat/Call/Video: check `GET /api/v1/wallet/balance` against `5 * astrologerApprovedRate`. If `available_balance` is too low, prompt quick recharge first.
   - Start session via `POST /api/v1/consultations/:id/billing/start` → store `pricing_snapshot.chargedPrice` & `billing_started_at` to drive live timer/cost indicator.
   - On session end: call `POST /api/v1/consultations/:id/billing/stop` → display settlement summary (`billable_minutes`, `total_charge`) → refresh `GET /api/v1/wallet/balance`.
5. **Booking Cancellation & Refund Selector Sheet**
   - Step 1: Call `GET /api/v1/refunds/eligibility/:bookingId`.
   - Step 2: Render `paidAmount`, `cancellationFee`, `eligibleRefundAmount`, and the two radio cards (`WALLET` and `BANK_ACCOUNT`) driven purely by `refundOptions[]`.
   - Step 3: On Confirm Cancel, generate a UUID `idempotencyKey` once when opening the modal (or per submission attempt) and call `POST /api/v1/bookings/:bookingId/cancel`.
   - Step 4: If `refundMethod === "WALLET"` and `refundStatus === "SUCCESS"` (or `"PARTIALLY_SUCCESS"`), immediately invalidate wallet balance & transaction queries.
   - Step 5: Listen to `refund:*` Socket.IO events for live status updates (especially for `BANK_ACCOUNT` and `PENDING` admin-approved refunds).
