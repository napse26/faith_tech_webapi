# AI DEVELOPMENT PROMPT
# ASTROLOGER SERVICE PRICE & OFFER MANAGEMENT WITH MAKER-CHECKER ADMIN APPROVAL

## 1. PROJECT BACKGROUND

We are developing an Astrology Consultation Platform similar to Astrotalk.

Existing backend project:
faith_tech_webapi

Technology stack:
- Node.js
- TypeScript
- Express.js
- PostgreSQL
- Prisma ORM
- JWT Authentication
- AWS Ubuntu EC2
- PM2
- Nginx

Existing modules:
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
3. Admin Panel: Existing or newly developed admin interface

## 2. BUSINESS OBJECTIVE

Develop and enhance the Astrologer Service Pricing Management APIs.

Astrologers must be able to propose or update their service-wise offer prices.

However, any new or modified offer price must go through a Maker-Checker approval workflow.

Maker:
Astrologer who submits the proposed price.

Checker:
Authorized admin who reviews and approves or rejects the proposed price.

IMPORTANT BUSINESS RULE:

An astrologer's proposed price must never become active automatically.

Only an admin-approved price can become visible as the active offer price in the customer application.

Until approval:
- Existing approved pricing remains active.
- Pending proposed pricing is visible only to the astrologer and authorized admins.
- Customer app must not display pending prices.
- Wallet must continue deducting the existing approved active price.

After approval:
- Customer app displays original price and approved offer price.
- Consultation charging uses the approved offer price.
- Wallet deduction must always use the active approved offer price.
- Discount amount and percentage must be calculated correctly.

## 3. SERVICE-WISE PRICING

Support independent pricing for each astrologer service.

Initially support:

1. CHAT
2. VOICE_CALL
3. VIDEO_CALL
4. LIVE_CONSULTATION
5. OTHER_SUPPORTED_SERVICES

Do not hardcode the services if an existing service master or configuration table already exists.

Each service must have its own:
- Base price
- Offer price
- Discount amount
- Discount percentage
- Pricing approval status
- Effective date
- Active/inactive status

Example:

Astrologer ID: ASTRO123

CHAT:
Base price: ₹100/min
Proposed offer price: ₹80/min

VOICE_CALL:
Base price: ₹150/min
Proposed offer price: ₹120/min

VIDEO_CALL:
Base price: ₹200/min
Proposed offer price: ₹180/min

Each service must be independently submitted, approved, rejected and activated.

Approval of CHAT pricing must not automatically approve VOICE_CALL or VIDEO_CALL pricing.

## 4. ASTROLOGER APIs

Develop the following endpoints.

### API 1: Get Current Service Pricing

GET /api/v1/astrologer/pricing

Purpose:
Fetch the astrologer's current approved pricing for all services.

Response should contain:

{
  "success": true,
  "data": [
    {
      "serviceType": "CHAT",
      "basePrice": 100,
      "offerPrice": 80,
      "discountAmount": 20,
      "discountPercentage": 20,
      "currency": "INR",
      "approvalStatus": "APPROVED",
      "isActive": true
    }
  ]
}

### API 2: Submit New Offer Price

POST /api/v1/astrologer/pricing/submit

Request:

{
  "serviceType": "CHAT",
  "proposedOfferPrice": 80,
  "reason": "Special promotional offer"
}

Functionality:

1. Authenticate astrologer using JWT.
2. Identify astrologer from authenticated user context.
3. Validate service type.
4. Fetch existing approved base price.
5. Validate proposed offer price.
6. Calculate discount amount.
7. Calculate discount percentage.
8. Create a pricing approval request.
9. Set approval status to PENDING.
10. Notify admin.
11. Return submission reference ID.

Important:
Do not modify existing active pricing during submission.

### API 3: Update Existing Offer Price

PUT /api/v1/astrologer/pricing/:serviceType

Purpose:
Allow astrologer to propose a new offer price for an existing service.

Request:

{
  "proposedOfferPrice": 75,
  "reason": "Updated promotional pricing"
}

Every changed price must go through admin approval.

Do not update active customer-facing pricing directly.

### API 4: Get My Pricing Requests

GET /api/v1/astrologer/pricing/requests

Support filters:
- PENDING
- APPROVED
- REJECTED
- CANCELLED

Return submission date, requested price, previous approved price, admin remarks and approval date.

### API 5: Get Pricing Request Details

GET /api/v1/astrologer/pricing/requests/:requestId

Allow astrologers to view only their own requests.

### API 6: Cancel Pending Pricing Request

POST /api/v1/astrologer/pricing/requests/:requestId/cancel

Rules:
- Only PENDING requests can be cancelled.
- Approved or rejected requests cannot be cancelled.
- Record cancellation history.
- Existing approved pricing remains unchanged.

## 5. ADMIN MAKER-CHECKER APIs

Implement secure admin approval endpoints.

### API 1: Get Pending Pricing Requests

GET /api/v1/admin/pricing/requests

Support filters:
- PENDING
- APPROVED
- REJECTED
- Astrologer ID
- Service type
- Submission date range

Support pagination and sorting.

Return:
- Astrologer details.
- Service type.
- Existing base price.
- Existing approved offer price.
- Proposed offer price.
- Discount amount.
- Discount percentage.
- Submission reason.
- Submission date.
- Approval status.

### API 2: Get Pricing Request Details

GET /api/v1/admin/pricing/requests/:requestId

Display full pricing history and request information.

### API 3: Approve Pricing Request

POST /api/v1/admin/pricing/requests/:requestId/approve

Request:

{
  "remarks": "Approved after verification",
  "effectiveFrom": null,
  "effectiveUntil": null
}

Functionality:

1. Verify admin authentication.
2. Verify admin has pricing approval permission.
3. Fetch pending request.
4. Verify request is still PENDING.
5. Verify the request has not expired or been superseded.
6. Verify the price remains valid against current service pricing rules.
7. Activate the approved offer price.
8. Mark approval request as APPROVED.
9. Record checker admin ID.
10. Record approval timestamp.
11. Save admin remarks.
12. Write pricing history.
13. Notify astrologer.
14. Publish customer-facing price update event.

All operations must execute inside a database transaction.

### API 4: Reject Pricing Request

POST /api/v1/admin/pricing/requests/:requestId/reject

Request:

{
  "rejectionReason": "Offer price is below the permitted minimum"
}

Functionality:

- Verify pending request.
- Require rejection reason.
- Mark request REJECTED.
- Save checker admin ID.
- Save rejection timestamp.
- Save rejection reason.
- Notify astrologer.
- Keep previous approved pricing active.
- Maintain audit history.

### API 5: Pricing Approval History

GET /api/v1/admin/pricing/history

Filters:
- Astrologer ID.
- Service type.
- Admin ID.
- Approval status.
- Date range.

### API 6: Admin Pricing Overview

GET /api/v1/admin/pricing/overview

Return:
- Total pricing requests.
- Pending requests.
- Approved requests.
- Rejected requests.
- Total active offers.
- Service-wise pricing statistics.

## 6. MAKER-CHECKER SECURITY RULES

Implement strict maker-checker controls.

1. Astrologer is the maker.
2. Admin is the checker.
3. Astrologers cannot approve their own price requests.
4. Customers cannot access pending pricing requests.
5. Only authorized admin roles can approve or reject.
6. A request can be approved or rejected only once.
7. Concurrent approval attempts must not activate duplicate pricing changes.
8. Every approval and rejection must be audited.
9. Admin remarks must be preserved.
10. All price changes must maintain complete historical records.

If an admin submits a price request on behalf of an astrologer, the maker and checker must be different authorized users.

If the existing system supports separate admin roles, use the existing role and permission system.

## 7. DATABASE DESIGN - PRISMA

Inspect the existing Prisma schema first.

Reuse existing astrologer, service and pricing models wherever possible.

If the following functionality does not exist, implement additive schema changes.

### Model: AstrologerServicePricing

Fields:

- id: UUID
- astrologerId: UUID
- serviceId or serviceType
- basePrice: Decimal
- offerPrice: Decimal?
- currency: String
- isActive: Boolean
- effectiveFrom: DateTime?
- effectiveUntil: DateTime?
- createdAt: DateTime
- updatedAt: DateTime

Unique constraint:
astrologerId + serviceId/serviceType

This model represents the currently approved customer-facing pricing.

### Model: AstrologerPricingRequest

Fields:

- id: UUID
- astrologerId: UUID
- serviceId or serviceType
- currentBasePrice: Decimal
- currentOfferPrice: Decimal?
- proposedOfferPrice: Decimal
- discountAmount: Decimal
- discountPercentage: Decimal
- reason: String?
- status: PricingApprovalStatus
- makerUserId: UUID
- checkerUserId: UUID?
- submittedAt: DateTime
- approvedAt: DateTime?
- rejectedAt: DateTime?
- effectiveFrom: DateTime?
- effectiveUntil: DateTime?
- adminRemarks: String?
- rejectionReason: String?
- createdAt: DateTime
- updatedAt: DateTime

### Model: AstrologerPricingHistory

Fields:

- id: UUID
- astrologerId: UUID
- serviceId or serviceType
- oldBasePrice: Decimal?
- newBasePrice: Decimal?
- oldOfferPrice: Decimal?
- newOfferPrice: Decimal?
- requestId: UUID?
- changedByUserId: UUID
- action: String
- remarks: String?
- createdAt: DateTime

Use suitable relations, indexes, Decimal precision and foreign keys.

Avoid floating-point calculations for financial amounts.

Use Prisma Decimal or integer minor currency units.

Adapt the model structure to the existing project.

## 8. CUSTOMER APP PRICING RESPONSE

Enhance existing customer astrologer listing and detail APIs.

Example:

GET /api/v1/astrologers

GET /api/v1/astrologers/:id

GET /api/v1/astrologers/:id/services

For every service return:

{
  "serviceType": "CHAT",
  "currency": "INR",
  "basePrice": 100,
  "offerPrice": 80,
  "discountAmount": 20,
  "discountPercentage": 20,
  "isOfferActive": true,
  "displayPrice": 80
}

Customer UI requirement:

Show:
- Original price with strikethrough.
- Offer price prominently.
- Discount percentage.
- Price unit, such as per minute.

Example:

CHAT
₹100/min -> ₹80/min
20% OFF

CALL
₹150/min -> ₹120/min
20% OFF

If there is no active approved offer:

- Display normal price.
- Do not display pending proposed prices.
- Do not display rejected proposed prices.
- Do not calculate discount from an unapproved request.

Only currently approved and effective pricing may be returned.

## 9. WALLET AND CONSULTATION CHARGING INTEGRATION

This is the most critical financial requirement.

Integrate approved service pricing with the existing Wallet and Consultation modules.

Business rule:

ALWAYS DEDUCT THE APPROVED OFFER PRICE WHEN AN ACTIVE OFFER EXISTS.

Example:

CHAT:
Base price = ₹100 per minute
Approved offer price = ₹80 per minute

Customer starts a 5-minute consultation.

Wallet deduction:

5 x ₹80 = ₹400

NOT:

5 x ₹100 = ₹500

If there is no active approved offer, use the regular approved base price.

The backend must never trust price values received from frontend applications.

At booking or consultation start:

1. Fetch current approved service pricing.
2. Determine applicable offer.
3. Store the applicable price in the consultation pricing snapshot.
4. Store base price.
5. Store approved offer price.
6. Store actual charged rate.
7. Store currency.
8. Store pricing request/version reference where available.
9. Calculate total consultation charges using the applicable rate.
10. Deduct from wallet using existing wallet transaction logic.

Use the existing wallet ledger and idempotency mechanisms.

Do not modify existing wallet balances directly without creating the corresponding ledger transaction.

### Pricing Snapshot

Each consultation must preserve the price that was applicable when the booking was accepted or the consultation pricing was locked, according to the existing booking lifecycle.

Example:

{
  "basePrice": 100,
  "offerPrice": 80,
  "chargedPrice": 80,
  "currency": "INR",
  "pricingType": "APPROVED_OFFER"
}

Important:
If an admin approves a new offer price during an already active consultation, do not change the rate of that ongoing consultation.

New pricing must apply only to eligible new bookings or consultations according to the defined effective date and pricing-lock policy.

Refunds and cancellation calculations must use the actual transaction and consultation pricing snapshot, not today's current price.

## 10. OFFER PRICE VALIDATION

Implement business validations.

- Offer price must be greater than zero.
- Offer price must not exceed the applicable base price if the business requires offers to be discounts.
- Discount amount must be calculated by backend.
- Discount percentage must be calculated by backend.
- Reject invalid numeric values.
- Reject negative prices.
- Reject excessive decimal precision.
- Validate minimum permitted service price if configured.
- Validate maximum discount percentage if configured.
- Do not accept discount percentage directly from frontend as an authoritative value.

Use Decimal arithmetic.

Example:

Base Price = 100
Offer Price = 80
Discount Amount = 20
Discount Percentage = 20%

Formula:

Discount Amount = Base Price - Offer Price

Discount Percentage = (Discount Amount / Base Price) x 100

## 11. REQUEST VERSIONING AND CONCURRENT APPROVAL

Prevent race conditions.

Example:

1. Astrologer submits offer price ₹80.
2. Request A becomes PENDING.
3. Astrologer submits a revised offer price ₹75.
4. Request B is created.
5. Request A must be marked SUPERSEDED or otherwise made ineligible for approval according to the defined policy.
6. Only the latest eligible pending request may be approved.

Implement transaction-safe approval using:
- PostgreSQL transactions.
- Conditional status updates.
- Appropriate row-level locking.
- Unique constraints where suitable.

An approval request must never overwrite a newer approved price accidentally.

Do not allow duplicate approval or rejection.

## 12. SOCKET.IO REAL-TIME NOTIFICATIONS

If Socket.IO already exists in the backend, reuse it.

Otherwise integrate with the existing real-time architecture.

Implement events:

astrologer:pricing:submitted

astrologer:pricing:approved

astrologer:pricing:rejected

customer:pricing:updated

admin:pricing:request:created

When admin approves a price:

1. Commit the pricing transaction.
2. Update the active approved price.
3. Publish customer pricing update event.
4. Notify the astrologer.

When a price is rejected:

1. Keep old active pricing.
2. Notify astrologer with rejection reason.
3. Do not publish a customer price update.

Do not broadcast unapproved price details to customer rooms.

Use the existing notification module if available.

## 13. AUDIT AND REPORTING

Maintain complete pricing history.

Admin should be able to see:

- Astrologer name.
- Service name.
- Previous base price.
- Previous offer price.
- Proposed offer price.
- Discount percentage.
- Request date.
- Maker details.
- Checker details.
- Approval/rejection date.
- Approval remarks.
- Rejection reason.
- Effective date.

Audit records must not be editable by ordinary astrologers or customers.

## 14. API RESPONSE STANDARDIZATION

Follow the existing backend response format.

Successful example:

{
  "success": true,
  "message": "Pricing request submitted successfully",
  "data": {
    "requestId": "UUID",
    "serviceType": "CHAT",
    "status": "PENDING"
  }
}

Error example:

{
  "success": false,
  "message": "An active pricing request already exists",
  "error": {
    "code": "PRICING_REQUEST_PENDING"
  }
}

Use appropriate HTTP status codes.

## 15. TESTING REQUIREMENTS

Write unit and integration tests.

Test:

1. Astrologer submits a new offer price.
2. Astrologer updates an existing offer price.
3. Pending request does not change active pricing.
4. Admin approves a pricing request.
5. Customer sees approved offer price.
6. Admin rejects a pricing request.
7. Customer continues seeing old approved price after rejection.
8. Astrologer cannot approve their own request.
9. Customer cannot view pending price.
10. Unauthorized admin cannot approve.
11. Duplicate approval is rejected.
12. Concurrent approval attempts are handled safely.
13. Multiple services maintain independent pricing.
14. Wallet deducts offer price rather than base price.
15. Wallet uses regular price when no approved offer exists.
16. Existing consultation retains its locked pricing.
17. Refund uses the original transaction amount.
18. Effective date is respected.
19. Expired offers stop applying automatically.
20. Existing pricing and consultation functionality remains operational.

## 16. IMPLEMENTATION INSTRUCTIONS

Before modifying the project:

1. Inspect the complete existing backend.
2. Inspect existing pricing models.
3. Inspect service master tables.
4. Inspect astrologer APIs.
5. Inspect admin authentication and role permissions.
6. Inspect wallet deduction logic.
7. Inspect consultation pricing and transaction logic.
8. Inspect existing notifications and Socket.IO implementation.
9. Identify existing functionality that can be reused.

Do not duplicate existing APIs or models.

Do not replace existing modules.

Do not create separate pricing logic in the frontend.

Implement all pricing and approval business rules in the backend.

Do not execute database migrations without reviewing the SQL.

Do not run destructive Prisma commands.

Preserve all existing database records and relationships.

## 17. EXPECTED DELIVERABLES

Provide actual implementation in the existing project:

1. Updated Prisma schema.
2. Safe additive database migration.
3. Astrologer pricing submission APIs.
4. Admin approval/rejection APIs.
5. Customer pricing APIs.
6. Pricing calculation service.
7. Maker-checker authorization middleware.
8. Pricing history and audit implementation.
9. Wallet integration.
10. Consultation pricing snapshot integration.
11. Socket.IO notifications.
12. Background offer-expiry processing if needed.
13. Swagger API documentation.
14. Postman collection.
15. Unit and integration tests.
16. Environment configuration if required.
17. AWS Ubuntu deployment instructions.

## 18. DEVELOPMENT WORKFLOW

Execute in stages.

STAGE 1:
Inspect existing backend and report pricing, wallet and consultation architecture.

STAGE 2:
Provide proposed database changes and maker-checker workflow.

STAGE 3:
Implement Prisma models and safe migration.

STAGE 4:
Implement astrologer pricing submission and update APIs.

STAGE 5:
Implement admin approval and rejection APIs.

STAGE 6:
Implement customer pricing APIs.

STAGE 7:
Integrate wallet deductions and consultation pricing snapshots.

STAGE 8:
Implement notifications and pricing history.

STAGE 9:
Run all tests and regression checks.

STAGE 10:
Provide deployment instructions.

Do not skip stages.

Do not make destructive changes.

## FINAL ACCEPTANCE CRITERIA

The project is complete only when:

- Astrologers can submit service-wise offer prices.
- Every proposed price goes through maker-checker approval.
- Admins can approve or reject requests.
- Customers see only approved pricing.
- Customers see both base price and approved offer price.
- Consultation wallet deduction always uses the applicable approved offer price.
- Pending and rejected prices never affect billing.
- Existing consultations retain their locked prices.
- Refunds use actual transaction records.
- Complete pricing history is available.
- All existing backend functionality remains intact.

Implement production-ready code, not just sample code or pseudocode.