import { Request, Response, NextFunction } from 'express';
import { UnauthorizedError } from '../../common/errors/app-error';
import { astrologerAuthService } from './astrologer-auth.service';
import { astrologerAuthRepository } from './astrologer-auth.repository';
import { assertAstrologerEligible } from './astrologer-eligibility';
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
 * Middleware that authenticates an astrologer JWT access token, validates session liveness
 * in astrologer_sessions, and enforces live APPROVED status in PostgreSQL on every request.
 *
 * Strictly rejects customer tokens and immediately invalidates suspended/blocked astrologers.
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

    // Live eligibility check: if suspended, blocked, or unapproved after login, immediately deny access
    assertAstrologerEligible({
      onboardingStatus: astro.onboarding_status,
      userStatus: user.status,
      userIsActive: user.is_active,
    });

    req.astrologerAuth = {
      astrologerId: astro.astrologer_id,
      userId: user.user_id,
      sessionId: session.id,
      mobileNumber: user.mobile_no,
      fullName: astro.display_name || astro.legal_name || user.full_name || 'Astrologer',
      approvalStatus: astro.onboarding_status || 'APPROVED',
      deviceId: session.device_id,
    };

    const userRoles = user.user_roles
      .map((ur) => ur.roles?.role_name)
      .filter((r): r is string => Boolean(r));

    req.user = {
      id: user.user_id.toString(),
      userId: user.user_id,
      sessionId: session.id,
      mobileNumber: user.mobile_no,
      role: 'ASTROLOGER',
      roles: userRoles.includes('ASTROLOGER') ? userRoles : ['ASTROLOGER', ...userRoles],
      status: user.status || 'ACTIVE',
    };

    next();
  } catch (error) {
    next(error);
  }
}
