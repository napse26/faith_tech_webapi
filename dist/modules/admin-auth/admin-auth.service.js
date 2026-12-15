"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminAuthService = exports.AdminAuthService = void 0;
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const session_service_1 = require("../sessions/session.service");
const audit_service_1 = require("../audit/audit.service");
const admin_password_util_1 = require("./admin-password.util");
class AdminAuthService {
    assertActiveAdminUser(user) {
        const status = user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE');
        if (status === 'BLOCKED') {
            throw new app_error_1.ForbiddenError('Admin account has been blocked.', 'ACCOUNT_BLOCKED');
        }
        if (status === 'SUSPENDED' || user.is_active === false) {
            throw new app_error_1.ForbiddenError('Admin account has been suspended.', 'ACCOUNT_SUSPENDED');
        }
        const roles = user.user_roles
            .map((ur) => ur.roles?.role_name)
            .filter((r) => Boolean(r));
        const adminRoles = roles.filter((r) => auth_middleware_1.ADMIN_PANEL_ROLES.has(r));
        if (adminRoles.length === 0) {
            throw new app_error_1.ForbiddenError('This account does not have Admin panel access.', 'ADMIN_ROLE_REQUIRED');
        }
        return adminRoles;
    }
    mapAdminProfile(user, adminRoles) {
        const details = user.admin_details;
        const derivedName = user.full_name ||
            (details?.first_name ? `${details.first_name} ${details.last_name || ''}`.trim() : null) ||
            'Admin';
        return {
            userId: Number(user.user_id),
            adminDetailId: details ? Number(details.admin_detail_id) : null,
            username: details?.employee_code || user.email || null,
            fullName: derivedName,
            email: user.email || null,
            mobileNumber: user.mobile_no,
            designation: details?.designation || null,
            department: details?.department || null,
            isSuperAdmin: Boolean(details?.is_super_admin || adminRoles.includes('SUPER_ADMIN')),
            role: adminRoles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : adminRoles[0],
            roles: adminRoles,
            status: user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE'),
        };
    }
    /**
     * POST /api/v1/admin/auth/login
     * Authenticates an Admin Panel user using username (accepts employee_code or email) + password.
     * Issues an ADMIN_ACCESS JWT and opaque refresh token.
     */
    async loginWithPassword(input, meta = {}) {
        const loginIdentifier = input.username.trim();
        const user = await database_1.prisma.users.findFirst({
            where: {
                OR: [
                    { email: { equals: loginIdentifier, mode: 'insensitive' } },
                    {
                        admin_details: {
                            is: {
                                employee_code: { equals: loginIdentifier, mode: 'insensitive' },
                            },
                        },
                    },
                ],
            },
            include: {
                user_roles: {
                    orderBy: { user_role_id: 'asc' },
                    include: { roles: true },
                },
                admin_details: true,
            },
        });
        if (!user) {
            await audit_service_1.auditService.log({
                eventType: 'ADMIN_LOGIN_FAILED',
                ipAddress: meta.ipAddress,
                deviceId: input.deviceId,
                status: 'FAILED',
                failureReason: 'INVALID_CREDENTIALS',
            });
            throw new app_error_1.UnauthorizedError('Invalid username/email or password.', 'INVALID_CREDENTIALS');
        }
        const adminRoles = this.assertActiveAdminUser(user);
        const isPasswordValid = await (0, admin_password_util_1.verifyAdminPassword)(input.password, user.password_hash);
        if (!isPasswordValid) {
            await audit_service_1.auditService.log({
                userId: user.user_id,
                eventType: 'ADMIN_LOGIN_FAILED',
                ipAddress: meta.ipAddress,
                deviceId: input.deviceId,
                status: 'FAILED',
                failureReason: 'INVALID_CREDENTIALS',
            });
            throw new app_error_1.UnauthorizedError('Invalid username/email or password.', 'INVALID_CREDENTIALS');
        }
        const tokens = await database_1.prisma.$transaction(async (tx) => {
            const issued = await session_service_1.sessionService.issueTokenPair({
                userId: user.user_id,
                deviceId: input.deviceId,
                deviceType: input.deviceType || 'WEB',
                deviceName: 'Admin Web Panel',
                ipAddress: meta.ipAddress,
                userAgent: meta.userAgent,
                tokenType: 'ADMIN_ACCESS',
            }, tx);
            await audit_service_1.auditService.log({
                userId: user.user_id,
                phoneNumber: user.mobile_no,
                eventType: 'ADMIN_LOGIN_SUCCESS',
                ipAddress: meta.ipAddress,
                deviceId: input.deviceId,
                status: 'SUCCESS',
            }, tx);
            return issued;
        });
        return {
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            tokenType: 'Bearer',
            expiresIn: tokens.expiresIn,
            admin: this.mapAdminProfile(user, adminRoles),
        };
    }
    async refreshToken(refreshToken, ipAddress, userAgent) {
        return session_service_1.sessionService.rotateRefreshToken(refreshToken, ipAddress, userAgent, 'ADMIN_ACCESS', async (userId) => {
            const user = await database_1.prisma.users.findUnique({
                where: { user_id: userId },
                include: {
                    user_roles: {
                        orderBy: { user_role_id: 'asc' },
                        include: { roles: true },
                    },
                },
            });
            if (!user) {
                throw new app_error_1.NotFoundError('Admin account not found.', 'ADMIN_NOT_FOUND');
            }
            this.assertActiveAdminUser(user);
        });
    }
    async logout(sessionId, userId) {
        await session_service_1.sessionService.logout(sessionId, userId);
    }
    async getMe(userId) {
        const user = await database_1.prisma.users.findUnique({
            where: { user_id: userId },
            include: {
                user_roles: {
                    orderBy: { user_role_id: 'asc' },
                    include: { roles: true },
                },
                admin_details: true,
            },
        });
        if (!user) {
            throw new app_error_1.NotFoundError('Admin account not found.', 'ADMIN_NOT_FOUND');
        }
        const adminRoles = this.assertActiveAdminUser(user);
        return this.mapAdminProfile(user, adminRoles);
    }
    async changePassword(userId, currentPassword, newPassword) {
        if (currentPassword === newPassword) {
            throw new app_error_1.BadRequestError('New password must be different from current password.', 'PASSWORD_UNCHANGED');
        }
        const user = await database_1.prisma.users.findUnique({
            where: { user_id: userId },
            include: {
                user_roles: {
                    orderBy: { user_role_id: 'asc' },
                    include: { roles: true },
                },
            },
        });
        if (!user) {
            throw new app_error_1.NotFoundError('Admin account not found.', 'ADMIN_NOT_FOUND');
        }
        this.assertActiveAdminUser(user);
        const isValid = await (0, admin_password_util_1.verifyAdminPassword)(currentPassword, user.password_hash);
        if (!isValid) {
            throw new app_error_1.UnauthorizedError('Current password is incorrect.', 'INVALID_CREDENTIALS');
        }
        const newHash = await (0, admin_password_util_1.hashAdminPassword)(newPassword);
        await database_1.prisma.users.update({
            where: { user_id: userId },
            data: { password_hash: newHash, updated_on: new Date() },
        });
        await audit_service_1.auditService.log({
            userId,
            eventType: 'ADMIN_PASSWORD_CHANGED',
            status: 'SUCCESS',
        });
    }
}
exports.AdminAuthService = AdminAuthService;
exports.adminAuthService = new AdminAuthService();
