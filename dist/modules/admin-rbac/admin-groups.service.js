"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminGroupsService = exports.AdminGroupsService = void 0;
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const admin_audit_service_1 = require("../audit/admin-audit.service");
const CRITICAL_RBAC_LOCKOUT_KEYS = [
    'rbac.groups.update',
    'rbac.users.assign_groups',
];
function slugifyGroupName(name) {
    const base = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 80);
    if (base.length < 3) {
        throw new app_error_1.BadRequestError('Group name must contain at least 3 alphanumeric characters to derive a slug.', 'INVALID_GROUP_SLUG');
    }
    return base;
}
class AdminGroupsService {
    async listPermissionsGrouped() {
        const permissions = await database_1.prisma.admin_permissions.findMany({
            orderBy: [{ module: 'asc' }, { permission_key: 'asc' }],
        });
        const byModule = {};
        const items = permissions.map((p) => {
            const dto = {
                permissionId: p.permission_id.toString(),
                key: p.permission_key,
                module: p.module,
                label: p.label,
                description: p.description,
                isSensitive: p.is_sensitive,
            };
            if (!byModule[p.module]) {
                byModule[p.module] = [];
            }
            byModule[p.module].push(dto);
            return dto;
        });
        return {
            total: items.length,
            permissions: items,
            byModule,
        };
    }
    async listGroups(query) {
        const where = {};
        if (query.isActive !== undefined) {
            where.is_active = query.isActive;
        }
        if (query.search) {
            where.OR = [
                { name: { contains: query.search, mode: 'insensitive' } },
                { slug: { contains: query.search, mode: 'insensitive' } },
                { description: { contains: query.search, mode: 'insensitive' } },
            ];
        }
        const skip = (query.page - 1) * query.limit;
        const [total, rows] = await Promise.all([
            database_1.prisma.admin_groups.count({ where }),
            database_1.prisma.admin_groups.findMany({
                where,
                skip,
                take: query.limit,
                orderBy: [{ is_system: 'desc' }, { name: 'asc' }],
                include: {
                    _count: {
                        select: {
                            admin_user_groups: true,
                            admin_group_permissions: true,
                        },
                    },
                },
            }),
        ]);
        return {
            items: rows.map((g) => ({
                groupId: g.group_id,
                slug: g.slug,
                name: g.name,
                description: g.description,
                isSystem: g.is_system,
                isActive: g.is_active,
                memberCount: g._count.admin_user_groups,
                permissionCount: g._count.admin_group_permissions,
                createdAt: g.created_at,
                updatedAt: g.updated_at,
            })),
            total,
            page: query.page,
            limit: query.limit,
            totalPages: Math.max(1, Math.ceil(total / query.limit)),
        };
    }
    async getGroupById(groupId) {
        const group = await database_1.prisma.admin_groups.findUnique({
            where: { group_id: groupId },
            include: {
                admin_group_permissions: {
                    include: { admin_permissions: true },
                },
                admin_user_groups: {
                    include: {
                        users: {
                            select: {
                                user_id: true,
                                full_name: true,
                                email: true,
                                mobile_no: true,
                                status: true,
                                is_active: true,
                            },
                        },
                    },
                    orderBy: { assigned_at: 'desc' },
                },
            },
        });
        if (!group) {
            throw new app_error_1.NotFoundError('Admin permission group not found.', 'GROUP_NOT_FOUND');
        }
        const permissions = group.admin_group_permissions
            .map((gp) => gp.admin_permissions?.permission_key)
            .filter((k) => Boolean(k))
            .sort();
        const members = group.admin_user_groups.map((m) => ({
            userId: m.users.user_id.toString(),
            fullName: m.users.full_name,
            email: m.users.email,
            mobileNo: m.users.mobile_no,
            status: m.users.status || (m.users.is_active ? 'ACTIVE' : 'INACTIVE'),
            assignedAt: m.assigned_at,
        }));
        return {
            groupId: group.group_id,
            slug: group.slug,
            name: group.name,
            description: group.description,
            isSystem: group.is_system,
            isActive: group.is_active,
            permissions,
            members,
            createdAt: group.created_at,
            updatedAt: group.updated_at,
        };
    }
    async createGroup(req, input) {
        const slug = input.slug || slugifyGroupName(input.name);
        const uniqueKeys = Array.from(new Set(input.permissionKeys)).sort();
        const existing = await database_1.prisma.admin_groups.findFirst({
            where: { OR: [{ slug }, { name: input.name }] },
            select: { group_id: true, slug: true, name: true },
        });
        if (existing) {
            throw new app_error_1.ConflictError(`An admin group with slug '${slug}' or name '${input.name}' already exists.`, 'GROUP_ALREADY_EXISTS');
        }
        const permRows = uniqueKeys.length > 0
            ? await database_1.prisma.admin_permissions.findMany({
                where: { permission_key: { in: uniqueKeys } },
                select: { permission_id: true, permission_key: true },
            })
            : [];
        if (permRows.length !== uniqueKeys.length) {
            const foundSet = new Set(permRows.map((p) => p.permission_key));
            const invalid = uniqueKeys.filter((k) => !foundSet.has(k));
            throw new app_error_1.BadRequestError(`Unknown permission key(s): ${invalid.join(', ')}`, 'INVALID_PERMISSION_KEY');
        }
        const created = await database_1.prisma.$transaction(async (tx) => {
            const group = await tx.admin_groups.create({
                data: {
                    slug,
                    name: input.name,
                    description: input.description ?? null,
                    is_system: false,
                    is_active: input.isActive,
                },
            });
            if (permRows.length > 0) {
                await tx.admin_group_permissions.createMany({
                    data: permRows.map((p) => ({
                        group_id: group.group_id,
                        permission_id: p.permission_id,
                    })),
                    skipDuplicates: true,
                });
            }
            await admin_audit_service_1.adminAuditService.record(req, {
                module: 'rbac',
                action: 'rbac.group_created',
                entityType: 'admin_group',
                entityId: group.group_id,
                after: {
                    groupId: group.group_id,
                    slug: group.slug,
                    name: group.name,
                    description: group.description,
                    isActive: group.is_active,
                    permissionKeys: uniqueKeys,
                },
            }, tx);
            return group;
        });
        return {
            groupId: created.group_id,
            slug: created.slug,
            name: created.name,
            description: created.description,
            isSystem: created.is_system,
            isActive: created.is_active,
            permissions: uniqueKeys,
            createdAt: created.created_at,
            updatedAt: created.updated_at,
        };
    }
    async updateGroup(req, groupId, input) {
        const existing = await database_1.prisma.admin_groups.findUnique({
            where: { group_id: groupId },
        });
        if (!existing) {
            throw new app_error_1.NotFoundError('Admin permission group not found.', 'GROUP_NOT_FOUND');
        }
        if (existing.is_system && input.isActive === false) {
            throw new app_error_1.ConflictError('System groups cannot be deactivated.', 'SYSTEM_GROUP_PROTECTED');
        }
        if ((input.slug && input.slug !== existing.slug) ||
            (input.name && input.name !== existing.name)) {
            const conflict = await database_1.prisma.admin_groups.findFirst({
                where: {
                    group_id: { not: groupId },
                    OR: [
                        ...(input.slug ? [{ slug: input.slug }] : []),
                        ...(input.name ? [{ name: input.name }] : []),
                    ],
                },
            });
            if (conflict) {
                throw new app_error_1.ConflictError('Another group already uses that name or slug.', 'GROUP_ALREADY_EXISTS');
            }
        }
        const updated = await database_1.prisma.$transaction(async (tx) => {
            const row = await tx.admin_groups.update({
                where: { group_id: groupId },
                data: {
                    ...(input.name !== undefined ? { name: input.name } : {}),
                    ...(input.slug !== undefined ? { slug: input.slug } : {}),
                    ...(input.description !== undefined ? { description: input.description } : {}),
                    ...(input.isActive !== undefined ? { is_active: input.isActive } : {}),
                    updated_at: new Date(),
                },
            });
            await admin_audit_service_1.adminAuditService.record(req, {
                module: 'rbac',
                action: 'rbac.group_updated',
                entityType: 'admin_group',
                entityId: groupId,
                before: {
                    slug: existing.slug,
                    name: existing.name,
                    description: existing.description,
                    isActive: existing.is_active,
                },
                after: {
                    slug: row.slug,
                    name: row.name,
                    description: row.description,
                    isActive: row.is_active,
                },
            }, tx);
            return row;
        });
        return {
            groupId: updated.group_id,
            slug: updated.slug,
            name: updated.name,
            description: updated.description,
            isSystem: updated.is_system,
            isActive: updated.is_active,
            createdAt: updated.created_at,
            updatedAt: updated.updated_at,
        };
    }
    async replaceGroupPermissions(req, groupId, permissionKeys) {
        const group = await database_1.prisma.admin_groups.findUnique({
            where: { group_id: groupId },
            include: {
                admin_group_permissions: {
                    include: { admin_permissions: true },
                },
            },
        });
        if (!group) {
            throw new app_error_1.NotFoundError('Admin permission group not found.', 'GROUP_NOT_FOUND');
        }
        const newKeys = Array.from(new Set(permissionKeys)).sort();
        const newKeySet = new Set(newKeys);
        const oldKeys = group.admin_group_permissions
            .map((gp) => gp.admin_permissions?.permission_key)
            .filter((k) => Boolean(k))
            .sort();
        const oldKeySet = new Set(oldKeys);
        const permRows = newKeys.length > 0
            ? await database_1.prisma.admin_permissions.findMany({
                where: { permission_key: { in: newKeys } },
                select: { permission_id: true, permission_key: true },
            })
            : [];
        if (permRows.length !== newKeys.length) {
            const foundSet = new Set(permRows.map((p) => p.permission_key));
            const invalid = newKeys.filter((k) => !foundSet.has(k));
            throw new app_error_1.BadRequestError(`Unknown permission key(s): ${invalid.join(', ')}`, 'INVALID_PERMISSION_KEY');
        }
        // Anti-self-lockout guard: cannot remove critical RBAC management permissions
        // from the last active group holding them.
        const removedCritical = CRITICAL_RBAC_LOCKOUT_KEYS.filter((k) => oldKeySet.has(k) && !newKeySet.has(k));
        if (removedCritical.length > 0) {
            for (const criticalKey of removedCritical) {
                const otherHolderCount = await database_1.prisma.admin_group_permissions.count({
                    where: {
                        group_id: { not: groupId },
                        admin_groups: { is_active: true },
                        admin_permissions: { permission_key: criticalKey },
                    },
                });
                if (otherHolderCount === 0) {
                    throw new app_error_1.ConflictError(`Cannot remove '${criticalKey}' from the last active group holding it (anti-lockout protection).`, 'RBAC_LOCKOUT_PREVENTED');
                }
            }
        }
        const addedKeys = newKeys.filter((k) => !oldKeySet.has(k));
        const removedKeys = oldKeys.filter((k) => !newKeySet.has(k));
        await database_1.prisma.$transaction(async (tx) => {
            await tx.admin_group_permissions.deleteMany({
                where: { group_id: groupId },
            });
            if (permRows.length > 0) {
                await tx.admin_group_permissions.createMany({
                    data: permRows.map((p) => ({
                        group_id: groupId,
                        permission_id: p.permission_id,
                    })),
                    skipDuplicates: true,
                });
            }
            await tx.admin_groups.update({
                where: { group_id: groupId },
                data: { updated_at: new Date() },
            });
            await admin_audit_service_1.adminAuditService.record(req, {
                module: 'rbac',
                action: 'rbac.group_permissions_updated',
                entityType: 'admin_group',
                entityId: groupId,
                before: { permissionKeys: oldKeys },
                after: { permissionKeys: newKeys },
                metadata: { addedKeys, removedKeys },
            }, tx);
        });
        return {
            groupId,
            permissions: newKeys,
            addedKeys,
            removedKeys,
        };
    }
    async deleteGroup(req, groupId) {
        const group = await database_1.prisma.admin_groups.findUnique({
            where: { group_id: groupId },
            include: {
                _count: { select: { admin_user_groups: true } },
            },
        });
        if (!group) {
            throw new app_error_1.NotFoundError('Admin permission group not found.', 'GROUP_NOT_FOUND');
        }
        if (group.is_system) {
            throw new app_error_1.ConflictError('System groups cannot be deleted.', 'SYSTEM_GROUP_PROTECTED');
        }
        if (group._count.admin_user_groups > 0) {
            throw new app_error_1.ConflictError('Cannot delete group while admin staff members are still assigned to it.', 'GROUP_HAS_MEMBERS');
        }
        await database_1.prisma.$transaction(async (tx) => {
            await tx.admin_groups.delete({
                where: { group_id: groupId },
            });
            await admin_audit_service_1.adminAuditService.record(req, {
                module: 'rbac',
                action: 'rbac.group_deleted',
                entityType: 'admin_group',
                entityId: groupId,
                before: {
                    groupId: group.group_id,
                    slug: group.slug,
                    name: group.name,
                    description: group.description,
                },
            }, tx);
        });
        return { deleted: true, groupId };
    }
}
exports.AdminGroupsService = AdminGroupsService;
exports.adminGroupsService = new AdminGroupsService();
