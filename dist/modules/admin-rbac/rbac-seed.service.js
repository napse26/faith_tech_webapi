"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.syncPermissionsAndSeedGroups = syncPermissionsAndSeedGroups;
const database_1 = require("../../config/database");
const permission_catalogue_1 = require("./permission-catalogue");
async function syncPermissionsAndSeedGroups() {
    return database_1.prisma.$transaction(async (tx) => {
        const keyToId = new Map();
        for (const def of permission_catalogue_1.ADMIN_PERMISSION_CATALOGUE) {
            const upserted = await tx.admin_permissions.upsert({
                where: { permission_key: def.key },
                create: {
                    permission_key: def.key,
                    module: def.module,
                    label: def.label,
                    description: def.description,
                    is_sensitive: Boolean(def.isSensitive),
                },
                update: {
                    module: def.module,
                    label: def.label,
                    description: def.description,
                    is_sensitive: Boolean(def.isSensitive),
                },
            });
            keyToId.set(upserted.permission_key, upserted.permission_id);
        }
        const slugToGroupId = new Map();
        const legacyRoleToGroupSlugs = new Map();
        for (const grp of permission_catalogue_1.DEFAULT_ADMIN_GROUPS) {
            const groupRow = await tx.admin_groups.upsert({
                where: { slug: grp.slug },
                create: {
                    slug: grp.slug,
                    name: grp.name,
                    description: grp.description,
                    is_system: grp.isSystem,
                    is_active: true,
                },
                update: {
                    name: grp.name,
                    description: grp.description,
                    is_system: grp.isSystem,
                    updated_at: new Date(),
                },
            });
            slugToGroupId.set(grp.slug, groupRow.group_id);
            const groupPermRows = grp.permissionKeys
                .map((permKey) => keyToId.get(permKey))
                .filter((permId) => permId !== undefined)
                .map((permId) => ({
                group_id: groupRow.group_id,
                permission_id: permId,
            }));
            if (groupPermRows.length > 0) {
                await tx.admin_group_permissions.createMany({
                    data: groupPermRows,
                    skipDuplicates: true,
                });
            }
            for (const legacyRole of grp.mapsFromLegacyRoles) {
                const list = legacyRoleToGroupSlugs.get(legacyRole) || [];
                list.push(grp.slug);
                legacyRoleToGroupSlugs.set(legacyRole, list);
            }
        }
        // Backfill existing admin users (only if they have 0 group memberships yet so manual edits are preserved)
        const adminUsers = await tx.users.findMany({
            where: {
                OR: [
                    { admin_details: { isNot: null } },
                    {
                        user_roles: {
                            some: {
                                roles: {
                                    role_name: { in: Array.from(legacyRoleToGroupSlugs.keys()) },
                                },
                            },
                        },
                    },
                ],
            },
            include: {
                admin_details: { select: { is_super_admin: true } },
                user_roles: { select: { roles: { select: { role_name: true } } } },
                admin_user_groups_member: { select: { group_id: true } },
            },
        });
        let backfilledUsers = 0;
        for (const u of adminUsers) {
            if (u.admin_user_groups_member.length > 0)
                continue;
            const targetGroupIds = new Set();
            if (u.admin_details?.is_super_admin) {
                const superId = slugToGroupId.get('super-admins');
                if (superId)
                    targetGroupIds.add(superId);
            }
            for (const ur of u.user_roles) {
                const roleName = ur.roles?.role_name;
                if (!roleName)
                    continue;
                const slugs = legacyRoleToGroupSlugs.get(roleName) || [];
                for (const s of slugs) {
                    const gid = slugToGroupId.get(s);
                    if (gid)
                        targetGroupIds.add(gid);
                }
            }
            if (targetGroupIds.size > 0) {
                await tx.admin_user_groups.createMany({
                    data: Array.from(targetGroupIds).map((groupId) => ({
                        user_id: u.user_id,
                        group_id: groupId,
                    })),
                    skipDuplicates: true,
                });
                backfilledUsers++;
            }
        }
        return {
            permissionsSynced: keyToId.size,
            groupsSynced: slugToGroupId.size,
            backfilledUsers,
        };
    }, { maxWait: 10000, timeout: 60000 });
}
