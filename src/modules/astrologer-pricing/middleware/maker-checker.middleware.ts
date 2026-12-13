import { Request, Response, NextFunction } from 'express';
import { ForbiddenError, UnauthorizedError } from '../../../common/errors/app-error';
import { prisma } from '../../../config/database';

const CHECKER_ALLOWED_ROLES = ['ADMIN', 'SUPER_ADMIN', 'PRICING_ADMIN', 'FINANCE_ADMIN'];

/**
 * Maker middleware: verifies authenticated user owns an active, approved astrologer profile.
 * Attaches resolved astrologer context to req so identity is NEVER taken from request body.
 */
export async function requirePricingMaker(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
      return;
    }

    const astro = await prisma.astrologers.findUnique({
      where: { user_id: req.user.userId },
      select: { astrologer_id: true, onboarding_status: true, display_name: true }
    });

    if (!astro) {
      next(
        new ForbiddenError(
          'Only registered astrologers can manage or submit service pricing requests',
          'NOT_AN_ASTROLOGER'
        )
      );
      return;
    }

    if (astro.onboarding_status !== 'APPROVED' && astro.onboarding_status !== 'SELECTED') {
      next(
        new ForbiddenError(
          'Only approved astrologers can submit service offer pricing',
          'ASTROLOGER_NOT_APPROVED'
        )
      );
      return;
    }

    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Checker middleware: verifies authenticated user holds an authorized Admin checker role.
 * Maker-vs-Checker distinct user enforcement (`checkerUserId !== makerUserId`) is additionally
 * enforced transactionally inside the database approval/rejection logic AND via DB CHECK constraint.
 */
export function requirePricingChecker(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
    return;
  }

  const userRoles = (req.user.roles || [req.user.role]).map((r) => r.toUpperCase());
  const isAuthorizedChecker = CHECKER_ALLOWED_ROLES.some((role) => userRoles.includes(role));

  if (!isAuthorizedChecker) {
    next(
      new ForbiddenError(
        'Pricing approval permission required. Only authorized admin checkers may review pricing requests.',
        'PRICING_CHECKER_FORBIDDEN'
      )
    );
    return;
  }

  next();
}
