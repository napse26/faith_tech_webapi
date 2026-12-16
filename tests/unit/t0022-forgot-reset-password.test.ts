import crypto from 'crypto';
import { prisma } from '../../src/config/database';
import { BadRequestError } from '../../src/common/errors/app-error';
import { adminAuthService } from '../../src/modules/admin-auth/admin-auth.service';
import { adminMailerService } from '../../src/modules/admin-auth/admin-mailer.service';
import { adminAuditService } from '../../src/modules/audit/admin-audit.service';

describe('T-0022: Admin Non-SMS Forgot & Reset Password Lifecycle', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('forgotPassword returns generic 200 without revealing account existence', async () => {
    jest.spyOn(prisma.users, 'findFirst').mockResolvedValue(null);
    const mailerSpy = jest
      .spyOn(adminMailerService, 'sendPasswordResetEmail')
      .mockResolvedValue();

    const res = await adminAuthService.forgotPassword('nobody@dharmadarshan.in', {
      ipAddress: '127.0.0.1',
    });

    expect(res.message).toContain('If an active admin account exists');
    expect(mailerSpy).not.toHaveBeenCalled();
  });

  it('forgotPassword invalidates prior unused tokens, stores SHA-256 hash, dispatches email, and audits', async () => {
    jest.spyOn(prisma.users, 'findFirst').mockResolvedValue({
      user_id: 12n,
      full_name: 'Finance Lead',
      email: 'finance@dharmadarshan.in',
      status: 'ACTIVE',
      is_active: true,
      user_roles: [{ roles: { role_name: 'ADMIN' } }],
    } as any);

    const updateManyMock = jest.fn().mockResolvedValue({ count: 1 });
    let storedHash = '';
    const createMock = jest.fn().mockImplementation(async ({ data }: any) => {
      storedHash = data.token_hash;
      return { id: 'tok-1' };
    });
    const auditMock = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);
    const mailerSpy = jest
      .spyOn(adminMailerService, 'sendPasswordResetEmail')
      .mockResolvedValue();

    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) =>
      cb({
        admin_password_reset_tokens: {
          updateMany: updateManyMock,
          create: createMock,
        },
      })
    );

    await adminAuthService.forgotPassword('finance@dharmadarshan.in', {
      ipAddress: '10.0.0.5',
      userAgent: 'Chrome',
    });

    expect(updateManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: { user_id: 12n, used_at: null } })
    );
    expect(mailerSpy).toHaveBeenCalledTimes(1);
    const sentUrl = mailerSpy.mock.calls[0][0].resetUrl;
    const rawToken = new URL(sentUrl).searchParams.get('token')!;
    expect(rawToken.length).toBeGreaterThanOrEqual(64);
    expect(storedHash).toBe(crypto.createHash('sha256').update(rawToken).digest('hex'));
    expect(auditMock).toHaveBeenCalledWith(
      expect.objectContaining({ adminUserId: 12n }),
      expect.objectContaining({ action: 'admin_auth.password_reset_requested' }),
      expect.anything()
    );
  });

  it('resetPassword rejects expired or already-used tokens with 400 INVALID_OR_EXPIRED_RESET_TOKEN', async () => {
    jest.spyOn(prisma.admin_password_reset_tokens, 'findUnique').mockResolvedValueOnce({
      id: 'tok-used',
      used_at: new Date(),
      expires_at: new Date(Date.now() + 60_000),
    } as any);

    await expect(
      adminAuthService.resetPassword('a'.repeat(64), 'StrongPass#2026')
    ).rejects.toThrow(BadRequestError);

    jest.spyOn(prisma.admin_password_reset_tokens, 'findUnique').mockResolvedValueOnce({
      id: 'tok-expired',
      used_at: null,
      expires_at: new Date(Date.now() - 60_000),
    } as any);

    await expect(
      adminAuthService.resetPassword('b'.repeat(64), 'StrongPass#2026')
    ).rejects.toThrow(BadRequestError);
  });

  it('resetPassword updates scrypt hash, marks token used, clears lockout, revokes all ADMIN sessions, and audits', async () => {
    jest.spyOn(prisma.admin_password_reset_tokens, 'findUnique').mockResolvedValue({
      id: 'tok-valid',
      used_at: null,
      expires_at: new Date(Date.now() + 15 * 60_000),
      users: {
        user_id: 21n,
        email: 'ops@dharmadarshan.in',
        mobile_no: '+919999999921',
        status: 'ACTIVE',
        is_active: true,
        user_roles: [{ roles: { role_name: 'ADMIN' } }],
        admin_details: { admin_detail_id: 21n },
      },
    } as any);

    let newHash = '';
    const tokenUpdateMock = jest.fn().mockResolvedValue({});
    const detailsUpdateMock = jest.fn().mockResolvedValue({});
    const sessionRevokeMock = jest.fn().mockResolvedValue({ count: 3 });
    const auditMock = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);

    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) =>
      cb({
        users: {
          update: jest.fn().mockImplementation(async ({ data }: any) => {
            newHash = data.password_hash;
            return {};
          }),
        },
        admin_password_reset_tokens: { update: tokenUpdateMock },
        admin_details: { update: detailsUpdateMock },
        user_sessions: { updateMany: sessionRevokeMock },
      })
    );

    const res = await adminAuthService.resetPassword('c'.repeat(64), 'StrongPass#2026', {
      ipAddress: '10.0.0.9',
    });

    expect(res).toEqual({ reset: true });
    expect(newHash).toMatch(/^scrypt\$/);
    expect(tokenUpdateMock).toHaveBeenCalledTimes(1);
    expect(detailsUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ failed_login_attempts: 0, locked_until: null }),
      })
    );
    expect(sessionRevokeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { user_id: 21n, session_type: 'ADMIN', revoked_at: null },
      })
    );
    expect(auditMock).toHaveBeenCalledWith(
      expect.objectContaining({ adminUserId: 21n }),
      expect.objectContaining({ action: 'admin_auth.password_reset_completed' }),
      expect.anything()
    );
  });
});
