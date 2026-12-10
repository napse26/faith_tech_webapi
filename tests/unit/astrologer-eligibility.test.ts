import {
  assertAstrologerEligible,
  evaluateAstrologerEligibility,
} from '../../src/modules/astrologer-auth/astrologer-eligibility';
import { ASTROLOGER_AUTH_ERROR_CODES } from '../../src/modules/astrologer-auth/astrologer-auth.types';
import { ForbiddenError } from '../../src/common/errors/app-error';

describe('Astrologer Eligibility Evaluation', () => {
  it('allows login when onboarding_status is APPROVED and user is ACTIVE', () => {
    const result = evaluateAstrologerEligibility({
      onboardingStatus: 'APPROVED',
      userStatus: 'ACTIVE',
      userIsActive: true,
    });
    expect(result.allowed).toBe(true);
    expect(() =>
      assertAstrologerEligible({
        onboardingStatus: 'APPROVED',
        userStatus: 'ACTIVE',
        userIsActive: true,
      })
    ).not.toThrow();
  });

  it.each(['DRAFT', 'IN_PROGRESS', 'INCOMPLETE', 'ACTION_REQUIRED', null, undefined, ''])(
    'denies onboarding_status=%s with ONBOARDING_INCOMPLETE',
    (status) => {
      const result = evaluateAstrologerEligibility({
        onboardingStatus: status,
        userStatus: 'ACTIVE',
        userIsActive: true,
      });
      expect(result.allowed).toBe(false);
      expect(result.errorCode).toBe(ASTROLOGER_AUTH_ERROR_CODES.ONBOARDING_INCOMPLETE);
    }
  );

  it.each([
    'PENDING',
    'SUBMITTED',
    'UNDER_REVIEW',
    'INTERVIEW_PENDING_RESULT',
    'FINAL_VERIFICATION_PENDING',
  ])('denies onboarding_status=%s with APPROVAL_PENDING', (status) => {
    const result = evaluateAstrologerEligibility({
      onboardingStatus: status,
      userStatus: 'ACTIVE',
      userIsActive: true,
    });
    expect(result.allowed).toBe(false);
    expect(result.errorCode).toBe(ASTROLOGER_AUTH_ERROR_CODES.APPROVAL_PENDING);
  });

  it('denies REJECTED onboarding status with APPLICATION_REJECTED', () => {
    const result = evaluateAstrologerEligibility({
      onboardingStatus: 'REJECTED',
      userStatus: 'ACTIVE',
      userIsActive: true,
    });
    expect(result.allowed).toBe(false);
    expect(result.errorCode).toBe(ASTROLOGER_AUTH_ERROR_CODES.APPLICATION_REJECTED);
  });

  it('denies SUSPENDED onboarding status or user status with ACCOUNT_SUSPENDED', () => {
    expect(
      evaluateAstrologerEligibility({
        onboardingStatus: 'SUSPENDED',
        userStatus: 'ACTIVE',
        userIsActive: true,
      }).errorCode
    ).toBe(ASTROLOGER_AUTH_ERROR_CODES.ACCOUNT_SUSPENDED);

    expect(
      evaluateAstrologerEligibility({
        onboardingStatus: 'APPROVED',
        userStatus: 'SUSPENDED',
        userIsActive: true,
      }).errorCode
    ).toBe(ASTROLOGER_AUTH_ERROR_CODES.ACCOUNT_SUSPENDED);

    expect(
      evaluateAstrologerEligibility({
        onboardingStatus: 'APPROVED',
        userStatus: 'ACTIVE',
        userIsActive: false,
      }).errorCode
    ).toBe(ASTROLOGER_AUTH_ERROR_CODES.ACCOUNT_SUSPENDED);
  });

  it('denies BLOCKED status with ACCOUNT_BLOCKED (highest precedence)', () => {
    expect(
      evaluateAstrologerEligibility({
        onboardingStatus: 'APPROVED',
        userStatus: 'BLOCKED',
        userIsActive: true,
      }).errorCode
    ).toBe(ASTROLOGER_AUTH_ERROR_CODES.ACCOUNT_BLOCKED);

    expect(
      evaluateAstrologerEligibility({
        onboardingStatus: 'BLOCKED',
        userStatus: 'ACTIVE',
        userIsActive: true,
      }).errorCode
    ).toBe(ASTROLOGER_AUTH_ERROR_CODES.ACCOUNT_BLOCKED);
  });

  it('throws ForbiddenError with exact errorCode when assertAstrologerEligible fails', () => {
    try {
      assertAstrologerEligible({
        onboardingStatus: 'PENDING',
        userStatus: 'ACTIVE',
        userIsActive: true,
      });
      fail('Expected ForbiddenError');
    } catch (err) {
      expect(err).toBeInstanceOf(ForbiddenError);
      expect((err as ForbiddenError).statusCode).toBe(403);
      expect((err as ForbiddenError).errorCode).toBe(ASTROLOGER_AUTH_ERROR_CODES.APPROVAL_PENDING);
    }
  });
});
