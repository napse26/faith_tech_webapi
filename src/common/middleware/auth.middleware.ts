import { Request, Response, NextFunction } from 'express';
import { sessionService } from '../../modules/sessions/session.service';
import { prisma } from '../../config/database';
import { UnauthorizedError, ForbiddenError } from '../errors/app-error';

export interface AuthenticatedUser {
  id: string;
  userId: bigint;
  sessionId: string;
  mobileNumber: string;
  role: string;
  roles: string[];
  status: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(new UnauthorizedError('Missing or malformed Authorization header', 'UNAUTHORIZED'));
    return;
  }

  const token = authHeader.substring(7).trim();

  try {
    const payload = sessionService.verifyAccessToken(token);

    const userId = BigInt(payload.sub);

    // Parallelize session revocation check and user+roles lookup (cuts 1 full DB round-trip per auth request)
    const [session, user] = await Promise.all([
      prisma.user_sessions.findUnique({
        where: { id: payload.sid },
        select: { id: true, revoked_at: true, expires_at: true }
      }),
      prisma.users.findUnique({
        where: { user_id: userId },
        select: {
          user_id: true,
          mobile_no: true,
          status: true,
          is_active: true,
          user_roles: {
            select: {
              roles: {
                select: { role_name: true }
              }
            }
          }
        }
      })
    ]);

    if (!session || session.revoked_at !== null || session.expires_at < new Date()) {
      next(new UnauthorizedError('Session has been revoked or expired', 'SESSION_REVOKED'));
      return;
    }

    // Touch session activity asynchronously
    prisma.user_sessions.update({
      where: { id: session.id },
      data: { last_active_at: new Date() }
    }).catch(() => {});

    if (!user) {
      next(new UnauthorizedError('User account not found', 'USER_NOT_FOUND'));
      return;
    }

    const accountStatus = user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE');

    if (accountStatus === 'BLOCKED') {
      next(new ForbiddenError('Account has been blocked', 'ACCOUNT_BLOCKED'));
      return;
    }

    if (accountStatus === 'SUSPENDED') {
      next(new ForbiddenError('Account has been suspended', 'ACCOUNT_SUSPENDED'));
      return;
    }

    const userRoles = user.user_roles.map(ur => ur.roles?.role_name).filter(Boolean) as string[];
    const primaryRole = userRoles[0] || 'CUSTOMER';

    req.user = {
      id: user.user_id.toString(),
      userId: user.user_id,
      sessionId: payload.sid,
      mobileNumber: user.mobile_no,
      role: primaryRole,
      roles: userRoles.length > 0 ? userRoles : ['CUSTOMER'],
      status: accountStatus
    };

    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...allowedRoles: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
      return;
    }

    const userRoles = req.user.roles || [req.user.role];
    const hasRole = allowedRoles.some(role => userRoles.includes(role));

    if (!hasRole) {
      next(new ForbiddenError(`Access denied. Required roles: ${allowedRoles.join(', ')}`, 'FORBIDDEN'));
      return;
    }

    next();
  };
}

export async function optionalAuthenticate(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }

  const token = authHeader.substring(7).trim();

  try {
    const payload = sessionService.verifyAccessToken(token);

    const session = await prisma.user_sessions.findUnique({
      where: { id: payload.sid },
      select: { id: true, revoked_at: true, expires_at: true }
    });

    if (!session || session.revoked_at !== null || session.expires_at < new Date()) {
      next();
      return;
    }

    const user = await prisma.users.findUnique({
      where: { user_id: BigInt(payload.sub) },
      include: {
        user_roles: {
          include: {
            roles: true
          }
        }
      }
    });

    if (user) {
      const userRoles = user.user_roles.map(ur => ur.roles?.role_name).filter(Boolean) as string[];
      const primaryRole = userRoles[0] || 'CUSTOMER';

      req.user = {
        id: user.user_id.toString(),
        userId: user.user_id,
        sessionId: payload.sid,
        mobileNumber: user.mobile_no,
        role: primaryRole,
        roles: userRoles.length > 0 ? userRoles : ['CUSTOMER'],
        status: user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE')
      };
    }
  } catch {
    // Ignore invalid token on optional auth
  }

  next();
}
