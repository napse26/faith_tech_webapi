"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.invalidateAdminPermissionsCache = invalidateAdminPermissionsCache;
exports.resolveAdminPermissions = resolveAdminPermissions;
const database_1 = require("../../config/database");
const cache_1 = require("../../common/utils/cache");
async function invalidateAdminPermissionsCache(userId) {
    await cache_1.appCache.del(`rbac:admin:${userId.toString()}`);
}
/**
 * Resolves all active RBAC permission groups and the deduplicated, sorted union
 * of permission keys for a given admin user_id (cached in Redis for 60s).
 */
async function resolveAdminPermissions(userId) {
    const cacheKey = `rbac:admin:${userId.toString()}`;
    return cache_1.appCache.getOrSet(cacheKey, 60, async () => {
        const memberships = await database_1.prisma.admin_user_groups.findMany({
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
        const groups = [];
        const permissionSet = new Set();
        for (const membership of memberships) {
            const grp = membership.admin_groups;
            if (!grp)
                continue;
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
