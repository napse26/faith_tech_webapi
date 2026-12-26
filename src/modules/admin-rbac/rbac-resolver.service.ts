import { prisma } from '../../config/database';
import { appCache } from '../../common/utils/cache';

export interface AdminGroupSummary {
  id: string;
  slug: string;
  name: string;
}

export interface ResolvedAdminRbac {
  groups: AdminGroupSummary[];
  permissions: string[];
}

export async function invalidateAdminPermissionsCache(userId: bigint): Promise<void> {
  await appCache.del(`rbac:admin:${userId.toString()}`);
}

/**
 * Resolves all active RBAC permission groups and the deduplicated, sorted union
 * of permission keys for a given admin user_id (cached in Redis for 60s).
 */
export async function resolveAdminPermissions(userId: bigint): Promise<ResolvedAdminRbac> {
  const cacheKey = `rbac:admin:${userId.toString()}`;
  return appCache.getOrSet<ResolvedAdminRbac>(cacheKey, 60, async () => {
    const memberships = await prisma.admin_user_groups.findMany({
    where: {
      user_id: userId,
      admin_groups: {
        is_active: true,
      },
    },
    select: {
      admin_groups: {
        select: {
          group_id: true,
          slug: true,
          name: true,
          admin_group_permissions: {
            select: {
              admin_permissions: {
                select: {
                  permission_key: true,
                },
              },
            },
          },
        },
      },
    },
  });

  const groups: AdminGroupSummary[] = [];
  const permissionSet = new Set<string>();

  for (const membership of memberships) {
    const grp = membership.admin_groups;
    if (!grp) continue;

    groups.push({
      id: grp.group_id,
      slug: grp.slug,
      name: grp.name,
    });

    for (const gp of grp.admin_group_permissions) {
      const key = gp.admin_permissions?.permission_key;
      if (key) {
        permissionSet.add(key);
      }
    }
  }

  groups.sort((a, b) => a.slug.localeCompare(b.slug));

    return {
      groups,
      permissions: Array.from(permissionSet).sort(),
    };
  });
}
