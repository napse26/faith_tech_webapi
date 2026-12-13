import { Request, Response, NextFunction } from 'express';
import { UnauthorizedError } from '../../common/errors/app-error';
import { astrologerAuthService } from './astrologer-auth.service';
import { astrologerAuthRepository } from './astrologer-auth.repository';
import {
  assertAccountCanAuthenticate,
  assertAstrologerEligible,
  computeAstrologerPermissions,
  normalizeApplicationStatus,
} from './astrologer-eligibility';
import {
  ASTROLOGER_AUTH_ERROR_CODES,
  AuthenticatedAstrologer,
} from './astrologer-auth.types';

declare global {
  namespace Express {
    interface Request {
      astrologerAuth?: AuthenticatedAstrologer;
    }
  }
}

/**
 * Authenticates an Astrologer App JWT (`typ: 'ASTROLOGER_ACCESS'`) against `astrologer_sessions`
 * and loads live `users` + `astrologers` status and server-controlled permissions.
 *
 * Allows authenticated access for DRAFT, SUBMITTED, UNDER_REVIEW, ACTION_REQUIRED,
 * PROFILE_SHORTLISTED, UNDER_EVALUATION, SELECTED/APPROVED, REJECTED, and restricted SUSPENDED
 * so astrologers can manage drafts and track application status before approval.
 * Strictly blocks BLOCKED/DELETED accounts and Customer/Admin tokens.
 */
export async function authenticateAstrologer(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(
      new UnauthorizedError(
        'Missing or malformed Authorization header.',
        'UNAUTHORIZED'
      )
    );
    return;
  }

  const token = authHeader.substring(7).trim();

  try {
    const payload = astrologerAuthService.verifyAccessToken(token);
    const astrologerId = BigInt(payload.astrologerId);
    const userId = BigInt(payload.sub);

    const [session, astro] = await Promise.all([
      astrologerAuthRepository.findSessionById(payload.sid),
      astrologerAuthRepository.findAstrologerById(astrologerId),
    ]);

    if (
      !session ||
      session.astrologer_id !== astrologerId ||
      session.revoked_at !== null ||
      session.expires_at < new Date()
    ) {
      next(
        new UnauthorizedError(
          'Session has expired or been revoked. Please log in again.',
          ASTROLOGER_AUTH_ERROR_CODES.SESSION_EXPIRED
        )
      );
      return;
    }

    if (!astro || astro.user_id !== userId) {
      next(
        new UnauthorizedError(
          'Astrologer account not found.',
          ASTROLOGER_AUTH_ERROR_CODES.ASTROLOGER_NOT_FOUND
        )
      );
      return;
    }

    const user = astro.users_astrologers_user_idTousers;

    // Account-level gate: strictly reject BLOCKED or DELETED accounts
    assertAccountCanAuthenticate({
      userStatus: user.status,
      onboardingStatus: astro.onboarding_status,
    });

    const applicationStatus = normalizeApplicationStatus(
      astro.onboarding_status,
      user.status,
      user.is_active
    );

    const permissions = computeAstrologerPermissions({
      onboardingStatus: astro.onboarding_status,
      userStatus: user.status,
      userIsActive: user.is_active,
      isVerified: astro.is_verified,
      reapplyEligibleAfter: astro.reapply_eligible_after,
    });

    const userRoles = user.user_roles
      .map((ur) => ur.roles?.role_name)
      .filter((r): r is string => Boolean(r));
    const effectiveRoles = userRoles.includes('ASTROLOGER')
      ? userRoles
      : ['ASTROLOGER', ...userRoles];

    const accountStatus = user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE');

    req.astrologerAuth = {
      astrologerId: astro.astrologer_id,
      userId: user.user_id,
      sessionId: session.id,
      mobileNumber: user.mobile_no,
      fullName: astro.display_name || astro.legal_name || user.full_name || 'Astrologer',
      accountStatus,
      applicationStatus,
      rawOnboardingStatus: astro.onboarding_status || 'DRAFT',
      approvalStatus: applicationStatus,
      permissions,
      roles: effectiveRoles,
      deviceId: session.device_id,
    };

    req.user = {
      id: user.user_id.toString(),
      userId: user.user_id,
      sessionId: session.id,
      mobileNumber: user.mobile_no,
      role: 'ASTROLOGER',
      roles: effectiveRoles,
      status: accountStatus,
      tokenType: 'ASTROLOGER_ACCESS',
    };

    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Consultation & Full Dashboard Guard (must run after `authenticateAstrologer`).
 * Strictly enforces that the astrologer's live DB status is SELECTED/APPROVED and account is ACTIVE.
 * Immediately denies consultation/dashboard APIs if a previously approved astrologer is suspended.
 */
export function requireSelectedAstrologer(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (!req.astrologerAuth) {
    next(new UnauthorizedError('Astrologer authentication required.', 'UNAUTHORIZED'));
    return;
  }

  try {
    assertAstrologerEligible({
      onboardingStatus: req.astrologerAuth.rawOnboardingStatus,
      userStatus: req.astrologerAuth.accountStatus,
      userIsActive: req.astrologerAuth.accountStatus !== 'INACTIVE',
    });
    next();
  } catch (error) {
    next(error);
  }
}
