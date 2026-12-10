import { ForbiddenError } from '../../common/errors/app-error';
import { ASTROLOGER_AUTH_ERROR_CODES, AstrologerAuthErrorCode } from './astrologer-auth.types';

export interface EligibilityCheckInput {
  onboardingStatus: string | null | undefined;
  userStatus: string | null | undefined;
  userIsActive: boolean | null | undefined;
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
  'ACTION_REQUIRED',
]);

const PENDING_STATUSES = new Set([
  'PENDING',
  'SUBMITTED',
  'UNDER_REVIEW',
  'INTERVIEW_PENDING_RESULT',
  'FINAL_VERIFICATION_PENDING',
]);

/**
 * Evaluates whether an astrologer is allowed to authenticate or maintain an active session.
 * Maps existing PostgreSQL onboarding_status & users.status values to standardized error codes.
 */
export function evaluateAstrologerEligibility(
  input: EligibilityCheckInput
): EligibilityCheckResult {
  const normalizedUserStatus = (input.userStatus || '').trim().toUpperCase();
  const normalizedOnboarding = (input.onboardingStatus || '').trim().toUpperCase();

  // 1. Account-level BLOCKED takes highest precedence
  if (normalizedUserStatus === 'BLOCKED' || normalizedOnboarding === 'BLOCKED') {
    return {
      allowed: false,
      errorCode: ASTROLOGER_AUTH_ERROR_CODES.ACCOUNT_BLOCKED,
      message: 'Your astrologer account has been blocked. Please contact support.',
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
  if (normalizedOnboarding === 'REJECTED') {
    return {
      allowed: false,
      errorCode: ASTROLOGER_AUTH_ERROR_CODES.APPLICATION_REJECTED,
      message: 'Your astrologer application was rejected. Please contact support for assistance.',
    };
  }

  // 4. Pending admin approval / review / interview
  if (PENDING_STATUSES.has(normalizedOnboarding)) {
    return {
      allowed: false,
      errorCode: ASTROLOGER_AUTH_ERROR_CODES.APPROVAL_PENDING,
      message: 'Your application is pending approval.',
    };
  }

  // 5. Incomplete onboarding (DRAFT, IN_PROGRESS, INCOMPLETE, ACTION_REQUIRED, or unset)
  if (!normalizedOnboarding || INCOMPLETE_STATUSES.has(normalizedOnboarding)) {
    return {
      allowed: false,
      errorCode: ASTROLOGER_AUTH_ERROR_CODES.ONBOARDING_INCOMPLETE,
      message: 'Please complete your astrologer onboarding profile before logging in.',
    };
  }

  // 6. Strictly allow ONLY APPROVED status
  if (normalizedOnboarding === 'APPROVED') {
    return { allowed: true };
  }

  // Fail closed on any unrecognized status
  return {
    allowed: false,
    errorCode: ASTROLOGER_AUTH_ERROR_CODES.ONBOARDING_INCOMPLETE,
    message: 'Your astrologer profile is not eligible for login.',
  };
}

/**
 * Throws a 403 ForbiddenError with the exact business error code if astrologer is ineligible.
 */
export function assertAstrologerEligible(input: EligibilityCheckInput): void {
  const result = evaluateAstrologerEligibility(input);
  if (!result.allowed) {
    throw new ForbiddenError(
      result.message || 'Astrologer account is not eligible for login.',
      result.errorCode || ASTROLOGER_AUTH_ERROR_CODES.ONBOARDING_INCOMPLETE
    );
  }
}
