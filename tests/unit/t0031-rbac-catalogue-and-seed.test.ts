import {
  ADMIN_PERMISSION_CATALOGUE,
  ALL_PERMISSION_KEYS,
  DEFAULT_ADMIN_GROUPS,
} from '../../src/modules/admin-rbac/permission-catalogue';
import { syncPermissionsAndSeedGroups } from '../../src/modules/admin-rbac/rbac-seed.service';
import { prisma } from '../../src/config/database';

describe('T-0031: Canonical Permission Catalogue & Group RBAC Seed', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('defines unique canonical permission keys and valid module mappings for all default groups', () => {
    const keySet = new Set(ALL_PERMISSION_KEYS);
    expect(keySet.size).toBe(ADMIN_PERMISSION_CATALOGUE.length);
    expect(DEFAULT_ADMIN_GROUPS.length).toBe(6);

    for (const grp of DEFAULT_ADMIN_GROUPS) {
      expect(grp.permissionKeys.length).toBeGreaterThan(0);
      for (const k of grp.permissionKeys) {
        expect(keySet.has(k)).toBe(true);
      }
    }

    const superGroup = DEFAULT_ADMIN_GROUPS.find((g) => g.slug === 'super-admins');
    expect(superGroup?.permissionKeys.length).toBe(ALL_PERMISSION_KEYS.length);
  });

  it('idempotently syncs permissions, seeds 6 groups, and backfills existing admins without overwriting existing memberships', async () => {
    let nextPermId = 1n;
    const permUpsertMock = jest.fn().mockImplementation(async ({ where }: any) => ({
      permission_id: nextPermId++,
      permission_key: where.permission_key,
    }));
    const groupUpsertMock = jest.fn().mockImplementation(async ({ where }: any) => ({
      group_id: `uuid-${where.slug}`,
      slug: where.slug,
    }));
    const groupPermCreateManyMock = jest.fn().mockResolvedValue({ count: 1 });
    const userGroupsCreateManyMock = jest.fn().mockResolvedValue({ count: 1 });

    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) => {
      return cb({
        admin_permissions: { upsert: permUpsertMock },
        admin_groups: { upsert: groupUpsertMock },
        admin_group_permissions: { createMany: groupPermCreateManyMock },
        users: {
          findMany: jest.fn().mockResolvedValue([
            {
              user_id: 1n,
              admin_details: { is_super_admin: true },
              user_roles: [{ roles: { role_name: 'SUPER_ADMIN' } }],
              admin_user_groups_member: [],
            },
            {
              user_id: 2n,
              admin_details: { is_super_admin: false },
              user_roles: [{ roles: { role_name: 'FINANCE_ADMIN' } }],
              admin_user_groups_member: [{ group_id: 'custom-existing-group' }],
            },
          ]),
        },
        admin_user_groups: { createMany: userGroupsCreateManyMock },
      });
    });

    const summary = await syncPermissionsAndSeedGroups();

    expect(summary.permissionsSynced).toBe(ADMIN_PERMISSION_CATALOGUE.length);
    expect(summary.groupsSynced).toBe(6);
    expect(summary.backfilledUsers).toBe(1);
    expect(userGroupsCreateManyMock).toHaveBeenCalledTimes(1);
    expect(userGroupsCreateManyMock).toHaveBeenCalledWith({
      data: [{ user_id: 1n, group_id: 'uuid-super-admins' }],
      skipDuplicates: true,
    });
  });
});
