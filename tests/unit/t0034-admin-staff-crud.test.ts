import fs from 'fs';
import path from 'path';
import { prisma } from '../../src/config/database';
import { ConflictError } from '../../src/common/errors/app-error';
import { adminUsersService } from '../../src/modules/admin-rbac/admin-users.service';
import { adminAuditService } from '../../src/modules/audit/admin-audit.service';

describe('T-0034: Admin Staff CRUD, Astrologer Separation, Anti-Lockout & Session Revocation', () => {
  const mockReq = {
    user: { userId: 1n, mobileNumber: '+919999999999' },
    ip: '127.0.0.1',
    headers: { 'user-agent': 'jest-test' },
  } as any;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('createAdminUser rejects existing ASTROLOGER accounts with 409 ASTROLOGER_ACCOUNT_COLLISION (Rule 5)', async () => {
    jest.spyOn(prisma.users, 'findMany').mockResolvedValue([
      {
        user_id: 99n,
        astrologers_astrologers_user_idTousers: { astrologer_id: 55n },
        user_roles: [{ roles: { role_name: 'ASTROLOGER' } }],
      },
    ] as any);

    await expect(
      adminUsersService.createAdminUser(mockReq, {
        fullName: 'Astro User',
        email: 'astro@example.com',
        mobileNo: '+919876543210',
        password: 'StrongPassword#2026',
        groupIds: ['11111111-1111-1111-1111-111111111111'],
      })
    ).rejects.toThrow(ConflictError);
  });

  it('createAdminUser hashes password with scrypt, creates staff + groups, and never logs password in audit', async () => {
    jest.spyOn(prisma.users, 'findMany').mockResolvedValue([]);
    jest.spyOn(prisma.admin_groups, 'findMany').mockResolvedValue([
      {
        group_id: '11111111-1111-1111-1111-111111111111',
        slug: 'puja-operations',
        name: 'Puja Operations',
      },
    ] as any);
    jest.spyOn(prisma.roles, 'findFirst').mockResolvedValue({ role_id: 2n } as any);

    let capturedPasswordHash = '';
    const auditMock = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);

    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) =>
      cb({
        users: {
          create: jest.fn().mockImplementation(async ({ data }: any) => {
            capturedPasswordHash = data.password_hash;
            return {
              user_id: 500n,
              full_name: data.full_name,
              email: data.email,
              mobile_no: data.mobile_no,
              status: 'ACTIVE',
            };
          }),
        },
        admin_details: { create: jest.fn().mockResolvedValue({}) },
        user_roles: { create: jest.fn().mockResolvedValue({}) },
        admin_user_groups: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      })
    );

    const created = await adminUsersService.createAdminUser(mockReq, {
      fullName: 'Puja Ops Staff',
      email: 'puja.ops@dharmadarshan.in',
      mobileNo: '+919111111111',
      designation: 'Manager',
      department: 'Puja',
      password: 'VerySecretPassword#99',
      groupIds: ['11111111-1111-1111-1111-111111111111'],
    });

    expect(created.userId).toBe('500');
    expect(capturedPasswordHash).toMatch(/^scrypt\$/);
    expect(capturedPasswordHash).not.toContain('VerySecretPassword#99');

    const auditPayload = JSON.stringify(auditMock.mock.calls[0][1]);
    expect(auditPayload).not.toContain('VerySecretPassword#99');
    expect(auditPayload).not.toContain(capturedPasswordHash);
  });

  it('updateAdminUser prevents self-deactivation and revokes active ADMIN sessions on suspension', async () => {
    jest.spyOn(prisma.users, 'findUnique').mockResolvedValue({
      user_id: 1n,
      status: 'ACTIVE',
      admin_details: { admin_detail_id: 1n },
    } as any);

    await expect(
      adminUsersService.updateAdminUser(mockReq, 1n, { status: 'SUSPENDED' })
    ).rejects.toThrow(ConflictError);

    jest.spyOn(prisma.users, 'findUnique').mockResolvedValue({
      user_id: 2n,
      full_name: 'Staff Two',
      email: 'staff2@dharmadarshan.in',
      status: 'ACTIVE',
      admin_details: {
        admin_detail_id: 2n,
        employee_code: 'EMP-2',
        designation: 'Ops',
        department: 'Ops',
      },
      admin_user_groups_member: [],
      user_sessions: [],
    } as any);
    jest.spyOn(prisma.admin_user_groups, 'count').mockResolvedValue(1);

    const sessionRevokeMock = jest.fn().mockResolvedValue({ count: 2 });
    jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) =>
      cb({
        users: { update: jest.fn().mockResolvedValue({}) },
        admin_details: { update: jest.fn().mockResolvedValue({}) },
        user_sessions: { updateMany: sessionRevokeMock },
      })
    );

    await adminUsersService.updateAdminUser(mockReq, 2n, { status: 'SUSPENDED' });
    expect(sessionRevokeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { user_id: 2n, session_type: 'ADMIN', revoked_at: null },
      })
    );
  });

  it('assignUserGroups blocks removing RBAC admin capability from the last RBAC admin and revokes sessions on update', async () => {
    jest.spyOn(prisma.users, 'findUnique').mockResolvedValue({
      user_id: 10n,
      admin_details: { admin_detail_id: 10n },
      admin_user_groups_member: [
        { admin_groups: { group_id: 'g-super', slug: 'super-admins', name: 'Super Admins' } },
      ],
    } as any);
    jest.spyOn(prisma.admin_groups, 'findMany').mockResolvedValue([
      {
        group_id: 'g-puja',
        slug: 'puja-operations',
        name: 'Puja Operations',
        admin_group_permissions: [{ admin_permissions: { permission_key: 'poojas.read' } }],
      },
    ] as any);
    jest.spyOn(prisma.admin_user_groups, 'count').mockResolvedValueOnce(0);

    await expect(
      adminUsersService.assignUserGroups(mockReq, 10n, ['g-puja'])
    ).rejects.toThrow(ConflictError);

    jest.spyOn(prisma.admin_user_groups, 'count').mockResolvedValueOnce(1);
    const sessionRevokeMock = jest.fn().mockResolvedValue({ count: 1 });
    const auditMock = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) =>
      cb({
        admin_user_groups: {
          deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
          createMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        user_sessions: { updateMany: sessionRevokeMock },
      })
    );

    const updated = await adminUsersService.assignUserGroups(mockReq, 10n, ['g-puja']);
    expect(updated.groups.map((g) => g.slug)).toEqual(['puja-operations']);
    expect(sessionRevokeMock).toHaveBeenCalledTimes(1);
    expect(auditMock).toHaveBeenCalledWith(
      mockReq,
      expect.objectContaining({ action: 'rbac.admin_user_groups_updated' }),
      expect.anything()
    );
  });

  it('resetAdminPassword hashes new password with scrypt, revokes sessions, and omits password from audit', async () => {
    jest.spyOn(prisma.users, 'findUnique').mockResolvedValue({
      user_id: 15n,
      admin_details: { admin_detail_id: 15n },
    } as any);

    const sessionRevokeMock = jest.fn().mockResolvedValue({ count: 3 });
    const auditMock = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);
    let updatedHash = '';

    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) =>
      cb({
        users: {
          update: jest.fn().mockImplementation(async ({ data }: any) => {
            updatedHash = data.password_hash;
            return {};
          }),
        },
        user_sessions: { updateMany: sessionRevokeMock },
      })
    );

    const res = await adminUsersService.resetAdminPassword(mockReq, 15n, 'NewAdminPass#2026');
    expect(res).toEqual({ userId: '15', passwordReset: true, sessionsRevoked: true });
    expect(updatedHash).toMatch(/^scrypt\$/);
    expect(sessionRevokeMock).toHaveBeenCalledTimes(1);
    const auditStr = JSON.stringify(auditMock.mock.calls[0][1]);
    expect(auditStr).not.toContain('NewAdminPass#2026');
  });

  it('admin-users.routes.ts gates all routes with rbac.users.* requirePermission keys', () => {
    const content = fs.readFileSync(
      path.join(process.cwd(), 'src/modules/admin-rbac/admin-users.routes.ts'),
      'utf8'
    );
    expect(content).toContain("requirePermission('rbac.users.read')");
    expect(content).toContain("requirePermission('rbac.users.create')");
    expect(content).toContain("requirePermission('rbac.users.update')");
    expect(content).toContain("requirePermission('rbac.users.assign_groups')");
    expect(content).toContain("requirePermission('rbac.users.reset_password')");
  });
});
