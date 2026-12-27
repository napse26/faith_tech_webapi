import fs from 'fs';
import path from 'path';
import { prisma } from '../../src/config/database';
import { BadRequestError, ConflictError } from '../../src/common/errors/app-error';
import { adminGroupsService } from '../../src/modules/admin-rbac/admin-groups.service';
import { adminAuditService } from '../../src/modules/audit/admin-audit.service';

describe('T-0033: RBAC Group CRUD, Anti-Lockout & Audit Emission', () => {
  const mockReq = {
    user: { userId: 1n, mobileNumber: '+919999999999' },
    ip: '127.0.0.1',
    headers: { 'user-agent': 'jest-test' },
  } as any;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('listPermissionsGrouped returns permissions grouped by module', async () => {
    jest.spyOn(prisma.admin_permissions, 'findMany').mockResolvedValue([
      {
        permission_id: 1n,
        permission_key: 'poojas.read',
        module: 'poojas',
        label: 'View Puja Catalogue',
        description: null,
        is_sensitive: false,
      },
      {
        permission_id: 2n,
        permission_key: 'wallets.credit',
        module: 'wallets',
        label: 'Manual Wallet Credit',
        description: null,
        is_sensitive: true,
      },
    ] as any);

    const res = await adminGroupsService.listPermissionsGrouped();
    expect(res.total).toBe(2);
    expect(Object.keys(res.byModule)).toEqual(['poojas', 'wallets']);
    expect(res.byModule.wallets[0].isSensitive).toBe(true);
  });

  it('createGroup creates group, assigns permissions, and emits rbac.group_created audit log', async () => {
    jest.spyOn(prisma.admin_groups, 'findFirst').mockResolvedValue(null);
    jest.spyOn(prisma.admin_permissions, 'findMany').mockResolvedValue([
      { permission_id: 10n, permission_key: 'poojas.read' },
    ] as any);

    const groupCreateMock = jest.fn().mockResolvedValue({
      group_id: 'uuid-new-group',
      slug: 'puja-viewers',
      name: 'Puja Viewers',
      description: 'Read-only puja team',
      is_system: false,
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
    });
    const gpCreateManyMock = jest.fn().mockResolvedValue({ count: 1 });
    const auditMock = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);

    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) =>
      cb({
        admin_groups: { create: groupCreateMock },
        admin_group_permissions: { createMany: gpCreateManyMock },
      })
    );

    const created = await adminGroupsService.createGroup(mockReq, {
      name: 'Puja Viewers',
      description: 'Read-only puja team',
      isActive: true,
      permissionKeys: ['poojas.read'],
    });

    expect(created.slug).toBe('puja-viewers');
    expect(created.permissions).toEqual(['poojas.read']);
    expect(gpCreateManyMock).toHaveBeenCalledTimes(1);
    expect(auditMock).toHaveBeenCalledWith(
      mockReq,
      expect.objectContaining({
        module: 'rbac',
        action: 'rbac.group_created',
        entityId: 'uuid-new-group',
      }),
      expect.anything()
    );
  });

  it('createGroup rejects unknown permission keys with 400 INVALID_PERMISSION_KEY', async () => {
    jest.spyOn(prisma.admin_groups, 'findFirst').mockResolvedValue(null);
    jest.spyOn(prisma.admin_permissions, 'findMany').mockResolvedValue([]);

    await expect(
      adminGroupsService.createGroup(mockReq, {
        name: 'Bad Group',
        isActive: true,
        permissionKeys: ['nonexistent.key'],
      })
    ).rejects.toThrow(BadRequestError);
  });

  it('replaceGroupPermissions prevents removing rbac.groups.update from the last active group holding it', async () => {
    jest.spyOn(prisma.admin_groups, 'findUnique').mockResolvedValue({
      group_id: 'uuid-super',
      slug: 'super-admins',
      admin_group_permissions: [
        { admin_permissions: { permission_key: 'rbac.groups.update' } },
        { admin_permissions: { permission_key: 'poojas.read' } },
      ],
    } as any);

    jest.spyOn(prisma.admin_permissions, 'findMany').mockResolvedValue([
      { permission_id: 2n, permission_key: 'poojas.read' },
    ] as any);

    jest.spyOn(prisma.admin_group_permissions, 'count').mockResolvedValue(0);

    await expect(
      adminGroupsService.replaceGroupPermissions(mockReq, 'uuid-super', ['poojas.read'])
    ).rejects.toThrow(ConflictError);
  });

  it('replaceGroupPermissions succeeds when another active group holds critical keys and logs diff', async () => {
    jest.spyOn(prisma.admin_groups, 'findUnique').mockResolvedValue({
      group_id: 'uuid-ops',
      slug: 'ops-team',
      admin_group_permissions: [
        { admin_permissions: { permission_key: 'poojas.read' } },
      ],
    } as any);

    jest.spyOn(prisma.admin_permissions, 'findMany').mockResolvedValue([
      { permission_id: 1n, permission_key: 'poojas.manage' },
    ] as any);

    const auditMock = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) =>
      cb({
        admin_group_permissions: {
          deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
          createMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        admin_groups: {
          update: jest.fn().mockResolvedValue({}),
        },
      })
    );

    const res = await adminGroupsService.replaceGroupPermissions(mockReq, 'uuid-ops', [
      'poojas.manage',
    ]);

    expect(res.addedKeys).toEqual(['poojas.manage']);
    expect(res.removedKeys).toEqual(['poojas.read']);
    expect(auditMock).toHaveBeenCalledWith(
      mockReq,
      expect.objectContaining({
        action: 'rbac.group_permissions_updated',
        metadata: { addedKeys: ['poojas.manage'], removedKeys: ['poojas.read'] },
      }),
      expect.anything()
    );
  });

  it('deleteGroup blocks system groups and groups with active members, and deletes empty non-system groups', async () => {
    jest.spyOn(prisma.admin_groups, 'findUnique').mockResolvedValueOnce({
      group_id: 'g-sys',
      is_system: true,
      _count: { admin_user_groups: 0 },
    } as any);
    await expect(adminGroupsService.deleteGroup(mockReq, 'g-sys')).rejects.toThrow(
      ConflictError
    );

    jest.spyOn(prisma.admin_groups, 'findUnique').mockResolvedValueOnce({
      group_id: 'g-mem',
      is_system: false,
      _count: { admin_user_groups: 2 },
    } as any);
    await expect(adminGroupsService.deleteGroup(mockReq, 'g-mem')).rejects.toThrow(
      ConflictError
    );

    jest.spyOn(prisma.admin_groups, 'findUnique').mockResolvedValueOnce({
      group_id: 'g-empty',
      slug: 'temp-group',
      name: 'Temp Group',
      description: null,
      is_system: false,
      _count: { admin_user_groups: 0 },
    } as any);
    const auditMock = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) =>
      cb({
        admin_groups: { delete: jest.fn().mockResolvedValue({}) },
      })
    );

    const deleted = await adminGroupsService.deleteGroup(mockReq, 'g-empty');
    expect(deleted).toEqual({ deleted: true, groupId: 'g-empty' });
    expect(auditMock).toHaveBeenCalledWith(
      mockReq,
      expect.objectContaining({ action: 'rbac.group_deleted' }),
      expect.anything()
    );
  });

  it('admin-groups.routes.ts gates all routes with rbac.* requirePermission keys', () => {
    const content = fs.readFileSync(
      path.join(process.cwd(), 'src/modules/admin-rbac/admin-groups.routes.ts'),
      'utf8'
    );
    expect(content).toContain("requirePermission('rbac.permissions.read')");
    expect(content).toContain("requirePermission('rbac.groups.read')");
    expect(content).toContain("requirePermission('rbac.groups.create')");
    expect(content).toContain("requirePermission('rbac.groups.update')");
    expect(content).toContain("requirePermission('rbac.groups.delete')");
  });
});
