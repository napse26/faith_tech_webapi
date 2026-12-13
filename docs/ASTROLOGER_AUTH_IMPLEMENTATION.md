# Common User Authentication & Astrologer Onboarding Lifecycle

## Overview
Customers and Astrologers share the common `users` table and `user_roles` mapping table (supporting multi-role users, e.g., an existing `CUSTOMER` applying as an `ASTROLOGER` without creating a duplicate login identity).

Strict 3-app token isolation is preserved:
- **Customer App (`dharma-darshan-rn`)**: `/api/v1/auth/*` -> `CUSTOMER_ACCESS`
- **Astrologer App (`astro-partner-rn`)**: `/api/v1/astrologer/auth/*` -> `ASTROLOGER_ACCESS`
- **Admin Web Panel**: `/api/v1/admin/auth/*` -> `ADMIN_ACCESS` (`username` + `password` only)

## Astrologer Onboarding Lifecycle & Server-Controlled Permissions

| Canonical Status | Legacy DB Aliases | Login Allowed | Edit Draft | Submit / Resubmit | View Status Flow | Dashboard & Consultations |
| --- | --- | :---: | :---: | :---: | :---: | :---: |
| `DRAFT` | `IN_PROGRESS` | Yes | Yes | Yes | Yes | Blocked (`403 ONBOARDING_INCOMPLETE`) |
| `SUBMITTED` | `PENDING` | Yes | No (`403 APPLICATION_LOCKED`) | No | Yes | Blocked (`403 APPROVAL_PENDING`) |
| `UNDER_REVIEW` | — | Yes | No | No | Yes | Blocked (`403 APPROVAL_PENDING`) |
| `ACTION_REQUIRED` | — | Yes | Yes | Yes | Yes | Blocked (`403 ONBOARDING_INCOMPLETE`) |
| `PROFILE_SHORTLISTED` | `SHORTLISTED_UNSCHEDULED`, `INTERVIEW_SCHEDULED` | Yes | No | No | Yes (+ Interview Details) | Blocked (`403 APPROVAL_PENDING`) |
| `UNDER_EVALUATION` | `INTERVIEW_PENDING_RESULT`, `INTERVIEW_CLEARED`, `FINAL_VERIFICATION_PENDING` | Yes | No | No | Yes | Blocked (`403 APPROVAL_PENDING`) |
| `SELECTED` | `APPROVED` | Yes | No | No | Yes | **Unlocked (`200`)** |
| `REJECTED` | `NOT_SHORTLISTED` | Yes | Only after 3-month reapply | No | Yes (+ Reapply CTA) | Blocked (`403 APPLICATION_REJECTED`) |
| `SUSPENDED` | — | Restricted | No | No | Yes (Restricted Banner) | Blocked (`403 ACCOUNT_SUSPENDED`) |
| `BLOCKED` / `DELETED` | — | **Blocked (`403`)** | No | No | No | Blocked (`403`) |

## Key Backend APIs
- `POST /api/v1/astrologer/auth/register` — Reuses or creates common `users` record, assigns `ASTROLOGER` role (`role_id = 2`), initializes `astrologers` profile in `DRAFT` with `#AP-XXXXXX` token, sends 4-digit OTP (`1234` sample OTP in non-production).
- `POST /api/v1/astrologer/auth/login` — Initiates OTP login for all non-blocked astrologers regardless of approval stage.
- `POST /api/v1/astrologer/auth/verify-otp` — Verifies OTP, marks `is_mobile_verified = true`, returns JWT + Section 7 `{ user, profile, onboarding, permissions }`.
- `GET /api/v1/astrologer/auth/me` — Live user/profile/onboarding/permissions snapshot.
- `PUT /api/v1/partner/application/draft` — Saves draft updates (allowed only in editable states; generates `application_token`).
- `POST /api/v1/partner/application/submit` — Submits/resubmits application, sets `SUBMITTED`, persists `application_token` and status audit history.
- `GET /api/v1/partner/application/status` — Returns live 6-step Application Progress timeline, completion %, interview schedule/link, action-required fields, uploaded documents, history, and permissions.
- `POST /api/v1/partner/application/reapply` — Reopens `REJECTED` application into `DRAFT` after `reapply_eligible_after` (3-month rule).
- Admin Lifecycle Endpoints (`/api/v1/admin/astrologers/:astrologerId/*`): `/review`, `/request-changes`, `/shortlist`, `/evaluate`, `/approve` (sets `SELECTED`), `/reject` (sets 3-month `reapply_eligible_after`), `/suspend`, `/reactivate`.

## Security Middleware Split
- `authenticateAstrologer`: Validates `ASTROLOGER_ACCESS` JWT + live `astrologer_sessions` revocation, blocks only `BLOCKED`/`DELETED` accounts, attaches live `req.astrologerAuth` (`applicationStatus`, `permissions`, `roles`). Used on onboarding, status, notifications, and support routes.
- `requireSelectedAstrologer`: Strictly enforces `SELECTED`/`APPROVED` + active account on all live operational routes (`/partner/dashboard`, `/partner/earnings`, `/partner/withdrawals`, `/astrologer/presence/*`, `/astrologer/pricing/*`, `/astrologer/chat/*`, `/calls/:id/accept|reject`, `/astrologers/profile|services|pricing|availability|status|dashboard`).
