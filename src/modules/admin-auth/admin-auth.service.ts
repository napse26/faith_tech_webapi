import { prisma } from '../../config/database';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../common/errors/app-error';
import { ADMIN_PANEL_ROLES } from '../../common/middleware/auth.middleware';
import { sessionService } from '../sessions/session.service';
import { auditService } from '../audit/audit.service';
import { hashAdminPassword, verifyAdminPassword } from './admin-password.util';
import {
  resolveAdminPermissions,
  ResolvedAdminRbac,
} from '../admin-rbac/rbac-resolver.service';

export interface AdminProfileDto {
  userId: number;
  adminDetailId: number | null;
  username: string | null;
  fullName: string;
  email: string | null;
  mobileNumber: string;
  designation: string | null;
  department: string | null;
  isSuperAdmin: boolean;
  role: string;
  roles: string[];
  groups: Array<{ id: string; slug: string; name: string }>;
  permissions: string[];
  status: string;
}

export class AdminAuthService {
  private assertActiveAdminUser(user: {
    status: string | null;
    is_active: boolean | null;
    user_roles: Array<{ roles: { role_name: string } | null }>;
  }): string[] {
    const status = user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE');
    if (status === 'BLOCKED') {
      throw new ForbiddenError('Admin account has been blocked.', 'ACCOUNT_BLOCKED');
    }
    if (status === 'SUSPENDED' || user.is_active === false) {
      throw new ForbiddenError('Admin account has been suspended.', 'ACCOUNT_SUSPENDED');
    }

    const roles = user.user_roles
      .map((ur) => ur.roles?.role_name)
      .filter((r): r is string => Boolean(r));

    const adminRoles = roles.filter((r) => ADMIN_PANEL_ROLES.has(r));
    if (adminRoles.length === 0) {
      throw new ForbiddenError(
        'This account does not have Admin panel access.',
        'ADMIN_ROLE_REQUIRED'
      );
    }

    return adminRoles;
  }

  private mapAdminProfile(
    user: {
      user_id: bigint;
      full_name: string | null;
      mobile_no: string;
      email: string | null;
      status: string | null;
      is_active: boolean | null;
      admin_details: {
        admin_detail_id: bigint;
        employee_code: string | null;
        first_name: string | null;
        last_name: string | null;
        designation: string | null;
        department: string | null;
        is_super_admin: boolean | null;
      } | null;
    },
    adminRoles: string[],
    rbac?: ResolvedAdminRbac
  ): AdminProfileDto {
    const details = user.admin_details;
    const derivedName =
      user.full_name ||
      (details?.first_name ? `${details.first_name} ${details.last_name || ''}`.trim() : null) ||
      'Admin';

    return {
      userId: Number(user.user_id),
      adminDetailId: details ? Number(details.admin_detail_id) : null,
      username: details?.employee_code || user.email || null,
      fullName: derivedName,
      email: user.email || null,
      mobileNumber: user.mobile_no,
      designation: details?.designation || null,
      department: details?.department || null,
      isSuperAdmin: Boolean(details?.is_super_admin || adminRoles.includes('SUPER_ADMIN')),
      role: adminRoles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : adminRoles[0],
      roles: adminRoles,
      groups: rbac?.groups || [],
      permissions: rbac?.permissions || [],
      status: user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE'),
    };
  }

  /**
   * POST /api/v1/admin/auth/login
   * Authenticates an Admin Panel user using username (accepts employee_code or email) + password.
   * Issues an ADMIN_ACCESS JWT and opaque refresh token.
   */
  async loginWithPassword(
    input: {
      username: string;
      password: string;
      deviceId?: string;
      deviceType?: string;
    },
    meta: { ipAddress?: string; userAgent?: string } = {}
  ) {
    const loginIdentifier = input.username.trim();

    const user = await prisma.users.findFirst({
      where: {
        OR: [
          { email: { equals: loginIdentifier, mode: 'insensitive' } },
          {
            admin_details: {
              is: {
                employee_code: { equals: loginIdentifier, mode: 'insensitive' },
              },
            },
          },
        ],
      },
      include: {
        user_roles: {
          orderBy: { user_role_id: 'asc' },
          include: { roles: true },
        },
        admin_details: true,
      },
    });

    if (!user) {
      await auditService.log({
        eventType: 'ADMIN_LOGIN_FAILED',
        ipAddress: meta.ipAddress,
        deviceId: input.deviceId,
        status: 'FAILED',
        failureReason: 'INVALID_CREDENTIALS',
      });
      throw new UnauthorizedError('Invalid username/email or password.', 'INVALID_CREDENTIALS');
    }

    const adminRoles = this.assertActiveAdminUser(user);

    const isPasswordValid = await verifyAdminPassword(input.password, user.password_hash);
    if (!isPasswordValid) {
      await auditService.log({
        userId: user.user_id,
        eventType: 'ADMIN_LOGIN_FAILED',
        ipAddress: meta.ipAddress,
        deviceId: input.deviceId,
        status: 'FAILED',
        failureReason: 'INVALID_CREDENTIALS',
      });
      throw new UnauthorizedError('Invalid username/email or password.', 'INVALID_CREDENTIALS');
    }

    const tokens = await prisma.$transaction(async (tx) => {
      const issued = await sessionService.issueTokenPair(
        {
          userId: user.user_id,
          deviceId: input.deviceId,
          deviceType: input.deviceType || 'WEB',
          deviceName: 'Admin Web Panel',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          tokenType: 'ADMIN_ACCESS',
        },
        tx
      );

      await auditService.log(
        {
          userId: user.user_id,
          phoneNumber: user.mobile_no,
          eventType: 'ADMIN_LOGIN_SUCCESS',
          ipAddress: meta.ipAddress,
          deviceId: input.deviceId,
          status: 'SUCCESS',
        },
        tx
      );

      return issued;
    });

    const rbac = await resolveAdminPermissions(user.user_id);

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      tokenType: 'Bearer' as const,
      expiresIn: tokens.expiresIn,
      admin: this.mapAdminProfile(user, adminRoles, rbac),
    };
  }

  async refreshToken(refreshToken: string, ipAddress?: string, userAgent?: string) {
    return sessionService.rotateRefreshToken(
      refreshToken,
      ipAddress,
      userAgent,
      'ADMIN_ACCESS',
      async (userId) => {
        const user = await prisma.users.findUnique({
          where: { user_id: userId },
          include: {
            user_roles: {
              orderBy: { user_role_id: 'asc' },
              include: { roles: true },
            },
          },
        });
        if (!user) {
          throw new NotFoundError('Admin account not found.', 'ADMIN_NOT_FOUND');
        }
        this.assertActiveAdminUser(user);
      }
    );
  }

  async logout(sessionId: string, userId: bigint) {
    await sessionService.logout(sessionId, userId);
  }

  async getMe(userId: bigint): Promise<AdminProfileDto> {
    const user = await prisma.users.findUnique({
      where: { user_id: userId },
      include: {
        user_roles: {
          orderBy: { user_role_id: 'asc' },
          include: { roles: true },
        },
        admin_details: true,
      },
    });

    if (!user) {
      throw new NotFoundError('Admin account not found.', 'ADMIN_NOT_FOUND');
    }

    const adminRoles = this.assertActiveAdminUser(user);
    const rbac = await resolveAdminPermissions(user.user_id);
    return this.mapAdminProfile(user, adminRoles, rbac);
  }

  async changePassword(userId: bigint, currentPassword: string, newPassword: string) {
    if (currentPassword === newPassword) {
      throw new BadRequestError(
        'New password must be different from current password.',
        'PASSWORD_UNCHANGED'
      );
    }

    const user = await prisma.users.findUnique({
      where: { user_id: userId },
      include: {
        user_roles: {
          orderBy: { user_role_id: 'asc' },
          include: { roles: true },
        },
      },
    });

    if (!user) {
      throw new NotFoundError('Admin account not found.', 'ADMIN_NOT_FOUND');
    }

    this.assertActiveAdminUser(user);

    const isValid = await verifyAdminPassword(currentPassword, user.password_hash);
    if (!isValid) {
      throw new UnauthorizedError('Current password is incorrect.', 'INVALID_CREDENTIALS');
    }

    const newHash = await hashAdminPassword(newPassword);
    await prisma.users.update({
      where: { user_id: userId },
      data: { password_hash: newHash, updated_on: new Date() },
    });

    await auditService.log({
      userId,
      eventType: 'ADMIN_PASSWORD_CHANGED',
      status: 'SUCCESS',
    });
  }
}

export const adminAuthService = new AdminAuthService();
