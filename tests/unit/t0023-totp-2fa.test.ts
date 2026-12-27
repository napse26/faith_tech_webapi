import { prisma } from '../../src/config/database';
import { LockedError, UnauthorizedError } from '../../src/common/errors/app-error';
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateBase32Secret,
  generateRecoveryCodes,
  generateTotpCode,
  signTwoFactorChallengeToken,
  verifyTotpCode,
} from '../../src/modules/admin-auth/admin-totp.util';
import { adminAuthService } from '../../src/modules/admin-auth/admin-auth.service';
import { hashAdminPassword } from '../../src/modules/admin-auth/admin-password.util';
import { adminAuditService } from '../../src/modules/audit/admin-audit.service';
import { sessionService } from '../../src/modules/sessions/session.service';
import { authenticateAdmin } from '../../src/common/middleware/auth.middleware';
import * as rbacResolver from '../../src/modules/admin-rbac/rbac-resolver.service';

describe('T-0023: Optional RFC 6238 TOTP 2FA Backend', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('encrypts/decrypts Base32 TOTP secret with AES-256-GCM and verifies RFC 6238 6-digit code', () => {
    const secret = generateBase32Secret();
    const encrypted = encryptTotpSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(decryptTotpSecret(encrypted)).toBe(secret);

    const now = Date.now();
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, 1, now).valid).toBe(true);
    expect(verifyTotpCode(secret, '000000', 1, now).valid).toBe(false);
  });

  it('loginWithPassword returns requiresTwoFactor + challengeToken without issuing ADMIN_ACCESS when totp_enabled=true', async () => {
    const hash = await hashAdminPassword('StrongPass#2026');
    const issueSpy = jest.spyOn(sessionService, 'issueTokenPair');

    jest.spyOn(prisma.users, 'findFirst').mockResolvedValue({
      user_id: 7n,
      email: 'admin@dharmadarshan.in',
      mobile_no: '+919999999907',
      password_hash: hash,
      status: 'ACTIVE',
      is_active: true,
      user_roles: [{ roles: { role_name: 'ADMIN' } }],
      admin_details: {
        totp_enabled: true,
        failed_login_attempts: 0,
        locked_until: null,
      },
    } as any);
    jest.spyOn(prisma.admin_details, 'update').mockResolvedValue({} as any);

    const res: any = await adminAuthService.loginWithPassword({
      username: 'admin@dharmadarshan.in',
      password: 'StrongPass#2026',
    });

    expect(res.requiresTwoFactor).toBe(true);
    expect(typeof res.challengeToken).toBe('string');
    expect(issueSpy).not.toHaveBeenCalled();

    // Challenge token must be rejected by authenticateAdmin on protected routes
    const nextMock = jest.fn();
    await authenticateAdmin(
      { headers: { authorization: `Bearer ${res.challengeToken}` } } as any,
      {} as any,
      nextMock
    );
    expect(nextMock.mock.calls[0][0]).toBeInstanceOf(UnauthorizedError);
    expect(nextMock.mock.calls[0][0].errorCode).toBe('INVALID_ACCESS_TOKEN');
  });

  it('verifyTwoFactorLogin verifies TOTP, blocks replay, and consumes recovery code atomically', async () => {
    const secret = generateBase32Secret();
    const encrypted = encryptTotpSecret(secret);
    const { plaintextCodes, hashedCodes } = generateRecoveryCodes(8);
    expect(plaintextCodes).toHaveLength(8);

    const challenge = signTwoFactorChallengeToken(33n, 'dev-1', 'WEB');
    jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);
    jest.spyOn(sessionService, 'issueTokenPair').mockResolvedValue({
      accessToken: 'admin-jwt',
      refreshToken: 'ref-tok',
      expiresIn: 900,
    } as any);
    jest.spyOn(rbacResolver, 'resolveAdminPermissions').mockResolvedValue({
      groups: [{ id: 'g1', slug: 'super-admins', name: 'Super Admins' }],
      permissions: ['dashboard.read'],
    });

    const userRecord = {
      user_id: 33n,
      full_name: '2FA Admin',
      email: '2fa@dharmadarshan.in',
      mobile_no: '+919999999933',
      status: 'ACTIVE',
      is_active: true,
      user_roles: [{ roles: { role_name: 'ADMIN' } }],
      admin_details: {
        admin_detail_id: 33n,
        employee_code: 'EMP-33',
        first_name: '2FA',
        last_name: 'Admin',
        designation: 'Lead',
        department: 'Security',
        is_super_admin: true,
        totp_enabled: true,
        totp_secret_encrypted: encrypted,
        totp_recovery_codes: hashedCodes,
        failed_login_attempts: 0,
        locked_until: null,
      },
    };

    jest.spyOn(prisma.users, 'findUnique').mockResolvedValue(userRecord as any);
    const txAdminUpdate = jest.fn().mockResolvedValue({});
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) =>
      cb({ admin_details: { update: txAdminUpdate } })
    );

    const code = generateTotpCode(secret);
    const loginRes = await adminAuthService.verifyTwoFactorLogin({
      challengeToken: challenge,
      code,
    });
    expect(loginRes.accessToken).toBe('admin-jwt');
    expect(loginRes.admin.totpEnabled).toBe(true);

    // Replaying the same TOTP code step must fail
    await expect(
      adminAuthService.verifyTwoFactorLogin({
        challengeToken: challenge,
        code,
      })
    ).rejects.toThrow(UnauthorizedError);

    // Recovery code works and removes that hash atomically
    await adminAuthService.verifyTwoFactorLogin({
      challengeToken: challenge,
      code: plaintextCodes[0],
    });
    const lastUpdateCall = txAdminUpdate.mock.calls[txAdminUpdate.mock.calls.length - 1][0];
    expect(lastUpdateCall.data.totp_recovery_codes).toHaveLength(7);
  });

  it('verifyTwoFactorLogin locks account after 5th failed 2FA attempt', async () => {
    const secret = generateBase32Secret();
    const challenge = signTwoFactorChallengeToken(44n);
    jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);
    jest.spyOn(prisma.admin_details, 'update').mockResolvedValue({} as any);

    jest.spyOn(prisma.users, 'findUnique').mockResolvedValue({
      user_id: 44n,
      email: 'lock@dharmadarshan.in',
      mobile_no: '+919999999944',
      status: 'ACTIVE',
      is_active: true,
      user_roles: [{ roles: { role_name: 'ADMIN' } }],
      admin_details: {
        totp_enabled: true,
        totp_secret_encrypted: encryptTotpSecret(secret),
        totp_recovery_codes: [],
        failed_login_attempts: 4,
        locked_until: null,
      },
    } as any);

    await expect(
      adminAuthService.verifyTwoFactorLogin({
        challengeToken: challenge,
        code: '999999',
      })
    ).rejects.toThrow(LockedError);
  });
});
