import {
  assertAccountCanAuthenticate,
  assertAstrologerEligible,
  computeAstrologerPermissions,
  evaluateAstrologerEligibility,
  normalizeApplicationStatus,
} from '../../src/modules/astrologer-auth/astrologer-eligibility';
import { ASTROLOGER_AUTH_ERROR_CODES } from '../../src/modules/astrologer-auth/astrologer-auth.types';
import { ForbiddenError } from '../../src/common/errors/app-error';

describe('Astrologer Eligibility, Normalization & Permissions', () => {
  describe('normalizeApplicationStatus', () => {
    it('normalizes canonical and legacy onboarding statuses accurately', () => {
      expect(normalizeApplicationStatus('APPROVED')).toBe('SELECTED');
      expect(normalizeApplicationStatus('SELECTED')).toBe('SELECTED');
      expect(normalizeApplicationStatus('DRAFT')).toBe('DRAFT');
      expect(normalizeApplicationStatus('IN_PROGRESS')).toBe('DRAFT');
      expect(normalizeApplicationStatus('SUBMITTED')).toBe('SUBMITTED');
      expect(normalizeApplicationStatus('UNDER_REVIEW')).toBe('UNDER_REVIEW');
      expect(normalizeApplicationStatus('ACTION_REQUIRED')).toBe('ACTION_REQUIRED');
      expect(normalizeApplicationStatus('PROFILE_SHORTLISTED')).toBe('PROFILE_SHORTLISTED');
      expect(normalizeApplicationStatus('SHORTLISTED_UNSCHEDULED')).toBe('PROFILE_SHORTLISTED');
      expect(normalizeApplicationStatus('INTERVIEW_SCHEDULED')).toBe('PROFILE_SHORTLISTED');
      expect(normalizeApplicationStatus('UNDER_EVALUATION')).toBe('UNDER_EVALUATION');
      expect(normalizeApplicationStatus('INTERVIEW_PENDING_RESULT')).toBe('UNDER_EVALUATION');
      expect(normalizeApplicationStatus('INTERVIEW_CLEARED')).toBe('UNDER_EVALUATION');
      expect(normalizeApplicationStatus('FINAL_VERIFICATION_PENDING')).toBe('UNDER_EVALUATION');
      expect(normalizeApplicationStatus('REJECTED')).toBe('REJECTED');
      expect(normalizeApplicationStatus('NOT_SHORTLISTED')).toBe('REJECTED');
      expect(normalizeApplicationStatus('SUSPENDED')).toBe('SUSPENDED');
    });
  });

  describe('assertAccountCanAuthenticate (Login Gate)', () => {
    it('allows authentication for non-blocked active/draft/pending/rejected/suspended users', () => {
      expect(() =>
        assertAccountCanAuthenticate({ userStatus: 'ACTIVE', onboardingStatus: 'DRAFT' })
      ).not.toThrow();
      expect(() =>
        assertAccountCanAuthenticate({ userStatus: 'ACTIVE', onboardingStatus: 'SUBMITTED' })
      ).not.toThrow();
      expect(() =>
        assertAccountCanAuthenticate({ userStatus: 'ACTIVE', onboardingStatus: 'REJECTED' })
      ).not.toThrow();
      expect(() =>
        assertAccountCanAuthenticate({ userStatus: 'ACTIVE', onboardingStatus: 'SUSPENDED' })
      ).not.toThrow();
    });

    it('rejects BLOCKED and DELETED accounts with 403', () => {
      expect(() =>
        assertAccountCanAuthenticate({ userStatus: 'BLOCKED', onboardingStatus: 'SELECTED' })
      ).toThrow(ForbiddenError);

      expect(() =>
        assertAccountCanAuthenticate({ userStatus: 'ACTIVE', onboardingStatus: 'BLOCKED' })
      ).toThrow(ForbiddenError);

      expect(() =>
        assertAccountCanAuthenticate({ userStatus: 'DELETED', onboardingStatus: 'SELECTED' })
      ).toThrow(ForbiddenError);
    });
  });

  describe('computeAstrologerPermissions (Server-Controlled Permissions Matrix)', () => {
    it('grants edit & submit permissions for DRAFT and ACTION_REQUIRED, blocking dashboard', () => {
      for (const status of ['DRAFT', 'ACTION_REQUIRED']) {
        const perms = computeAstrologerPermissions({
          onboardingStatus: status,
          userStatus: 'ACTIVE',
          userIsActive: true,
        });
        expect(perms.canEditApplication).toBe(true);
        expect(perms.canSubmitApplication).toBe(true);
        expect(perms.canViewApplicationStatus).toBe(true);
        expect(perms.canAccessDashboard).toBe(false);
        expect(perms.canAcceptConsultations).toBe(false);
        expect(perms.canGoOnline).toBe(false);
      }
    });

    it('locks editing and blocks dashboard during SUBMITTED, UNDER_REVIEW, PROFILE_SHORTLISTED, UNDER_EVALUATION', () => {
      for (const status of ['SUBMITTED', 'UNDER_REVIEW', 'PROFILE_SHORTLISTED', 'UNDER_EVALUATION']) {
        const perms = computeAstrologerPermissions({
          onboardingStatus: status,
          userStatus: 'ACTIVE',
          userIsActive: true,
        });
        expect(perms.canEditApplication).toBe(false);
        expect(perms.canSubmitApplication).toBe(false);
        expect(perms.canViewApplicationStatus).toBe(true);
        expect(perms.canAccessDashboard).toBe(false);
        expect(perms.canAcceptConsultations).toBe(false);
      }
    });

    it('unlocks full dashboard & consultation permissions for SELECTED and legacy APPROVED', () => {
      for (const status of ['SELECTED', 'APPROVED']) {
        const perms = computeAstrologerPermissions({
          onboardingStatus: status,
          userStatus: 'ACTIVE',
          userIsActive: true,
        });
        expect(perms.canEditApplication).toBe(false);
        expect(perms.canAccessDashboard).toBe(true);
        expect(perms.canAcceptConsultations).toBe(true);
        expect(perms.canGoOnline).toBe(true);
        expect(perms.canManagePricing).toBe(true);
        expect(perms.canViewEarnings).toBe(true);
      }
    });

    it('enforces 3-month reapply eligibility for REJECTED status', () => {
      const futureDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      const pastDate = new Date(Date.now() - 24 * 60 * 60 * 1000);

      const blockedReapply = computeAstrologerPermissions({
        onboardingStatus: 'REJECTED',
        userStatus: 'ACTIVE',
        userIsActive: true,
        reapplyEligibleAfter: futureDate,
      });
      expect(blockedReapply.canReapply).toBe(false);
      expect(blockedReapply.canAccessDashboard).toBe(false);

      const allowedReapply = computeAstrologerPermissions({
        onboardingStatus: 'REJECTED',
        userStatus: 'ACTIVE',
        userIsActive: true,
        reapplyEligibleAfter: pastDate,
      });
      expect(allowedReapply.canReapply).toBe(true);
    });

    it('restricts dashboard and consultations when SUSPENDED', () => {
      const perms = computeAstrologerPermissions({
        onboardingStatus: 'SUSPENDED',
        userStatus: 'ACTIVE',
        userIsActive: true,
      });
      expect(perms.canViewApplicationStatus).toBe(true);
      expect(perms.canAccessDashboard).toBe(false);
      expect(perms.canAcceptConsultations).toBe(false);
      expect(perms.canGoOnline).toBe(false);
    });
  });

  describe('evaluateAstrologerEligibility & assertAstrologerEligible (Operational Guard)', () => {
    it.each(['APPROVED', 'SELECTED'])(
      'allows consultation access when onboarding_status is %s and user is ACTIVE',
      (status) => {
        const result = evaluateAstrologerEligibility({
          onboardingStatus: status,
          userStatus: 'ACTIVE',
          userIsActive: true,
        });
        expect(result.allowed).toBe(true);
        expect(() =>
          assertAstrologerEligible({
            onboardingStatus: status,
            userStatus: 'ACTIVE',
            userIsActive: true,
          })
        ).not.toThrow();
      }
    );

    it.each(['DRAFT', 'IN_PROGRESS', 'INCOMPLETE', 'ACTION_REQUIRED', null, undefined, ''])(
      'denies operational access for onboarding_status=%s with ONBOARDING_INCOMPLETE',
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
      'PROFILE_SHORTLISTED',
      'UNDER_EVALUATION',
      'INTERVIEW_PENDING_RESULT',
      'FINAL_VERIFICATION_PENDING',
    ])('denies operational access for onboarding_status=%s with APPROVAL_PENDING', (status) => {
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

    it('denies SUSPENDED status with ACCOUNT_SUSPENDED', () => {
      expect(
        evaluateAstrologerEligibility({
          onboardingStatus: 'SUSPENDED',
          userStatus: 'ACTIVE',
          userIsActive: true,
        }).errorCode
      ).toBe(ASTROLOGER_AUTH_ERROR_CODES.ACCOUNT_SUSPENDED);

      expect(
        evaluateAstrologerEligibility({
          onboardingStatus: 'SELECTED',
          userStatus: 'SUSPENDED',
          userIsActive: true,
        }).errorCode
      ).toBe(ASTROLOGER_AUTH_ERROR_CODES.ACCOUNT_SUSPENDED);

      expect(
        evaluateAstrologerEligibility({
          onboardingStatus: 'SELECTED',
          userStatus: 'ACTIVE',
          userIsActive: false,
        }).errorCode
      ).toBe(ASTROLOGER_AUTH_ERROR_CODES.ACCOUNT_SUSPENDED);
    });

    it('denies BLOCKED status with ACCOUNT_BLOCKED (highest precedence)', () => {
      expect(
        evaluateAstrologerEligibility({
          onboardingStatus: 'SELECTED',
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
          onboardingStatus: 'SUBMITTED',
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
});
