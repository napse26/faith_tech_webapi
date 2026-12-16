import crypto from 'crypto';
import { prisma } from '../../config/database';
import {
  BadRequestError,
  ForbiddenError,
  LockedError,
  NotFoundError,
  UnauthorizedError,
} from '../../common/errors/app-error';
import { ADMIN_PANEL_ROLES } from '../../common/middleware/auth.middleware';
import { sessionService } from '../sessions/session.service';
import { auditService } from '../audit/audit.service';
import { adminAuditService } from '../audit/admin-audit.service';
import { hashAdminPassword, verifyAdminPassword } from './admin-password.util';
import { adminMailerService } from './admin-mailer.service';
import {
  buildOtpAuthUri,
  decryptTotpSecret,
  encryptTotpSecret,
  generateBase32Secret,
  generateRecoveryCodes,
  hashRecoveryCode,
  signTwoFactorChallengeToken,
  verifyTotpCode,
  verifyTwoFactorChallengeToken,
} from './admin-totp.util';
import {
  resolveAdminPermissions,
  ResolvedAdminRbac,
} from '../admin-rbac/rbac-resolver.service';

// Replay protection for recently consumed 30-second TOTP steps: `${userId}:${step}` -> expiresMs
const consumedTotpSteps = new Map<string, number>();

function checkAndMarkTotpStepUsed(userId: bigint, step: number): boolean {
  const now = Date.now();
  for (const [k, exp] of consumedTotpSteps.entries()) {
    if (exp < now) consumedTotpSteps.delete(k);
  }
  const key = `${userId.toString()}:${step}`;
  if (consumedTotpSteps.has(key)) {
    return false;
  }
  consumedTotpSteps.set(key, now + 90_000);
  return true;
}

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
  totpEnabled: boolean;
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
        totp_enabled?: boolean | null;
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
      totpEnabled: Boolean(details?.totp_enabled),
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
      await adminAuditService.record(
        {
          actorIdentifier: loginIdentifier,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
        {
          module: 'admin_auth',
          action: 'admin_auth.login_failed',
          entityType: 'admin_user',
          metadata: { reason: 'USER_NOT_FOUND', deviceId: input.deviceId ?? null },
        }
      );
      throw new UnauthorizedError('Invalid username/email or password.', 'INVALID_CREDENTIALS');
    }

    const adminRoles = this.assertActiveAdminUser(user);

    const auditCtx = {
      adminUserId: user.user_id,
      actorIdentifier: user.email || loginIdentifier,
      ipAddress: meta.ipAddress ?? null,
      userAgent: meta.userAgent ?? null,
    };

    if (user.admin_details?.locked_until && user.admin_details.locked_until > new Date()) {
      const remainingSeconds = Math.max(
        1,
        Math.ceil((user.admin_details.locked_until.getTime() - Date.now()) / 1000)
      );
      await adminAuditService.record(auditCtx, {
        module: 'admin_auth',
        action: 'admin_auth.login_failed',
        entityType: 'admin_user',
        entityId: user.user_id.toString(),
        metadata: { reason: 'ACCOUNT_LOCKED', remainingSeconds },
      });
      throw new LockedError(
        `Account is locked due to repeated failed login attempts. Try again in ${remainingSeconds} seconds.`,
        'ACCOUNT_LOCKED',
        [{ code: 'ACCOUNT_LOCKED', message: `Locked for ${remainingSeconds}s`, field: 'username' }]
      );
    }

    const isPasswordValid = await verifyAdminPassword(input.password, user.password_hash);
    if (!isPasswordValid) {
      const nextAttempts = (user.admin_details?.failed_login_attempts ?? 0) + 1;
      const shouldLock = nextAttempts >= 5;
      const lockedUntil = shouldLock ? new Date(Date.now() + 15 * 60 * 1000) : null;

      if (user.admin_details) {
        await prisma.admin_details.update({
          where: { user_id: user.user_id },
          data: {
            failed_login_attempts: nextAttempts,
            locked_until: lockedUntil,
            updated_on: new Date(),
          },
        });
      }

      await auditService.log({
        userId: user.user_id,
        eventType: 'ADMIN_LOGIN_FAILED',
        ipAddress: meta.ipAddress,
        deviceId: input.deviceId,
        status: 'FAILED',
        failureReason: shouldLock ? 'ACCOUNT_LOCKED' : 'INVALID_CREDENTIALS',
      });

      await adminAuditService.record(auditCtx, {
        module: 'admin_auth',
        action: 'admin_auth.login_failed',
        entityType: 'admin_user',
        entityId: user.user_id.toString(),
        metadata: { failedLoginAttempts: nextAttempts, locked: shouldLock },
      });

      if (shouldLock) {
        await adminAuditService.record(auditCtx, {
          module: 'admin_auth',
          action: 'admin_auth.account_locked',
          entityType: 'admin_user',
          entityId: user.user_id.toString(),
          metadata: {
            failedLoginAttempts: nextAttempts,
            lockedUntil: lockedUntil!.toISOString(),
          },
        });
        throw new LockedError(
          'Account locked for 15 minutes due to 5 consecutive failed login attempts.',
          'ACCOUNT_LOCKED',
          [{ code: 'ACCOUNT_LOCKED', message: 'Locked for 900s', field: 'username' }]
        );
      }

      throw new UnauthorizedError('Invalid username/email or password.', 'INVALID_CREDENTIALS');
    }

    if (user.admin_details?.totp_enabled) {
      await prisma.admin_details.update({
        where: { user_id: user.user_id },
        data: {
          failed_login_attempts: 0,
          locked_until: null,
          updated_on: new Date(),
        },
      });

      const challengeToken = signTwoFactorChallengeToken(
        user.user_id,
        input.deviceId,
        input.deviceType || 'WEB'
      );

      return {
        requiresTwoFactor: true as const,
        challengeToken,
        expiresIn: 300,
      };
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

      if (user.admin_details) {
        await tx.admin_details.update({
          where: { user_id: user.user_id },
          data: {
            failed_login_attempts: 0,
            locked_until: null,
            last_login_at: new Date(),
            updated_on: new Date(),
          },
        });
      }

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

      await adminAuditService.record(
        auditCtx,
        {
          module: 'admin_auth',
          action: 'admin_auth.login_success',
          entityType: 'admin_user',
          entityId: user.user_id.toString(),
          metadata: { deviceId: input.deviceId ?? null },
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

  async logout(
    sessionId: string,
    userId: bigint,
    meta: { ipAddress?: string; userAgent?: string } = {}
  ) {
    await sessionService.logout(sessionId, userId);
    await adminAuditService.record(
      {
        adminUserId: userId,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
      {
        module: 'admin_auth',
        action: 'admin_auth.logout',
        entityType: 'admin_user',
        entityId: userId.toString(),
        metadata: { sessionId },
      }
    );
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

  async changePassword(
    userId: bigint,
    currentPassword: string,
    newPassword: string,
    currentSessionId?: string,
    meta: { ipAddress?: string; userAgent?: string } = {}
  ) {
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
    await prisma.$transaction(async (tx) => {
      await tx.users.update({
        where: { user_id: userId },
        data: { password_hash: newHash, updated_on: new Date() },
      });

      await tx.user_sessions.updateMany({
        where: {
          user_id: userId,
          session_type: 'ADMIN',
          revoked_at: null,
          ...(currentSessionId ? { id: { not: currentSessionId } } : {}),
        },
        data: { revoked_at: new Date() },
      });

      await auditService.log(
        {
          userId,
          eventType: 'ADMIN_PASSWORD_CHANGED',
          status: 'SUCCESS',
        },
        tx
      );

      await adminAuditService.record(
        {
          adminUserId: userId,
          actorIdentifier: user.email || user.mobile_no,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
        {
          module: 'admin_auth',
          action: 'admin_auth.password_changed',
          entityType: 'admin_user',
          entityId: userId.toString(),
          metadata: { otherSessionsRevoked: true },
        },
        tx
      );
    });
  }

  /**
   * POST /api/v1/admin/auth/forgot-password (non-enumerating, email-only per D-0008)
   */
  async forgotPassword(
    email: string,
    meta: { ipAddress?: string; userAgent?: string } = {}
  ) {
    const normalizedEmail = email.trim().toLowerCase();
    const genericResponse = {
      message:
        'If an active admin account exists for that email, a password reset link has been sent.',
    };

    const user = await prisma.users.findFirst({
      where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
      include: {
        user_roles: { include: { roles: true } },
        admin_details: true,
      },
    });

    if (!user) {
      return genericResponse;
    }

    const status = user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE');
    const isAdmin = user.user_roles.some(
      (ur) => ur.roles?.role_name && ADMIN_PANEL_ROLES.has(ur.roles.role_name)
    );
    if (!isAdmin || status !== 'ACTIVE' || user.is_active === false) {
      return genericResponse;
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    await prisma.$transaction(async (tx) => {
      await tx.admin_password_reset_tokens.updateMany({
        where: { user_id: user.user_id, used_at: null },
        data: { used_at: new Date() },
      });

      await tx.admin_password_reset_tokens.create({
        data: {
          user_id: user.user_id,
          token_hash: tokenHash,
          expires_at: expiresAt,
          requested_ip: meta.ipAddress ?? null,
        },
      });

      await adminAuditService.record(
        {
          adminUserId: user.user_id,
          actorIdentifier: user.email || normalizedEmail,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
        {
          module: 'admin_auth',
          action: 'admin_auth.password_reset_requested',
          entityType: 'admin_user',
          entityId: user.user_id.toString(),
          metadata: { expiresAt: expiresAt.toISOString() },
        },
        tx
      );
    });

    const adminOrigin = (
      process.env.FRONTEND_ADMIN_URL?.split(',')[0] || 'http://localhost:3001'
    )
      .trim()
      .replace(/\/+$/, '');
    const resetUrl = `${adminOrigin}/reset-password?token=${rawToken}`;

    await adminMailerService.sendPasswordResetEmail({
      toEmail: user.email || normalizedEmail,
      fullName: user.full_name || 'Admin',
      resetUrl,
      expiresMinutes: 30,
    });

    return genericResponse;
  }

  /**
   * POST /api/v1/admin/auth/reset-password
   */
  async resetPassword(
    token: string,
    newPassword: string,
    meta: { ipAddress?: string; userAgent?: string } = {}
  ) {
    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');

    const tokenRecord = await prisma.admin_password_reset_tokens.findUnique({
      where: { token_hash: tokenHash },
      include: {
        users: {
          include: {
            user_roles: { include: { roles: true } },
            admin_details: true,
          },
        },
      },
    });

    if (
      !tokenRecord ||
      tokenRecord.used_at !== null ||
      tokenRecord.expires_at < new Date()
    ) {
      throw new BadRequestError(
        'Password reset link is invalid or has expired.',
        'INVALID_OR_EXPIRED_RESET_TOKEN'
      );
    }

    const user = tokenRecord.users;
    this.assertActiveAdminUser(user);

    const newHash = await hashAdminPassword(newPassword);

    await prisma.$transaction(async (tx) => {
      await tx.users.update({
        where: { user_id: user.user_id },
        data: { password_hash: newHash, updated_on: new Date() },
      });

      await tx.admin_password_reset_tokens.update({
        where: { id: tokenRecord.id },
        data: { used_at: new Date() },
      });

      if (user.admin_details) {
        await tx.admin_details.update({
          where: { user_id: user.user_id },
          data: {
            failed_login_attempts: 0,
            locked_until: null,
            updated_on: new Date(),
          },
        });
      }

      await tx.user_sessions.updateMany({
        where: {
          user_id: user.user_id,
          session_type: 'ADMIN',
          revoked_at: null,
        },
        data: { revoked_at: new Date() },
      });

      await adminAuditService.record(
        {
          adminUserId: user.user_id,
          actorIdentifier: user.email || user.mobile_no,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
        {
          module: 'admin_auth',
          action: 'admin_auth.password_reset_completed',
          entityType: 'admin_user',
          entityId: user.user_id.toString(),
          metadata: { sessionsRevoked: true, lockoutCleared: true },
        },
        tx
      );
    });

    return { reset: true };
  }

  /**
   * POST /api/v1/admin/auth/login/verify-2fa
   */
  async verifyTwoFactorLogin(
    input: { challengeToken: string; code: string },
    meta: { ipAddress?: string; userAgent?: string } = {}
  ) {
    const payload = verifyTwoFactorChallengeToken(input.challengeToken);
    const userId = BigInt(payload.sub);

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

    if (!user || !user.admin_details || !user.admin_details.totp_enabled) {
      throw new UnauthorizedError('Two-factor authentication is not active.', 'INVALID_2FA_CHALLENGE');
    }

    const adminRoles = this.assertActiveAdminUser(user);

    const auditCtx = {
      adminUserId: user.user_id,
      actorIdentifier: user.email || user.mobile_no,
      ipAddress: meta.ipAddress ?? null,
      userAgent: meta.userAgent ?? null,
    };

    if (user.admin_details.locked_until && user.admin_details.locked_until > new Date()) {
      const remainingSeconds = Math.max(
        1,
        Math.ceil((user.admin_details.locked_until.getTime() - Date.now()) / 1000)
      );
      throw new LockedError(
        `Account is locked. Try again in ${remainingSeconds} seconds.`,
        'ACCOUNT_LOCKED'
      );
    }

    let verified = false;
    let usedRecoveryHash: string | null = null;

    if (/^\d{6}$/.test(input.code.trim()) && user.admin_details.totp_secret_encrypted) {
      const secret = decryptTotpSecret(user.admin_details.totp_secret_encrypted);
      const totpRes = verifyTotpCode(secret, input.code, 1);
      if (totpRes.valid && totpRes.matchedStep !== null) {
        if (!checkAndMarkTotpStepUsed(user.user_id, totpRes.matchedStep)) {
          throw new UnauthorizedError(
            'This TOTP code has already been used. Please wait for the next code.',
            'TOTP_CODE_REPLAYED'
          );
        }
        verified = true;
      }
    }

    if (!verified && Array.isArray(user.admin_details.totp_recovery_codes)) {
      const candidateHash = hashRecoveryCode(input.code);
      const storedHashes = user.admin_details.totp_recovery_codes as string[];
      if (storedHashes.includes(candidateHash)) {
        verified = true;
        usedRecoveryHash = candidateHash;
      }
    }

    if (!verified) {
      const nextAttempts = (user.admin_details.failed_login_attempts ?? 0) + 1;
      const shouldLock = nextAttempts >= 5;
      const lockedUntil = shouldLock ? new Date(Date.now() + 15 * 60 * 1000) : null;

      await prisma.admin_details.update({
        where: { user_id: user.user_id },
        data: {
          failed_login_attempts: nextAttempts,
          locked_until: lockedUntil,
          updated_on: new Date(),
        },
      });

      await adminAuditService.record(auditCtx, {
        module: 'admin_auth',
        action: 'admin_auth.totp_challenge_failed',
        entityType: 'admin_user',
        entityId: user.user_id.toString(),
        metadata: { failedAttempts: nextAttempts, locked: shouldLock },
      });

      if (shouldLock) {
        throw new LockedError(
          'Account locked for 15 minutes due to repeated failed 2FA attempts.',
          'ACCOUNT_LOCKED'
        );
      }

      throw new UnauthorizedError('Invalid 2FA verification or recovery code.', 'INVALID_TOTP_CODE');
    }

    const remainingRecoveryCodes = usedRecoveryHash
      ? ((user.admin_details.totp_recovery_codes as string[]) || []).filter(
          (h) => h !== usedRecoveryHash
        )
      : undefined;

    const tokens = await prisma.$transaction(async (tx) => {
      const issued = await sessionService.issueTokenPair(
        {
          userId: user.user_id,
          deviceId: payload.deviceId,
          deviceType: payload.deviceType || 'WEB',
          deviceName: 'Admin Web Panel',
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          tokenType: 'ADMIN_ACCESS',
        },
        tx
      );

      await tx.admin_details.update({
        where: { user_id: user.user_id },
        data: {
          failed_login_attempts: 0,
          locked_until: null,
          last_login_at: new Date(),
          ...(remainingRecoveryCodes !== undefined
            ? { totp_recovery_codes: remainingRecoveryCodes }
            : {}),
          updated_on: new Date(),
        },
      });

      await adminAuditService.record(
        auditCtx,
        {
          module: 'admin_auth',
          action: 'admin_auth.totp_challenge_succeeded',
          entityType: 'admin_user',
          entityId: user.user_id.toString(),
          metadata: { usedRecoveryCode: Boolean(usedRecoveryHash) },
        },
        tx
      );

      return issued;
    });

    const rbac = await resolveAdminPermissions(user.user_id);

    return {
      requiresTwoFactor: false as const,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      tokenType: 'Bearer' as const,
      expiresIn: tokens.expiresIn,
      admin: this.mapAdminProfile(user, adminRoles, rbac),
    };
  }

  /**
   * POST /api/v1/admin/auth/2fa/setup
   */
  async setupTotp(
    userId: bigint,
    meta: { ipAddress?: string; userAgent?: string } = {}
  ) {
    const user = await prisma.users.findUnique({
      where: { user_id: userId },
      include: { admin_details: true },
    });

    if (!user || !user.admin_details) {
      throw new NotFoundError('Admin account not found.', 'ADMIN_NOT_FOUND');
    }

    const secret = generateBase32Secret();
    const encrypted = encryptTotpSecret(secret);
    const otpauthUri = buildOtpAuthUri({
      secret,
      accountName: user.email || user.mobile_no,
    });

    await prisma.admin_details.update({
      where: { user_id: userId },
      data: {
        totp_secret_encrypted: encrypted,
        updated_on: new Date(),
      },
    });

    await adminAuditService.record(
      {
        adminUserId: userId,
        actorIdentifier: user.email || user.mobile_no,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
      {
        module: 'admin_auth',
        action: 'admin_auth.totp_setup_initiated',
        entityType: 'admin_user',
        entityId: userId.toString(),
      }
    );

    return { secret, otpauthUri };
  }

  /**
   * POST /api/v1/admin/auth/2fa/enable
   */
  async enableTotp(
    userId: bigint,
    code: string,
    meta: { ipAddress?: string; userAgent?: string } = {}
  ) {
    const user = await prisma.users.findUnique({
      where: { user_id: userId },
      include: { admin_details: true },
    });

    if (!user || !user.admin_details || !user.admin_details.totp_secret_encrypted) {
      throw new BadRequestError(
        'TOTP setup has not been initiated yet.',
        'TOTP_SETUP_REQUIRED'
      );
    }

    const secret = decryptTotpSecret(user.admin_details.totp_secret_encrypted);
    const totpRes = verifyTotpCode(secret, code, 1);
    if (!totpRes.valid) {
      throw new BadRequestError('Invalid 6-digit TOTP code.', 'INVALID_TOTP_CODE');
    }

    const { plaintextCodes, hashedCodes } = generateRecoveryCodes(8);

    await prisma.$transaction(async (tx) => {
      await tx.admin_details.update({
        where: { user_id: userId },
        data: {
          totp_enabled: true,
          totp_enabled_at: new Date(),
          totp_recovery_codes: hashedCodes,
          updated_on: new Date(),
        },
      });

      await adminAuditService.record(
        {
          adminUserId: userId,
          actorIdentifier: user.email || user.mobile_no,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
        {
          module: 'admin_auth',
          action: 'admin_auth.totp_enabled',
          entityType: 'admin_user',
          entityId: userId.toString(),
        },
        tx
      );
    });

    return {
      totpEnabled: true,
      recoveryCodes: plaintextCodes,
    };
  }

  /**
   * POST /api/v1/admin/auth/2fa/disable
   */
  async disableTotp(
    userId: bigint,
    currentPassword: string,
    code: string,
    meta: { ipAddress?: string; userAgent?: string } = {}
  ) {
    const user = await prisma.users.findUnique({
      where: { user_id: userId },
      include: { admin_details: true },
    });

    if (!user || !user.admin_details || !user.admin_details.totp_enabled) {
      throw new BadRequestError('TOTP 2FA is not currently enabled.', 'TOTP_NOT_ENABLED');
    }

    const passwordValid = await verifyAdminPassword(currentPassword, user.password_hash);
    if (!passwordValid) {
      throw new UnauthorizedError('Current password is incorrect.', 'INVALID_CREDENTIALS');
    }

    let codeValid = false;
    if (/^\d{6}$/.test(code.trim()) && user.admin_details.totp_secret_encrypted) {
      const secret = decryptTotpSecret(user.admin_details.totp_secret_encrypted);
      codeValid = verifyTotpCode(secret, code, 1).valid;
    }
    if (!codeValid && Array.isArray(user.admin_details.totp_recovery_codes)) {
      const candidateHash = hashRecoveryCode(code);
      codeValid = (user.admin_details.totp_recovery_codes as string[]).includes(candidateHash);
    }

    if (!codeValid) {
      throw new BadRequestError('Invalid TOTP or recovery code.', 'INVALID_TOTP_CODE');
    }

    await prisma.$transaction(async (tx) => {
      await tx.admin_details.update({
        where: { user_id: userId },
        data: {
          totp_enabled: false,
          totp_secret_encrypted: null,
          totp_recovery_codes: null as any,
          totp_enabled_at: null,
          updated_on: new Date(),
        },
      });

      await adminAuditService.record(
        {
          adminUserId: userId,
          actorIdentifier: user.email || user.mobile_no,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
        {
          module: 'admin_auth',
          action: 'admin_auth.totp_disabled',
          entityType: 'admin_user',
          entityId: userId.toString(),
        },
        tx
      );
    });

    return { totpEnabled: false };
  }
}

export const adminAuthService = new AdminAuthService();
