# AI DEVELOPMENT PROMPT
# CONFIGURABLE BANK AND WALLET REFUND MANAGEMENT SYSTEM
# MINIMUM / MAXIMUM REFUND LIMITS WITH ADMIN CONFIGURATION

## 1. PROJECT BACKGROUND

We are developing an Astrology Consultation Platform similar to Astrotalk.

Existing backend project:
faith_tech_webapi

Technology:
- Node.js
- TypeScript
- Express.js
- PostgreSQL
- Prisma ORM
- JWT Authentication
- AWS Ubuntu EC2
- PM2
- Nginx

Existing backend modules:
- Authentication
- Users
- Astrologers
- Availability
- Consultations
- Chat
- Wallet
- Payments
- Reviews
- Notifications

Frontend applications:
1. Astrologer App: Google AI Studio
2. Customer App: Google Antigravity
3. Admin Panel: Admin interface

## 2. MAIN OBJECTIVE

Enhance the existing Wallet and Refund APIs with a configurable refund management system.

The system must support two refund methods:

1. BANK_ACCOUNT
2. WALLET

Whenever a customer cancels a service or booking, the backend must:

- Calculate the customer's eligible refund amount.
- Check configured minimum and maximum refund limits.
- Display eligible refund methods.
- Allow the customer to select an eligible refund method.
- Process the refund through the selected method.
- Maintain complete refund history.
- Prevent duplicate refunds.
- Notify the customer about refund status.

Admin must be able to configure minimum and maximum refund amounts independently for bank and wallet refunds.

All configurations must be dynamic and stored in PostgreSQL.

Do not hardcode refund limits in backend code.

## 3. REFUND CONFIGURATION MANAGEMENT

Create an admin-configurable refund policy.

Support separate settings for:

### BANK ACCOUNT REFUND

- Minimum bank refund amount.
- Maximum bank refund amount.
- Bank refund enabled/disabled.
- Bank refund processing mode.
- Bank refund processing time configuration, if required.

### WALLET REFUND

- Minimum wallet refund amount.
- Maximum wallet refund amount.
- Wallet refund enabled/disabled.
- Wallet refund processing mode.

Example configuration:

{
  "bankRefund": {
    "enabled": true,
    "minimumAmount": 100,
    "maximumAmount": 10000,
    "currency": "INR"
  },
  "walletRefund": {
    "enabled": true,
    "minimumAmount": 10,
    "maximumAmount": 20000,
    "currency": "INR"
  }
}

The above values are examples only.

Admins must be able to modify these values without redeploying the backend.

## 4. ADMIN REFUND CONFIGURATION APIs

Implement the following endpoints.

### API 1: Get Refund Configuration

GET /api/v1/admin/refunds/configuration

Return:

{
  "success": true,
  "data": {
    "bankRefund": {
      "enabled": true,
      "minimumAmount": 100,
      "maximumAmount": 10000,
      "currency": "INR"
    },
    "walletRefund": {
      "enabled": true,
      "minimumAmount": 10,
      "maximumAmount": 20000,
      "currency": "INR"
    }
  }
}

### API 2: Update Refund Configuration

PUT /api/v1/admin/refunds/configuration

Request:

{
  "bankRefund": {
    "enabled": true,
    "minimumAmount": 100,
    "maximumAmount": 10000
  },
  "walletRefund": {
    "enabled": true,
    "minimumAmount": 10,
    "maximumAmount": 20000
  },
  "remarks": "Updated refund policy"
}

Validations:

- Minimum amount must be greater than or equal to zero.
- Maximum amount must be greater than minimum amount, where applicable.
- Reject negative values.
- Validate currency.
- Validate decimal precision.
- Only authorized admins can update configuration.
- Maintain configuration history.
- Record admin ID and update timestamp.

All configuration changes must be audited.

### API 3: Refund Configuration History

GET /api/v1/admin/refunds/configuration/history

Return previous configurations, changed values, admin details, timestamps and remarks.

## 5. CUSTOMER REFUND ELIGIBILITY API

Implement:

GET /api/v1/refunds/eligibility/:bookingId

Purpose:

Calculate and return refund eligibility when a customer cancels a service.

The API must:

1. Validate customer authentication.
2. Verify booking ownership.
3. Fetch booking and payment details.
4. Fetch applicable cancellation policy.
5. Calculate eligible refund amount.
6. Fetch current refund configuration.
7. Evaluate bank refund eligibility.
8. Evaluate wallet refund eligibility.
9. Return eligible refund methods.
10. Return applicable restrictions and messages.

Example response:

{
  "success": true,
  "data": {
    "bookingId": "BOOKING_UUID",
    "paidAmount": 1000,
    "eligibleRefundAmount": 500,
    "currency": "INR",
    "refundOptions": [
      {
        "method": "BANK_ACCOUNT",
        "eligible": true,
        "minimumAmount": 100,
        "maximumAmount": 10000,
        "refundAmount": 500
      },
      {
        "method": "WALLET",
        "eligible": true,
        "minimumAmount": 10,
        "maximumAmount": 20000,
        "refundAmount": 500
      }
    ]
  }
}

If a method is not eligible, return:

{
  "method": "BANK_ACCOUNT",
  "eligible": false,
  "reasonCode": "BELOW_MINIMUM_REFUND_AMOUNT",
  "message": "Refund amount is below the minimum bank refund limit."
}

Do not expose internal admin configuration unnecessarily.

## 6. CUSTOMER CANCELLATION AND REFUND API

Enhance the existing cancellation API.

If an existing cancellation endpoint is available, reuse it instead of creating duplicate functionality.

Suggested endpoint:

POST /api/v1/bookings/:bookingId/cancel

Request:

{
  "cancellationReason": "Personal reason",
  "refundMethod": "WALLET"
}

Backend workflow:

1. Authenticate customer.
2. Verify booking ownership.
3. Verify booking cancellation eligibility.
4. Calculate eligible refund amount using existing cancellation rules.
5. Fetch current refund configuration.
6. Validate selected refund method.
7. Verify minimum refund amount.
8. Verify maximum refund amount.
9. Validate payment and booking status.
10. Lock booking and payment records inside a database transaction.
11. Create refund request.
12. Prevent duplicate cancellation or refund.
13. Process the refund using selected method.
14. Update refund status.
15. Update booking status.
16. Send notification.
17. Return refund information.

Never trust refund amount supplied by frontend.

Always calculate refund amount on the backend.

## 7. REFUND LIMIT VALIDATION RULES

Implement the following business rules.

### Bank Refund

If:

eligibleRefundAmount < bankMinimumAmount

Then:
- Bank refund is not eligible.
- Return BELOW_MINIMUM_REFUND_AMOUNT.
- Allow wallet refund if wallet limits permit.

If:

eligibleRefundAmount is within the bank minimum and maximum

Then:
- Bank refund is eligible.

If:

eligibleRefundAmount > bankMaximumAmount

Then:
- Do not silently reduce the customer's refund.
- Do not silently discard excess amount.
- Use an explicitly configured split or pending settlement policy.

Recommended configurable policies:

- REJECT_BANK_METHOD
- SPLIT_REFUND
- ADMIN_REVIEW

Default policy should be ADMIN_REVIEW until the business explicitly approves an automated split policy.

### Wallet Refund

If:

eligibleRefundAmount < walletMinimumAmount

Then:
- Wallet refund is not eligible.
- Return BELOW_MINIMUM_REFUND_AMOUNT.

If:

eligibleRefundAmount is within the wallet minimum and maximum

Then:
- Wallet refund is eligible.

If:

eligibleRefundAmount > walletMaximumAmount

Then:
- Apply the configured maximum handling policy.
- Never credit only the maximum and lose the remaining entitlement.
- Use split credit or ADMIN_REVIEW according to configuration.

### Important

The configured minimum and maximum must not change the customer's legitimate refund entitlement.

They control which refund method can be used and how the refund is processed.

## 8. WALLET REFUND IMPLEMENTATION

Integrate with the existing wallet module.

When refund method is WALLET:

- Credit the eligible refund amount to customer wallet.
- Create a wallet credit ledger transaction.
- Reference the original booking.
- Reference the original payment.
- Reference the refund request.
- Record refund reason.
- Update wallet balance transactionally.

Example:

Customer paid: ₹1,000
Eligible refund: ₹500
Refund method: WALLET

Wallet credit: ₹500

Transaction type:

BOOKING_REFUND

The wallet transaction must be idempotent.

Do not update wallet balance without a corresponding ledger entry.

Prevent:
- Duplicate credits.
- Duplicate refund requests.
- Refunds for unpaid bookings.
- Refunds exceeding eligible amounts.

## 9. BANK ACCOUNT REFUND IMPLEMENTATION

Integrate with the existing payment gateway.

Support refunds through the original payment source wherever supported by the payment provider.

Workflow:

1. Verify original payment transaction.
2. Verify bank refund eligibility.
3. Create refund request.
4. Submit refund to payment gateway.
5. Save payment gateway refund ID.
6. Mark status as PROCESSING.
7. Process gateway webhook.
8. Update status to SUCCESS or FAILED.
9. Notify customer.

If bank refund fails:
- Do not mark refund successful.
- Preserve refund entitlement.
- Allow retry or authorized wallet refund according to business rules.
- Prevent duplicate gateway refunds.

If the payment gateway does not support a direct refund to the original source, use a separately authorized bank payout workflow.

Do not collect or store full bank account details unnecessarily.

## 10. ADMIN REFUND MANAGEMENT APIs

Implement:

GET /api/v1/admin/refunds

GET /api/v1/admin/refunds/:refundId

GET /api/v1/admin/refunds/summary

POST /api/v1/admin/refunds/:refundId/approve

POST /api/v1/admin/refunds/:refundId/reject

POST /api/v1/admin/refunds/:refundId/retry

POST /api/v1/admin/refunds/:refundId/settle

Admin should be able to:

- View all refunds.
- Filter by BANK_ACCOUNT and WALLET.
- Filter by PENDING, PROCESSING, SUCCESS, FAILED and REJECTED.
- View booking and payment details.
- View refund amount.
- View refund calculation.
- View refund eligibility.
- Approve refunds requiring manual review.
- Reject requests with mandatory reasons.
- Retry failed bank refunds safely.
- Monitor pending refunds.
- View refund history.

Only authorized admin roles should have these permissions.

## 11. DATABASE DESIGN - PRISMA

Inspect the existing schema.prisma before modifying anything.

Reuse existing refund, wallet, payment and booking models wherever possible.

If equivalent models do not exist, add the following.

### RefundConfiguration

Fields:
- id
- bankRefundEnabled
- bankMinimumAmount
- bankMaximumAmount
- walletRefundEnabled
- walletMinimumAmount
- walletMaximumAmount
- bankMaximumPolicy
- walletMaximumPolicy
- currency
- updatedBy
- createdAt
- updatedAt

### RefundConfigurationHistory

Fields:
- id
- configurationId
- previousConfiguration
- newConfiguration
- changedBy
- remarks
- createdAt

### RefundRequest

Fields:
- id
- customerId
- bookingId
- paymentId
- refundMethod
- requestedAmount
- eligibleRefundAmount
- processedAmount
- remainingAmount
- currency
- status
- refundReason
- paymentGatewayRefundId
- approvedBy
- approvedAt
- processedAt
- failureReason
- idempotencyKey
- createdAt
- updatedAt

Use appropriate enums:

RefundMethod:
- BANK_ACCOUNT
- WALLET

RefundStatus:
- PENDING
- PROCESSING
- SUCCESS
- PARTIALLY_SUCCESS
- FAILED
- REJECTED
- CANCELLED

RefundMaximumPolicy:
- REJECT_METHOD
- SPLIT_REFUND
- ADMIN_REVIEW

Adapt all models to the existing database structure.

Use Decimal or integer minor units for monetary values.

Add indexes, relations and unique constraints.

Maintain complete refund history.

## 12. REFUND CALCULATION ENGINE

Create a centralized RefundCalculationService.

The service must calculate:

- Original payment amount.
- Applicable cancellation charges.
- Cancellation penalty.
- Eligible refund amount.
- Refund method eligibility.
- Applicable minimum amount.
- Applicable maximum amount.
- Refund split, if enabled.
- Remaining refund entitlement.

Do not duplicate refund calculations in multiple controllers.

Use the existing cancellation policy wherever available.

Do not invent or override cancellation rules without inspecting existing code.

## 13. REFUND STATUS AND NOTIFICATIONS

Implement the following statuses:

PENDING:
Refund request created.

PROCESSING:
Bank refund submitted or refund processing started.

SUCCESS:
Refund successfully credited or confirmed.

PARTIALLY_SUCCESS:
Part of the refund has been completed and a balance remains payable.

FAILED:
Refund failed.

REJECTED:
Authorized admin rejected the refund request.

CANCELLED:
Refund request cancelled according to business rules.

Notify customers when:
- Refund request is submitted.
- Refund is approved.
- Refund is processing.
- Wallet refund is credited.
- Bank refund is successful.
- Refund fails.
- Refund is rejected.
- Remaining refund is awaiting settlement.

Use the existing notification module.

## 14. AUDIT AND FINANCIAL CONTROLS

Maintain:
- Refund configuration history.
- Refund calculation details.
- Refund method.
- Original payment reference.
- Booking reference.
- Wallet ledger reference.
- Payment gateway reference.
- Admin approval information.
- Processing timestamps.
- Failure reasons.
- Retry history.

Use database transactions for wallet credit and internal state changes.

Use idempotency keys for refund processing.

Never process a refund twice because of duplicate API requests or gateway webhook retries.

Never allow total successful refunds to exceed the eligible refund entitlement.

## 15. TESTING REQUIREMENTS

Write unit and integration tests for:

1. Bank refund below minimum.
2. Bank refund exactly at minimum.
3. Bank refund within allowed range.
4. Bank refund exactly at maximum.
5. Bank refund above maximum.
6. Wallet refund below minimum.
7. Wallet refund within allowed range.
8. Wallet refund above maximum.
9. Bank refund disabled.
10. Wallet refund disabled.
11. Both refund methods disabled.
12. Customer cancellation with wallet refund.
13. Customer cancellation with bank refund.
14. Payment gateway refund success.
15. Payment gateway refund failure.
16. Duplicate refund request.
17. Duplicate webhook.
18. Partial refund.
19. Admin configuration update.
20. Unauthorized admin access.
21. Concurrent cancellation attempts.
22. Refund amount exceeds eligible entitlement.
23. Existing wallet balance remains correct.
24. Existing payment and cancellation functionality remains operational.

## 16. IMPLEMENTATION SAFETY

Before development:

1. Inspect existing PostgreSQL schema.
2. Inspect Prisma models.
3. Inspect wallet APIs.
4. Inspect payment gateway integration.
5. Inspect booking cancellation APIs.
6. Inspect existing refund functionality.
7. Inspect admin authorization.
8. Prepare an implementation plan.

Do not:
- Reset database.
- Delete tables.
- Delete existing records.
- Replace existing wallet functionality.
- Break payment gateway integration.
- Create duplicate refund APIs.
- Change historical wallet transactions.

Use additive and backward-compatible migrations.

Review generated SQL before execution.

## 17. EXPECTED DELIVERABLES

Implement actual working code:

1. Refund configuration database models.
2. Admin refund configuration APIs.
3. Refund configuration history.
4. Customer refund eligibility API.
5. Enhanced booking cancellation API.
6. Wallet refund processing.
7. Bank refund processing.
8. Refund calculation service.
9. Admin refund management APIs.
10. Payment gateway webhook integration.
11. Refund notifications.
12. Idempotency and concurrency protection.
13. Swagger documentation.
14. Postman collection.
15. Unit and integration tests.
16. AWS Ubuntu deployment instructions.

## 18. DEVELOPMENT EXECUTION PLAN

STAGE 1:
Inspect existing wallet, payment, booking and refund modules.

STAGE 2:
Prepare refund configuration and calculation architecture.

STAGE 3:
Prepare safe Prisma schema changes.

STAGE 4:
Implement admin configuration APIs.

STAGE 5:
Implement customer refund eligibility API.

STAGE 6:
Implement wallet refund integration.

STAGE 7:
Implement bank refund integration.

STAGE 8:
Implement admin refund management.

STAGE 9:
Implement notifications and audit history.

STAGE 10:
Execute tests and regression checks.

STAGE 11:
Provide safe deployment instructions.

Do not skip stages.

## FINAL ACCEPTANCE CRITERIA

The implementation is complete only when:

- Admin can configure minimum and maximum bank refund amounts.
- Admin can configure minimum and maximum wallet refund amounts.
- Configuration changes apply dynamically.
- Customer sees only eligible refund options.
- Cancellation refund is calculated by backend.
- Wallet refunds are credited correctly.
- Bank refunds are processed through the payment gateway.
- Maximum limits never silently discard refund entitlement.
- Duplicate refunds are prevented.
- Refund history is maintained.
- Existing wallet, payment and cancellation functionality remains intact.
- All tests pass.

Implement production-ready code in the existing project, not just sample code or pseudocode.