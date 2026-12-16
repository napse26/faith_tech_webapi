import { prisma } from '../../src/config/database';
import { LockedError, UnauthorizedError } from '../../src/common/errors/app-error';
import { adminAuthService } from '../../src/modules/admin-auth/admin-auth.service';
import { hashAdminPassword } from '../../src/modules/admin-auth/admin-password.util';
import { auditService } from '../../src/modules/audit/audit.service';
import { adminAuditService } from '../../src/modules/audit/admin-audit.service';
import { sessionService } from '../../src/modules/sessions/session.service';
import * as rbacResolver from '../../src/modules/admin-rbac/rbac-resolver.service';

describe('T-0021: Admin Login Lockout, Session Revocation & Immutable Auth Audit', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('increments failed_login_attempts, locks on 5th consecutive failure with 423 ACCOUNT_LOCKED, and emits admin_audit_logs', async () => {
    const hash = await hashAdminPassword('CorrectPass#2026');
    jest.spyOn(auditService, 'log').mockResolvedValue(undefined as any);
    const adminAuditSpy = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);

    const adminUpdateMock = jest.fn().mockResolvedValue({});
    jest.spyOn(prisma.admin_details, 'update').mockImplementation(adminUpdateMock);

    // 4th failure -> increments to 4, throws 401
    jest.spyOn(prisma.users, 'findFirst').mockResolvedValueOnce({
      user_id: 1n,
      email: 'admin@dharmadarshan.in',
      mobile_no: '+919999999999',
      password_hash: hash,
      status: 'ACTIVE',
      is_active: true,
      user_roles: [{ roles: { role_name: 'ADMIN' } }],
      admin_details: { failed_login_attempts: 3, locked_until: null },
    } as any);

    await expect(
      adminAuthService.loginWithPassword(
        { username: 'admin@dharmadarshan.in', password: 'WrongPassword' },
        { ipAddress: '1.2.3.4', userAgent: 'Chrome' }
      )
    ).rejects.toThrow(UnauthorizedError);

    expect(adminUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ failed_login_attempts: 4, locked_until: null }),
      })
    );

    // 5th failure -> increments to 5, locks for 15 minutes, throws 423 ACCOUNT_LOCKED + emits admin_auth.account_locked
    jest.spyOn(prisma.users, 'findFirst').mockResolvedValueOnce({
      user_id: 1n,
      email: 'admin@dharmadarshan.in',
      mobile_no: '+919999999999',
      password_hash: hash,
      status: 'ACTIVE',
      is_active: true,
      user_roles: [{ roles: { role_name: 'ADMIN' } }],
      admin_details: { failed_login_attempts: 4, locked_until: null },
    } as any);

    await expect(
      adminAuthService.loginWithPassword(
        { username: 'admin@dharmadarshan.in', password: 'WrongPassword' },
        { ipAddress: '1.2.3.4', userAgent: 'Chrome' }
      )
    ).rejects.toThrow(LockedError);

    expect(adminAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ adminUserId: 1n, ipAddress: '1.2.3.4', userAgent: 'Chrome' }),
      expect.objectContaining({ action: 'admin_auth.account_locked' })
    );
  });

  it('rejects login when locked_until is in the future and resets counter after lock expires on valid login', async () => {
    const hash = await hashAdminPassword('CorrectPass#2026');
    jest.spyOn(auditService, 'log').mockResolvedValue(undefined as any);
    const adminAuditSpy = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);

    // Currently locked
    jest.spyOn(prisma.users, 'findFirst').mockResolvedValueOnce({
      user_id: 1n,
      email: 'admin@dharmadarshan.in',
      mobile_no: '+919999999999',
      password_hash: hash,
      status: 'ACTIVE',
      is_active: true,
      user_roles: [{ roles: { role_name: 'ADMIN' } }],
      admin_details: {
        failed_login_attempts: 5,
        locked_until: new Date(Date.now() + 60_000),
      },
    } as any);

    await expect(
      adminAuthService.loginWithPassword(
        { username: 'admin@dharmadarshan.in', password: 'CorrectPass#2026' },
        { ipAddress: '1.2.3.4', userAgent: 'Chrome' }
      )
    ).rejects.toThrow(LockedError);

    // Expired lock + valid password -> resets counter and issues tokens
    jest.spyOn(prisma.users, 'findFirst').mockResolvedValueOnce({
      user_id: 1n,
      full_name: 'Super Admin',
      email: 'admin@dharmadarshan.in',
      mobile_no: '+919999999999',
      password_hash: hash,
      status: 'ACTIVE',
      is_active: true,
      user_roles: [{ roles: { role_name: 'ADMIN' } }],
      admin_details: {
        admin_detail_id: 1n,
        employee_code: 'EMP-1',
        first_name: 'Super',
        last_name: 'Admin',
        designation: 'Admin',
        department: 'Ops',
        is_super_admin: true,
        failed_login_attempts: 5,
        locked_until: new Date(Date.now() - 10_000),
      },
    } as any);

    const txAdminUpdate = jest.fn().mockResolvedValue({});
    jest.spyOn(sessionService, 'issueTokenPair').mockResolvedValue({
      accessToken: 'acc',
      refreshToken: 'ref',
      expiresIn: 900,
    } as any);
    jest.spyOn(rbacResolver, 'resolveAdminPermissions').mockResolvedValue({
      groups: [{ id: 'g1', slug: 'super-admins', name: 'Super Admins' }],
      permissions: ['dashboard.read'],
    });
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) =>
      cb({
        admin_details: { update: txAdminUpdate },
      })
    );

    const res = await adminAuthService.loginWithPassword(
      { username: 'admin@dharmadarshan.in', password: 'CorrectPass#2026' },
      { ipAddress: '1.2.3.4', userAgent: 'Chrome' }
    );

    expect(res.accessToken).toBe('acc');
    expect(txAdminUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ failed_login_attempts: 0, locked_until: null }),
      })
    );
    expect(adminAuditSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'admin_auth.login_success' }),
      expect.anything()
    );
  });

  it('changePassword revokes all OTHER active ADMIN sessions and writes admin_auth.password_changed', async () => {
    const oldHash = await hashAdminPassword('OldPass#2026');
    jest.spyOn(prisma.users, 'findUnique').mockResolvedValue({
      user_id: 5n,
      email: 'staff@dharmadarshan.in',
      mobile_no: '+919999999991',
      password_hash: oldHash,
      status: 'ACTIVE',
      is_active: true,
      user_roles: [{ roles: { role_name: 'ADMIN' } }],
    } as any);

    jest.spyOn(auditService, 'log').mockResolvedValue(undefined as any);
    const adminAuditSpy = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);
    const revokeOtherSessionsMock = jest.fn().mockResolvedValue({ count: 2 });

    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) =>
      cb({
        users: { update: jest.fn().mockResolvedValue({}) },
        user_sessions: { updateMany: revokeOtherSessionsMock },
      })
    );

    await adminAuthService.changePassword(5n, 'OldPass#2026', 'NewPass#2026', 'current-sid', {
      ipAddress: '1.2.3.4',
      userAgent: 'Firefox',
    });

    expect(revokeOtherSessionsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          user_id: 5n,
          session_type: 'ADMIN',
          revoked_at: null,
          id: { not: 'current-sid' },
        },
      })
    );
    expect(adminAuditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ adminUserId: 5n, ipAddress: '1.2.3.4', userAgent: 'Firefox' }),
      expect.objectContaining({ action: 'admin_auth.password_changed' }),
      expect.anything()
    );
  });
});
