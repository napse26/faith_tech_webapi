# Astrologer Authentication & App Integration — Implementation Guide

## 1. Overview
This module introduces a dedicated OTP-based authentication system for **admin-approved astrologers**, strictly isolated from the existing customer authentication (`/api/v1/auth`) while reusing the existing `astrologers`, `users`, and `user_roles` onboarding tables.

### Core Business Rule
An astrologer can authenticate and maintain an active session **only** when:
1. Their mobile number exists and maps to an existing record in `astrologers`.
2. Their onboarding is complete and `astrologers.onboarding_status === 'APPROVED'`.
3. Their underlying account in `users` is `ACTIVE` (`is_active !== false`, not `SUSPENDED` or `BLOCKED`).
4. OTP verification succeeds within expiry and attempt limits.

Customer-only accounts are never authenticated through astrologer endpoints, and customer JWTs are rejected on astrologer auth endpoints.

---

## 2. Database Schema & Migration
Migration: `prisma/migrations/20261209_add_astrologer_auth_tables/migration.sql`

### Reused Tables
- `astrologers` (`astrologer_id`, `user_id`, `display_name`, `onboarding_status`, `is_verified`, `is_online`)
- `users` (`user_id`, `mobile_no`, `country_code`, `email`, `status`, `is_active`)
- `user_roles` & `roles` (`role_id = 2` → `ASTROLOGER`)
- `user_devices` & `auth_audit_logs`

### New Tables
1. **`astrologer_otps`**:
   - Stores salted HMAC-SHA256 OTP hashes (`salt:digest`), never plain-text OTPs.
   - Tracks `expires_at`, `verified_at`, `revoked_at`, `attempts`, `resend_count`, `last_sent_at`, and login device metadata (`device_id`, `device_type`, `fcm_token`).
2. **`astrologer_sessions`**:
   - Stores SHA-256 refresh token hashes (`refresh_token_hash`), never plain-text refresh tokens.
   - Tracks `device_id`, `device_type`, `fcm_token`, `ip_address`, `user_agent`, `expires_at`, `revoked_at`, `last_login_at`.
   - Supports multi-device login across distinct `device_id`s while cleanly replacing stale sessions on the same device.

---

## 3. Backend API Endpoints (`/api/v1/astrologer/auth`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/astrologer/auth/login` | Public (Rate Limited) | Validates phone + eligibility (`APPROVED` only), hashes & sends 4-digit OTP (sample OTP `1234` in non-production) |
| `POST` | `/api/v1/astrologer/auth/verify-otp` | Public (Rate Limited) | Validates OTP, expiry, attempt limit, re-checks approval, issues JWT (15m) + Refresh Token (30d) |
| `POST` | `/api/v1/astrologer/auth/resend-otp` | Public (Rate Limited) | Re-checks eligibility, enforces cooldown & max resends, revokes previous OTP, sends new OTP |
| `POST` | `/api/v1/astrologer/auth/refresh-token` | Public (Rate Limited) | Validates & rotates refresh token with reuse detection, re-checks live approval status |
| `POST` | `/api/v1/astrologer/auth/logout` | Astrologer JWT | Revokes current session & clears FCM token so session cannot be reused |
| `GET` | `/api/v1/astrologer/auth/me` | Astrologer JWT | Returns live astrologer profile and approval status after verifying active session & eligibility |

### Eligibility Mapping & Error Codes
| DB Status (`astrologers.onboarding_status` / `users.status`) | HTTP | `errorCode` |
|---|---|---|
| Mobile not found or customer-only account | `404` | `ASTROLOGER_NOT_FOUND` |
| `DRAFT`, `IN_PROGRESS`, `INCOMPLETE`, `ACTION_REQUIRED`, `null` | `403` | `ONBOARDING_INCOMPLETE` |
| `PENDING`, `SUBMITTED`, `UNDER_REVIEW`, `INTERVIEW_PENDING_RESULT`, `FINAL_VERIFICATION_PENDING` | `403` | `APPROVAL_PENDING` |
| `REJECTED` | `403` | `APPLICATION_REJECTED` |
| `SUSPENDED`, `INACTIVE`, or `users.is_active = false` | `403` | `ACCOUNT_SUSPENDED` |
| `BLOCKED` | `403` | `ACCOUNT_BLOCKED` |
| Wrong OTP / expired OTP / max attempts | `400` / `429` | `INVALID_OTP` / `OTP_EXPIRED` / `OTP_ATTEMPTS_EXCEEDED` |
| Invalid/revoked refresh token / expired session | `401` | `INVALID_REFRESH_TOKEN` / `SESSION_EXPIRED` |

### Post-Login Suspension Enforcement
- `adminSuspendAstrologer` in `src/modules/astrologers/astrologer.service.ts` immediately revokes all active rows in `astrologer_sessions`.
- `authenticateAstrologer` (and `authenticate` / `socket.ts` for `typ: 'ASTROLOGER_ACCESS'` tokens) re-validates live DB `onboarding_status === 'APPROVED'` on every protected request, denying suspended astrologers immediately even with an unexpired JWT.

---

## 4. React Native App Integration (`dharma-darshan-rn`)

### Centralized Auth & Networking
- **Secure Storage:** `src/api/storage/astrologerTokenStorage.ts` uses `expo-secure-store` (iOS Keychain / Android Keystore) on native platforms with graceful `AsyncStorage` fallback on Web.
- **API Client:** `src/api/astrologerClient.ts` attaches Bearer JWTs automatically, intercepts `401` with a single-flight refresh mutex (preventing concurrent refresh storms), retries the original request once, clears tokens on `403` restriction codes, and enforces HTTPS in production.
- **Auth State Context:** `src/context/AstrologerAuthContext.tsx` restores persisted sessions on app restart, registers FCM tokens via `src/services/fcmTokenService.ts`, and coordinates login/OTP/restriction/logout flows.

### Screens & Navigation
- `src/screens/AstrologerLoginScreen.tsx` — Country code selector, mobile validation, Send OTP, loading & API error handling.
- `src/screens/AstrologerOtpScreen.tsx` — 6-digit OTP boxes, Verify OTP, live expiry & resend countdown timers, Change Mobile Number option.
- `src/screens/AstrologerRestrictionScreen.tsx` — Dedicated views for Incomplete, Pending, Rejected, Suspended, and Blocked statuses with support contact options.
- `src/screens/AstrologerDashboardScreen.tsx` — Protected astrologer dashboard with live profile refresh, approval badge, FCM status, and Logout.
- `src/navigation/AppNavigator.tsx` — Strict route guard preventing unauthorized access to `ASTROLOGER_DASHBOARD`, plus entry points from `LoginScreen` and `DrawerMenu` while preserving all existing customer flows untouched.

---

## 5. Documentation & Testing Artifacts
- **Swagger / OpenAPI:** `src/docs/openapi.json` (served at `GET /api/docs/`).
- **Postman Collections:** `postman/FaithTech_Astrology_API.postman_collection.json` and standalone `postman/Astrologer_Auth_API.postman_collection.json`.
- **Backend Unit & Integration Tests:**
  - `tests/unit/astrologer-eligibility.test.ts`
  - `tests/integration/astrologer-auth.test.ts`
- **React Native Tests:**
  - `__tests__/auth/astrologerAuth.test.ts`
