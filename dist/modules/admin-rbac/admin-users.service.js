"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminUsersService = exports.AdminUsersService = void 0;
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const admin_password_util_1 = require("../admin-auth/admin-password.util");
const admin_audit_service_1 = require("../audit/admin-audit.service");
const CRITICAL_ADMIN_KEYS = ['rbac.users.assign_groups', 'rbac.groups.update'];
class AdminUsersService {
    async ensureAnotherRbacAdminRemains(excludeUserId) {
        const otherActiveRbacAdminCount = await database_1.prisma.admin_user_groups.count({
            where: {
                user_id: { not: excludeUserId },
                users: {
                    is_active: true,
                    status: { in: ['ACTIVE'] },
                },
                admin_groups: {
                    is_active: true,
                    admin_group_permissions: {
                        some: {
                            admin_permissions: {
                                permission_key: { in: CRITICAL_ADMIN_KEYS },
                            },
                        },
                    },
                },
            },
        });
        if (otherActiveRbacAdminCount === 0) {
            throw new app_error_1.ConflictError('Cannot remove RBAC management capability or deactivate the last active RBAC admin.', 'LAST_RBAC_ADMIN_PROTECTED');
        }
    }
    async listAdminUsers(query) {
        const where = {
            OR: [
                { admin_details: { isNot: null } },
                { admin_user_groups_member: { some: {} } },
            ],
        };
        if (query.status) {
            where.status = query.status;
        }
        if (query.groupId) {
            where.admin_user_groups_member = {
                some: { group_id: query.groupId },
            };
        }
        if (query.search) {
            where.AND = [
                {
                    OR: [
                        { full_name: { contains: query.search, mode: 'insensitive' } },
                        { email: { contains: query.search, mode: 'insensitive' } },
                        { mobile_no: { contains: query.search, mode: 'insensitive' } },
                        {
                            admin_details: {
                                employee_code: { contains: query.search, mode: 'insensitive' },
                            },
                        },
                    ],
                },
            ];
        }
        const skip = (query.page - 1) * query.limit;
        const [total, rows] = await Promise.all([
            database_1.prisma.users.count({ where }),
            database_1.prisma.users.findMany({
                where,
                skip,
                take: query.limit,
                orderBy: { user_id: 'desc' },
                select: {
                    user_id: true,
                    full_name: true,
                    email: true,
                    mobile_no: true,
                    status: true,
                    is_active: true,
                    created_on: true,
                    admin_details: {
                        select: {
                            employee_code: true,
                            designation: true,
                            department: true,
                            is_super_admin: true,
                        },
                    },
                    admin_user_groups_member: {
                        select: {
                            admin_groups: {
                                select: { group_id: true, slug: true, name: true, is_active: true },
                            },
                        },
                    },
                    user_sessions: {
                        where: { session_type: 'ADMIN' },
                        orderBy: { last_active_at: 'desc' },
                        take: 1,
                        select: { last_active_at: true },
                    },
                },
            }),
        ]);
        return {
            items: rows.map((u) => ({
                userId: u.user_id.toString(),
                fullName: u.full_name,
                email: u.email,
                mobileNo: u.mobile_no,
                employeeCode: u.admin_details?.employee_code ?? null,
                designation: u.admin_details?.designation ?? null,
                department: u.admin_details?.department ?? null,
                isSuperAdmin: Boolean(u.admin_details?.is_super_admin),
                status: u.status || (u.is_active ? 'ACTIVE' : 'INACTIVE'),
                totpEnabled: false,
                lastLoginAt: u.user_sessions[0]?.last_active_at ?? null,
                groups: u.admin_user_groups_member.map((g) => ({
                    id: g.admin_groups.group_id,
                    slug: g.admin_groups.slug,
                    name: g.admin_groups.name,
                    isActive: g.admin_groups.is_active,
                })),
                createdAt: u.created_on,
            })),
            total,
            page: query.page,
            limit: query.limit,
            totalPages: Math.max(1, Math.ceil(total / query.limit)),
        };
    }
    async getAdminUserById(targetUserId) {
        const user = await database_1.prisma.users.findUnique({
            where: { user_id: targetUserId },
            select: {
                user_id: true,
                full_name: true,
                email: true,
                mobile_no: true,
                status: true,
                is_active: true,
                created_on: true,
                updated_on: true,
                admin_details: true,
                admin_user_groups_member: {
                    include: {
                        admin_groups: {
                            select: { group_id: true, slug: true, name: true, is_active: true },
                        },
                    },
                },
                user_sessions: {
                    where: {
                        session_type: 'ADMIN',
                        revoked_at: null,
                        expires_at: { gt: new Date() },
                    },
                    orderBy: { last_active_at: 'desc' },
                    select: {
                        id: true,
                        device_type: true,
                        device_name: true,
                        ip_address: true,
                        last_active_at: true,
                        expires_at: true,
                        created_at: true,
                    },
                },
            },
        });
        if (!user ||
            (!user.admin_details && user.admin_user_groups_member.length === 0)) {
            throw new app_error_1.NotFoundError('Admin staff account not found.', 'ADMIN_USER_NOT_FOUND');
        }
        return {
            userId: user.user_id.toString(),
            fullName: user.full_name,
            email: user.email,
            mobileNo: user.mobile_no,
            employeeCode: user.admin_details?.employee_code ?? null,
            designation: user.admin_details?.designation ?? null,
            department: user.admin_details?.department ?? null,
            isSuperAdmin: Boolean(user.admin_details?.is_super_admin),
            status: user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE'),
            totpEnabled: false,
            groups: user.admin_user_groups_member.map((g) => ({
                id: g.admin_groups.group_id,
                slug: g.admin_groups.slug,
                name: g.admin_groups.name,
                isActive: g.admin_groups.is_active,
                assignedAt: g.assigned_at,
            })),
            activeSessions: user.user_sessions.map((s) => ({
                sessionId: s.id,
                deviceType: s.device_type,
                deviceName: s.device_name,
                ipAddress: s.ip_address,
                lastActiveAt: s.last_active_at,
                expiresAt: s.expires_at,
                createdAt: s.created_at,
            })),
            createdAt: user.created_on,
            updatedAt: user.updated_on,
        };
    }
    async createAdminUser(req, input) {
        // Reject collision with existing email/mobile or existing astrologer account (Rule 5)
        const existingUsers = await database_1.prisma.users.findMany({
            where: {
                OR: [{ email: input.email }, { mobile_no: input.mobileNo }],
            },
            include: {
                astrologers_astrologers_user_idTousers: { select: { astrologer_id: true } },
                user_roles: { include: { roles: true } },
            },
        });
        for (const u of existingUsers) {
            if (u.astrologers_astrologers_user_idTousers ||
                u.user_roles.some((ur) => ur.roles?.role_name === 'ASTROLOGER')) {
                throw new app_error_1.ConflictError('Email or mobile number belongs to an Astrologer account and cannot be used for Admin staff.', 'ASTROLOGER_ACCOUNT_COLLISION');
            }
            throw new app_error_1.ConflictError('An account with this email or mobile number already exists.', 'ADMIN_USER_ALREADY_EXISTS');
        }
        if (input.employeeCode) {
            const existingCode = await database_1.prisma.admin_details.findFirst({
                where: { employee_code: input.employeeCode },
                select: { admin_detail_id: true },
            });
            if (existingCode) {
                throw new app_error_1.ConflictError(`Employee code '${input.employeeCode}' is already assigned.`, 'EMPLOYEE_CODE_EXISTS');
            }
        }
        const uniqueGroupIds = Array.from(new Set(input.groupIds));
        const groups = await database_1.prisma.admin_groups.findMany({
            where: { group_id: { in: uniqueGroupIds }, is_active: true },
            select: { group_id: true, slug: true, name: true },
        });
        if (groups.length !== uniqueGroupIds.length) {
            throw new app_error_1.BadRequestError('One or more groupIds are invalid or inactive.', 'INVALID_GROUP_ID');
        }
        const passwordHash = await (0, admin_password_util_1.hashAdminPassword)(input.password);
        const adminRole = await database_1.prisma.roles.findFirst({
            where: { role_name: 'ADMIN' },
            select: { role_id: true },
        });
        const nameParts = input.fullName.trim().split(/\s+/);
        const firstName = nameParts[0] || input.fullName;
        const lastName = nameParts.slice(1).join(' ') || null;
        const created = await database_1.prisma.$transaction(async (tx) => {
            const user = await tx.users.create({
                data: {
                    full_name: input.fullName,
                    email: input.email,
                    mobile_no: input.mobileNo,
                    password_hash: passwordHash,
                    auth_provider: 'LOCAL',
                    is_email_verified: true,
                    is_active: true,
                    status: 'ACTIVE',
                },
            });
            await tx.admin_details.create({
                data: {
                    user_id: user.user_id,
                    employee_code: input.employeeCode ?? null,
                    first_name: firstName,
                    last_name: lastName,
                    designation: input.designation ?? null,
                    department: input.department ?? null,
                    is_super_admin: groups.some((g) => g.slug === 'super-admins'),
                },
            });
            if (adminRole) {
                await tx.user_roles.create({
                    data: {
                        user_id: user.user_id,
                        role_id: adminRole.role_id,
                    },
                });
            }
            await tx.admin_user_groups.createMany({
                data: uniqueGroupIds.map((groupId) => ({
                    user_id: user.user_id,
                    group_id: groupId,
                    assigned_by: req.user?.userId ?? null,
                })),
                skipDuplicates: true,
            });
            await admin_audit_service_1.adminAuditService.record(req, {
                module: 'rbac',
                action: 'rbac.admin_user_created',
                entityType: 'admin_user',
                entityId: user.user_id.toString(),
                after: {
                    userId: user.user_id.toString(),
                    fullName: user.full_name,
                    email: user.email,
                    mobileNo: user.mobile_no,
                    employeeCode: input.employeeCode ?? null,
                    designation: input.designation ?? null,
                    department: input.department ?? null,
                    groupSlugs: groups.map((g) => g.slug),
                },
            }, tx);
            return user;
        });
        return {
            userId: created.user_id.toString(),
            fullName: created.full_name,
            email: created.email,
            mobileNo: created.mobile_no,
            status: created.status,
            groups: groups.map((g) => ({
                id: g.group_id,
                slug: g.slug,
                name: g.name,
            })),
        };
    }
    async updateAdminUser(req, targetUserId, input) {
        const existing = await database_1.prisma.users.findUnique({
            where: { user_id: targetUserId },
            include: { admin_details: true },
        });
        if (!existing || !existing.admin_details) {
            throw new app_error_1.NotFoundError('Admin staff account not found.', 'ADMIN_USER_NOT_FOUND');
        }
        const isDeactivating = input.status !== undefined && input.status !== 'ACTIVE';
        if (isDeactivating && req.user?.userId === targetUserId) {
            throw new app_error_1.ConflictError('You cannot deactivate or suspend your own admin account.', 'SELF_DEACTIVATION_FORBIDDEN');
        }
        if (isDeactivating) {
            await this.ensureAnotherRbacAdminRemains(targetUserId);
        }
        if (input.email && input.email !== existing.email) {
            const emailTaken = await database_1.prisma.users.findFirst({
                where: { email: input.email, user_id: { not: targetUserId } },
                select: { user_id: true },
            });
            if (emailTaken) {
                throw new app_error_1.ConflictError('Email is already in use.', 'ADMIN_USER_ALREADY_EXISTS');
            }
        }
        const statusChanged = input.status !== undefined && input.status !== existing.status;
        await database_1.prisma.$transaction(async (tx) => {
            await tx.users.update({
                where: { user_id: targetUserId },
                data: {
                    ...(input.fullName !== undefined ? { full_name: input.fullName } : {}),
                    ...(input.email !== undefined ? { email: input.email } : {}),
                    ...(input.status !== undefined
                        ? {
                            status: input.status,
                            is_active: input.status === 'ACTIVE',
                        }
                        : {}),
                    updated_on: new Date(),
                },
            });
            if (input.employeeCode !== undefined ||
                input.designation !== undefined ||
                input.department !== undefined) {
                await tx.admin_details.update({
                    where: { user_id: targetUserId },
                    data: {
                        ...(input.employeeCode !== undefined
                            ? { employee_code: input.employeeCode }
                            : {}),
                        ...(input.designation !== undefined
                            ? { designation: input.designation }
                            : {}),
                        ...(input.department !== undefined
                            ? { department: input.department }
                            : {}),
                        updated_on: new Date(),
                    },
                });
            }
            if (isDeactivating) {
                await tx.user_sessions.updateMany({
                    where: {
                        user_id: targetUserId,
                        session_type: 'ADMIN',
                        revoked_at: null,
                    },
                    data: { revoked_at: new Date() },
                });
            }
            await admin_audit_service_1.adminAuditService.record(req, {
                module: 'rbac',
                action: statusChanged
                    ? 'rbac.admin_user_status_changed'
                    : 'rbac.admin_user_updated',
                entityType: 'admin_user',
                entityId: targetUserId.toString(),
                before: {
                    fullName: existing.full_name,
                    email: existing.email,
                    status: existing.status,
                    employeeCode: existing.admin_details?.employee_code ?? null,
                    designation: existing.admin_details?.designation ?? null,
                    department: existing.admin_details?.department ?? null,
                },
                after: {
                    fullName: input.fullName ?? existing.full_name,
                    email: input.email ?? existing.email,
                    status: input.status ?? existing.status,
                    employeeCode: input.employeeCode !== undefined
                        ? input.employeeCode
                        : existing.admin_details?.employee_code ?? null,
                    designation: input.designation !== undefined
                        ? input.designation
                        : existing.admin_details?.designation ?? null,
                    department: input.department !== undefined
                        ? input.department
                        : existing.admin_details?.department ?? null,
                },
            }, tx);
        });
        return this.getAdminUserById(targetUserId);
    }
    async assignUserGroups(req, targetUserId, groupIds) {
        const user = await database_1.prisma.users.findUnique({
            where: { user_id: targetUserId },
            include: {
                admin_details: true,
                admin_user_groups_member: {
                    include: {
                        admin_groups: {
                            select: { group_id: true, slug: true, name: true },
                        },
                    },
                },
            },
        });
        if (!user || !user.admin_details) {
            throw new app_error_1.NotFoundError('Admin staff account not found.', 'ADMIN_USER_NOT_FOUND');
        }
        const uniqueGroupIds = Array.from(new Set(groupIds));
        const targetGroups = await database_1.prisma.admin_groups.findMany({
            where: { group_id: { in: uniqueGroupIds }, is_active: true },
            include: {
                admin_group_permissions: {
                    include: { admin_permissions: { select: { permission_key: true } } },
                },
            },
        });
        if (targetGroups.length !== uniqueGroupIds.length) {
            throw new app_error_1.BadRequestError('One or more groupIds are invalid or inactive.', 'INVALID_GROUP_ID');
        }
        const newPermSet = new Set();
        for (const g of targetGroups) {
            for (const gp of g.admin_group_permissions) {
                if (gp.admin_permissions?.permission_key) {
                    newPermSet.add(gp.admin_permissions.permission_key);
                }
            }
        }
        const stillHasCriticalRbac = CRITICAL_ADMIN_KEYS.every((k) => newPermSet.has(k));
        if (!stillHasCriticalRbac) {
            await this.ensureAnotherRbacAdminRemains(targetUserId);
        }
        const beforeGroups = user.admin_user_groups_member.map((m) => ({
            id: m.admin_groups.group_id,
            slug: m.admin_groups.slug,
        }));
        const afterGroups = targetGroups.map((g) => ({
            id: g.group_id,
            slug: g.slug,
        }));
        await database_1.prisma.$transaction(async (tx) => {
            await tx.admin_user_groups.deleteMany({
                where: { user_id: targetUserId },
            });
            await tx.admin_user_groups.createMany({
                data: uniqueGroupIds.map((groupId) => ({
                    user_id: targetUserId,
                    group_id: groupId,
                    assigned_by: req.user?.userId ?? null,
                })),
                skipDuplicates: true,
            });
            await tx.user_sessions.updateMany({
                where: {
                    user_id: targetUserId,
                    session_type: 'ADMIN',
                    revoked_at: null,
                },
                data: { revoked_at: new Date() },
            });
            await admin_audit_service_1.adminAuditService.record(req, {
                module: 'rbac',
                action: 'rbac.admin_user_groups_updated',
                entityType: 'admin_user',
                entityId: targetUserId.toString(),
                before: { groups: beforeGroups },
                after: { groups: afterGroups },
            }, tx);
        });
        return {
            userId: targetUserId.toString(),
            groups: targetGroups.map((g) => ({
                id: g.group_id,
                slug: g.slug,
                name: g.name,
            })),
        };
    }
    async resetAdminPassword(req, targetUserId, newPassword) {
        const user = await database_1.prisma.users.findUnique({
            where: { user_id: targetUserId },
            include: { admin_details: true },
        });
        if (!user || !user.admin_details) {
            throw new app_error_1.NotFoundError('Admin staff account not found.', 'ADMIN_USER_NOT_FOUND');
        }
        const passwordHash = await (0, admin_password_util_1.hashAdminPassword)(newPassword);
        await database_1.prisma.$transaction(async (tx) => {
            await tx.users.update({
                where: { user_id: targetUserId },
                data: { password_hash: passwordHash, updated_on: new Date() },
            });
            await tx.user_sessions.updateMany({
                where: {
                    user_id: targetUserId,
                    session_type: 'ADMIN',
                    revoked_at: null,
                },
                data: { revoked_at: new Date() },
            });
            await admin_audit_service_1.adminAuditService.record(req, {
                module: 'rbac',
                action: 'rbac.admin_user_password_reset',
                entityType: 'admin_user',
                entityId: targetUserId.toString(),
                metadata: { sessionsRevoked: true },
            }, tx);
        });
        return {
            userId: targetUserId.toString(),
            passwordReset: true,
            sessionsRevoked: true,
        };
    }
}
exports.AdminUsersService = AdminUsersService;
exports.adminUsersService = new AdminUsersService();
