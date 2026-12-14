import { ForbiddenError } from '../../common/errors/app-error';
import {
  ASTROLOGER_AUTH_ERROR_CODES,
  AstrologerAuthErrorCode,
  AstrologerPermissionsDto,
  CanonicalApplicationStatus,
} from './astrologer-auth.types';

export interface EligibilityCheckInput {
  onboardingStatus: string | null | undefined;
  userStatus: string | null | undefined;
  userIsActive: boolean | null | undefined;
  isVerified?: boolean | null;
  reapplyEligibleAfter?: Date | string | null;
}

export interface EligibilityCheckResult {
  allowed: boolean;
  errorCode?: AstrologerAuthErrorCode;
  message?: string;
}

const INCOMPLETE_STATUSES = new Set([
  'DRAFT',
  'IN_PROGRESS',
  'INCOMPLETE',
]);

const SHORTLISTED_STATUSES = new Set([
  'PROFILE_SHORTLISTED',
  'SHORTLISTED_UNSCHEDULED',
  'INTERVIEW_SCHEDULED',
]);

const EVALUATION_STATUSES = new Set([
  'UNDER_EVALUATION',
  'INTERVIEW_PENDING_RESULT',
  'EVALUATION_COMPLETED',
  'INTERVIEW_CLEARED',
  'FINAL_VERIFICATION_PENDING',
]);

const PENDING_STATUSES = new Set([
  'PENDING',
  'SUBMITTED',
  'UNDER_REVIEW',
  'PROFILE_SHORTLISTED',
  'SHORTLISTED_UNSCHEDULED',
  'INTERVIEW_SCHEDULED',
  'UNDER_EVALUATION',
  'INTERVIEW_PENDING_RESULT',
  'EVALUATION_COMPLETED',
  'INTERVIEW_CLEARED',
  'FINAL_VERIFICATION_PENDING',
]);

const SELECTED_STATUSES = new Set(['SELECTED', 'APPROVED']);

/**
 * Normalizes any raw DB onboarding_status value (including legacy aliases) into the canonical
 * Section 6 application lifecycle status.
 */
export function normalizeApplicationStatus(
  rawOnboardingStatus: string | null | undefined,
  userStatus?: string | null,
  userIsActive?: boolean | null
): CanonicalApplicationStatus {
  const uStatus = (userStatus || '').trim().toUpperCase();
  const raw = (rawOnboardingStatus || '').trim().toUpperCase();

  if (uStatus === 'SUSPENDED' || userIsActive === false || raw === 'SUSPENDED' || raw === 'INACTIVE') {
    return 'SUSPENDED';
  }
  if (SELECTED_STATUSES.has(raw)) {
    return 'SELECTED';
  }
  if (raw === 'REJECTED' || raw === 'NOT_SHORTLISTED') {
    return 'REJECTED';
  }
  if (raw === 'ACTION_REQUIRED') {
    return 'ACTION_REQUIRED';
  }
  if (SHORTLISTED_STATUSES.has(raw)) {
    return 'PROFILE_SHORTLISTED';
  }
  if (EVALUATION_STATUSES.has(raw)) {
    return 'UNDER_EVALUATION';
  }
  if (raw === 'UNDER_REVIEW') {
    return 'UNDER_REVIEW';
  }
  if (raw === 'SUBMITTED' || raw === 'PENDING') {
    return 'SUBMITTED';
  }
  return 'DRAFT';
}

/**
 * Checks whether the common user account itself is permitted to authenticate (OTP login / token refresh).
 * Under the Common User Auth specification:
 * - BLOCKED and DELETED accounts are strictly forbidden from authenticating.
 * - DRAFT, SUBMITTED, UNDER_REVIEW, ACTION_REQUIRED, PROFILE_SHORTLISTED, UNDER_EVALUATION,
 *   SELECTED/APPROVED, REJECTED, and SUSPENDED (restricted) are allowed to authenticate
 *   to view/edit their application status according to server-side permissions.
 */
export function assertAccountCanAuthenticate(input: {
  userStatus: string | null | undefined;
  onboardingStatus?: string | null | undefined;
}): void {
  const uStatus = (input.userStatus || '').trim().toUpperCase();
  const oStatus = (input.onboardingStatus || '').trim().toUpperCase();

  if (uStatus === 'BLOCKED' || oStatus === 'BLOCKED') {
    throw new ForbiddenError(
      'Your account has been blocked. Please contact support.',
      ASTROLOGER_AUTH_ERROR_CODES.ACCOUNT_BLOCKED
    );
  }

  if (uStatus === 'DELETED') {
    throw new ForbiddenError(
      'This account has been deleted and cannot be accessed.',
      ASTROLOGER_AUTH_ERROR_CODES.ACCOUNT_DELETED
    );
  }
}

/**
 * Computes authoritative, server-controlled astrologer permissions from live DB state.
 * Never trust client-supplied permissions or roles.
 */
export function computeAstrologerPermissions(
  input: EligibilityCheckInput
): AstrologerPermissionsDto {
  const uStatus = (input.userStatus || '').trim().toUpperCase();
  const oStatus = (input.onboardingStatus || '').trim().toUpperCase();

  if (uStatus === 'BLOCKED' || uStatus === 'DELETED' || oStatus === 'BLOCKED') {
    return {
      canAccessApplication: false,
      canViewApplicationStatus: false,
      canEditApplication: false,
      canSubmitApplication: false,
      canAccessDashboard: false,
      canAcceptConsultations: false,
      canGoOnline: false,
      canManagePricing: false,
      canViewEarnings: false,
      canReapply: false,
      isRestricted: true,
    };
  }

  const canonical = normalizeApplicationStatus(
    input.onboardingStatus,
    input.userStatus,
    input.userIsActive
  );

  if (canonical === 'SUSPENDED') {
    return {
      canAccessApplication: true,
      canViewApplicationStatus: true,
      canEditApplication: false,
      canSubmitApplication: false,
      canAccessDashboard: false,
      canAcceptConsultations: false,
      canGoOnline: false,
      canManagePricing: false,
      canViewEarnings: false,
      canReapply: false,
      isRestricted: true,
    };
  }

  if (canonical === 'SELECTED') {
    const canConsult = input.isVerified !== false;
    return {
      canAccessApplication: true,
      canViewApplicationStatus: true,
      canEditApplication: false,
      canSubmitApplication: false,
      canAccessDashboard: true,
      canAcceptConsultations: canConsult,
      canGoOnline: canConsult,
      canManagePricing: canConsult,
      canViewEarnings: true,
      canReapply: false,
      isRestricted: false,
    };
  }

  if (canonical === 'REJECTED') {
    const reapplyDate = input.reapplyEligibleAfter
      ? new Date(input.reapplyEligibleAfter)
      : null;
    const canReapply = Boolean(
      reapplyDate && !Number.isNaN(reapplyDate.getTime()) && reapplyDate.getTime() <= Date.now()
    );
    return {
      canAccessApplication: true,
      canViewApplicationStatus: true,
      canEditApplication: false,
      canSubmitApplication: false,
      canAccessDashboard: false,
      canAcceptConsultations: false,
      canGoOnline: false,
      canManagePricing: false,
      canViewEarnings: false,
      canReapply,
      isRestricted: false,
    };
  }

  if (canonical === 'DRAFT' || canonical === 'ACTION_REQUIRED') {
    return {
      canAccessApplication: true,
      canViewApplicationStatus: true,
      canEditApplication: true,
      canSubmitApplication: true,
      canAccessDashboard: false,
      canAcceptConsultations: false,
      canGoOnline: false,
      canManagePricing: false,
      canViewEarnings: false,
      canReapply: false,
      isRestricted: false,
    };
  }

  // SUBMITTED, UNDER_REVIEW, PROFILE_SHORTLISTED, UNDER_EVALUATION
  return {
    canAccessApplication: true,
    canViewApplicationStatus: true,
    canEditApplication: false,
    canSubmitApplication: false,
    canAccessDashboard: false,
    canAcceptConsultations: false,
    canGoOnline: false,
    canManagePricing: false,
    canViewEarnings: false,
    canReapply: false,
    isRestricted: false,
  };
}

/**
 * Evaluates whether an astrologer is eligible for FULL dashboard & consultation access
 * (SELECTED / APPROVED + ACTIVE account). Used by consultation/presence/pricing/chat guards.
 */
export function evaluateAstrologerEligibility(
  input: EligibilityCheckInput
): EligibilityCheckResult {
  const normalizedUserStatus = (input.userStatus || '').trim().toUpperCase();
  const normalizedOnboarding = (input.onboardingStatus || '').trim().toUpperCase();

  // 1. Account-level BLOCKED / DELETED takes highest precedence
  if (normalizedUserStatus === 'BLOCKED' || normalizedOnboarding === 'BLOCKED') {
    return {
      allowed: false,
      errorCode: ASTROLOGER_AUTH_ERROR_CODES.ACCOUNT_BLOCKED,
      message: 'Your astrologer account has been blocked. Please contact support.',
    };
  }

  if (normalizedUserStatus === 'DELETED') {
    return {
      allowed: false,
      errorCode: ASTROLOGER_AUTH_ERROR_CODES.ACCOUNT_DELETED,
      message: 'This account has been deleted.',
    };
  }

  // 2. Account-level or astrologer-level SUSPENDED / INACTIVE
  if (
    normalizedUserStatus === 'SUSPENDED' ||
    input.userIsActive === false ||
    normalizedOnboarding === 'SUSPENDED' ||
    normalizedOnboarding === 'INACTIVE'
  ) {
    return {
      allowed: false,
      errorCode: ASTROLOGER_AUTH_ERROR_CODES.ACCOUNT_SUSPENDED,
      message: 'Your astrologer account has been suspended. Please contact support.',
    };
  }

  // 3. Rejected application
  if (normalizedOnboarding === 'REJECTED' || normalizedOnboarding === 'NOT_SHORTLISTED') {
    return {
      allowed: false,
      errorCode: ASTROLOGER_AUTH_ERROR_CODES.APPLICATION_REJECTED,
      message: 'Your astrologer application was rejected. Please contact support for assistance.',
    };
  }

  // 4. Pending admin approval / review / shortlist / evaluation
  if (PENDING_STATUSES.has(normalizedOnboarding)) {
    return {
      allowed: false,
      errorCode: ASTROLOGER_AUTH_ERROR_CODES.APPROVAL_PENDING,
      message: 'Your application is pending approval.',
    };
  }

  // 5. Incomplete onboarding (DRAFT, IN_PROGRESS, INCOMPLETE, ACTION_REQUIRED, or unset)
  if (
    !normalizedOnboarding ||
    INCOMPLETE_STATUSES.has(normalizedOnboarding) ||
    normalizedOnboarding === 'ACTION_REQUIRED'
  ) {
    return {
      allowed: false,
      errorCode: ASTROLOGER_AUTH_ERROR_CODES.ONBOARDING_INCOMPLETE,
      message: 'Please complete your astrologer onboarding profile first.',
    };
  }

  // 6. Strictly allow ONLY SELECTED or APPROVED status for consultation/dashboard access
  if (SELECTED_STATUSES.has(normalizedOnboarding)) {
    return { allowed: true };
  }

  return {
    allowed: false,
    errorCode: ASTROLOGER_AUTH_ERROR_CODES.ONBOARDING_INCOMPLETE,
    message: 'Your astrologer profile is not eligible for consultation access.',
  };
}

/**
 * Throws a 403 ForbiddenError with the exact business error code if astrologer is NOT eligible
 * for full dashboard & consultation access.
 */
export function assertAstrologerEligible(input: EligibilityCheckInput): void {
  const result = evaluateAstrologerEligibility(input);
  if (!result.allowed) {
    throw new ForbiddenError(
      result.message || 'Astrologer account is not eligible for dashboard or consultation access.',
      result.errorCode || ASTROLOGER_AUTH_ERROR_CODES.ONBOARDING_INCOMPLETE
    );
  }
}
