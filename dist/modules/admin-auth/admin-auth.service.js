"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminAuthService = exports.AdminAuthService = void 0;
const crypto_1 = __importDefault(require("crypto"));
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const session_service_1 = require("../sessions/session.service");
const audit_service_1 = require("../audit/audit.service");
const admin_audit_service_1 = require("../audit/admin-audit.service");
const admin_password_util_1 = require("./admin-password.util");
const admin_mailer_service_1 = require("./admin-mailer.service");
const admin_totp_util_1 = require("./admin-totp.util");
const rbac_resolver_service_1 = require("../admin-rbac/rbac-resolver.service");
// Replay protection for recently consumed 30-second TOTP steps: `${userId}:${step}` -> expiresMs
const consumedTotpSteps = new Map();
function checkAndMarkTotpStepUsed(userId, step) {
    const now = Date.now();
    for (const [k, exp] of consumedTotpSteps.entries()) {
        if (exp < now)
            consumedTotpSteps.delete(k);
    }
    const key = `${userId.toString()}:${step}`;
    if (consumedTotpSteps.has(key)) {
        return false;
    }
    consumedTotpSteps.set(key, now + 90_000);
    return true;
}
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
    mapAdminProfile(user, adminRoles, rbac) {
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
            groups: rbac?.groups || [],
            permissions: rbac?.permissions || [],
            totpEnabled: Boolean(details?.totp_enabled),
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
            await admin_audit_service_1.adminAuditService.record({
                actorIdentifier: loginIdentifier,
                ipAddress: meta.ipAddress ?? null,
                userAgent: meta.userAgent ?? null,
            }, {
                module: 'admin_auth',
                action: 'admin_auth.login_failed',
                entityType: 'admin_user',
                metadata: { reason: 'USER_NOT_FOUND', deviceId: input.deviceId ?? null },
            });
            throw new app_error_1.UnauthorizedError('Invalid username/email or password.', 'INVALID_CREDENTIALS');
        }
        const adminRoles = this.assertActiveAdminUser(user);
        const auditCtx = {
            adminUserId: user.user_id,
            actorIdentifier: user.email || loginIdentifier,
            ipAddress: meta.ipAddress ?? null,
            userAgent: meta.userAgent ?? null,
        };
        if (user.admin_details?.locked_until && user.admin_details.locked_until > new Date()) {
            const remainingSeconds = Math.max(1, Math.ceil((user.admin_details.locked_until.getTime() - Date.now()) / 1000));
            await admin_audit_service_1.adminAuditService.record(auditCtx, {
                module: 'admin_auth',
                action: 'admin_auth.login_failed',
                entityType: 'admin_user',
                entityId: user.user_id.toString(),
                metadata: { reason: 'ACCOUNT_LOCKED', remainingSeconds },
            });
            throw new app_error_1.LockedError(`Account is locked due to repeated failed login attempts. Try again in ${remainingSeconds} seconds.`, 'ACCOUNT_LOCKED', [{ code: 'ACCOUNT_LOCKED', message: `Locked for ${remainingSeconds}s`, field: 'username' }]);
        }
        const isPasswordValid = await (0, admin_password_util_1.verifyAdminPassword)(input.password, user.password_hash);
        if (!isPasswordValid) {
            const nextAttempts = (user.admin_details?.failed_login_attempts ?? 0) + 1;
            const shouldLock = nextAttempts >= 5;
            const lockedUntil = shouldLock ? new Date(Date.now() + 15 * 60 * 1000) : null;
            if (user.admin_details) {
                await database_1.prisma.admin_details.update({
                    where: { user_id: user.user_id },
                    data: {
                        failed_login_attempts: nextAttempts,
                        locked_until: lockedUntil,
                        updated_on: new Date(),
                    },
                });
            }
            await audit_service_1.auditService.log({
                userId: user.user_id,
                eventType: 'ADMIN_LOGIN_FAILED',
                ipAddress: meta.ipAddress,
                deviceId: input.deviceId,
                status: 'FAILED',
                failureReason: shouldLock ? 'ACCOUNT_LOCKED' : 'INVALID_CREDENTIALS',
            });
            await admin_audit_service_1.adminAuditService.record(auditCtx, {
                module: 'admin_auth',
                action: 'admin_auth.login_failed',
                entityType: 'admin_user',
                entityId: user.user_id.toString(),
                metadata: { failedLoginAttempts: nextAttempts, locked: shouldLock },
            });
            if (shouldLock) {
                await admin_audit_service_1.adminAuditService.record(auditCtx, {
                    module: 'admin_auth',
                    action: 'admin_auth.account_locked',
                    entityType: 'admin_user',
                    entityId: user.user_id.toString(),
                    metadata: {
                        failedLoginAttempts: nextAttempts,
                        lockedUntil: lockedUntil.toISOString(),
                    },
                });
                throw new app_error_1.LockedError('Account locked for 15 minutes due to 5 consecutive failed login attempts.', 'ACCOUNT_LOCKED', [{ code: 'ACCOUNT_LOCKED', message: 'Locked for 900s', field: 'username' }]);
            }
            throw new app_error_1.UnauthorizedError('Invalid username/email or password.', 'INVALID_CREDENTIALS');
        }
        if (user.admin_details?.totp_enabled) {
            await database_1.prisma.admin_details.update({
                where: { user_id: user.user_id },
                data: {
                    failed_login_attempts: 0,
                    locked_until: null,
                    updated_on: new Date(),
                },
            });
            const challengeToken = (0, admin_totp_util_1.signTwoFactorChallengeToken)(user.user_id, input.deviceId, input.deviceType || 'WEB');
            return {
                requiresTwoFactor: true,
                challengeToken,
                expiresIn: 300,
            };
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
            if (user.admin_details) {
                await tx.admin_details.update({
                    where: { user_id: user.user_id },
                    data: {
                        failed_login_attempts: 0,
                        locked_until: null,
                        last_login_at: new Date(),
                        updated_on: new Date(),
                    },
                });
            }
            await audit_service_1.auditService.log({
                userId: user.user_id,
                phoneNumber: user.mobile_no,
                eventType: 'ADMIN_LOGIN_SUCCESS',
                ipAddress: meta.ipAddress,
                deviceId: input.deviceId,
                status: 'SUCCESS',
            }, tx);
            await admin_audit_service_1.adminAuditService.record(auditCtx, {
                module: 'admin_auth',
                action: 'admin_auth.login_success',
                entityType: 'admin_user',
                entityId: user.user_id.toString(),
                metadata: { deviceId: input.deviceId ?? null },
            }, tx);
            return issued;
        });
        const rbac = await (0, rbac_resolver_service_1.resolveAdminPermissions)(user.user_id);
        return {
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            tokenType: 'Bearer',
            expiresIn: tokens.expiresIn,
            admin: this.mapAdminProfile(user, adminRoles, rbac),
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
    async logout(sessionId, userId, meta = {}) {
        await session_service_1.sessionService.logout(sessionId, userId);
        await admin_audit_service_1.adminAuditService.record({
            adminUserId: userId,
            ipAddress: meta.ipAddress ?? null,
            userAgent: meta.userAgent ?? null,
        }, {
            module: 'admin_auth',
            action: 'admin_auth.logout',
            entityType: 'admin_user',
            entityId: userId.toString(),
            metadata: { sessionId },
        });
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
        const rbac = await (0, rbac_resolver_service_1.resolveAdminPermissions)(user.user_id);
        return this.mapAdminProfile(user, adminRoles, rbac);
    }
    async changePassword(userId, currentPassword, newPassword, currentSessionId, meta = {}) {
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
        await database_1.prisma.$transaction(async (tx) => {
            await tx.users.update({
                where: { user_id: userId },
                data: { password_hash: newHash, updated_on: new Date() },
            });
            await tx.user_sessions.updateMany({
                where: {
                    user_id: userId,
                    session_type: 'ADMIN',
                    revoked_at: null,
                    ...(currentSessionId ? { id: { not: currentSessionId } } : {}),
                },
                data: { revoked_at: new Date() },
            });
            await audit_service_1.auditService.log({
                userId,
                eventType: 'ADMIN_PASSWORD_CHANGED',
                status: 'SUCCESS',
            }, tx);
            await admin_audit_service_1.adminAuditService.record({
                adminUserId: userId,
                actorIdentifier: user.email || user.mobile_no,
                ipAddress: meta.ipAddress ?? null,
                userAgent: meta.userAgent ?? null,
            }, {
                module: 'admin_auth',
                action: 'admin_auth.password_changed',
                entityType: 'admin_user',
                entityId: userId.toString(),
                metadata: { otherSessionsRevoked: true },
            }, tx);
        });
    }
    /**
     * POST /api/v1/admin/auth/forgot-password (non-enumerating, email-only per D-0008)
     */
    async forgotPassword(email, meta = {}) {
        const normalizedEmail = email.trim().toLowerCase();
        const genericResponse = {
            message: 'If an active admin account exists for that email, a password reset link has been sent.',
        };
        const user = await database_1.prisma.users.findFirst({
            where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
            include: {
                user_roles: { include: { roles: true } },
                admin_details: true,
            },
        });
        if (!user) {
            return genericResponse;
        }
        const status = user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE');
        const isAdmin = user.user_roles.some((ur) => ur.roles?.role_name && auth_middleware_1.ADMIN_PANEL_ROLES.has(ur.roles.role_name));
        if (!isAdmin || status !== 'ACTIVE' || user.is_active === false) {
            return genericResponse;
        }
        const rawToken = crypto_1.default.randomBytes(32).toString('hex');
        const tokenHash = crypto_1.default.createHash('sha256').update(rawToken).digest('hex');
        const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
        await database_1.prisma.$transaction(async (tx) => {
            await tx.admin_password_reset_tokens.updateMany({
                where: { user_id: user.user_id, used_at: null },
                data: { used_at: new Date() },
            });
            await tx.admin_password_reset_tokens.create({
                data: {
                    user_id: user.user_id,
                    token_hash: tokenHash,
                    expires_at: expiresAt,
                    requested_ip: meta.ipAddress ?? null,
                },
            });
            await admin_audit_service_1.adminAuditService.record({
                adminUserId: user.user_id,
                actorIdentifier: user.email || normalizedEmail,
                ipAddress: meta.ipAddress ?? null,
                userAgent: meta.userAgent ?? null,
            }, {
                module: 'admin_auth',
                action: 'admin_auth.password_reset_requested',
                entityType: 'admin_user',
                entityId: user.user_id.toString(),
                metadata: { expiresAt: expiresAt.toISOString() },
            }, tx);
        });
        const adminOrigin = (process.env.FRONTEND_ADMIN_URL?.split(',')[0] || 'http://localhost:3001')
            .trim()
            .replace(/\/+$/, '');
        const resetUrl = `${adminOrigin}/reset-password?token=${rawToken}`;
        await admin_mailer_service_1.adminMailerService.sendPasswordResetEmail({
            toEmail: user.email || normalizedEmail,
            fullName: user.full_name || 'Admin',
            resetUrl,
            expiresMinutes: 30,
        });
        return genericResponse;
    }
    /**
     * POST /api/v1/admin/auth/reset-password
     */
    async resetPassword(token, newPassword, meta = {}) {
        const tokenHash = crypto_1.default.createHash('sha256').update(token.trim()).digest('hex');
        const tokenRecord = await database_1.prisma.admin_password_reset_tokens.findUnique({
            where: { token_hash: tokenHash },
            include: {
                users: {
                    include: {
                        user_roles: { include: { roles: true } },
                        admin_details: true,
                    },
                },
            },
        });
        if (!tokenRecord ||
            tokenRecord.used_at !== null ||
            tokenRecord.expires_at < new Date()) {
            throw new app_error_1.BadRequestError('Password reset link is invalid or has expired.', 'INVALID_OR_EXPIRED_RESET_TOKEN');
        }
        const user = tokenRecord.users;
        this.assertActiveAdminUser(user);
        const newHash = await (0, admin_password_util_1.hashAdminPassword)(newPassword);
        await database_1.prisma.$transaction(async (tx) => {
            await tx.users.update({
                where: { user_id: user.user_id },
                data: { password_hash: newHash, updated_on: new Date() },
            });
            await tx.admin_password_reset_tokens.update({
                where: { id: tokenRecord.id },
                data: { used_at: new Date() },
            });
            if (user.admin_details) {
                await tx.admin_details.update({
                    where: { user_id: user.user_id },
                    data: {
                        failed_login_attempts: 0,
                        locked_until: null,
                        updated_on: new Date(),
                    },
                });
            }
            await tx.user_sessions.updateMany({
                where: {
                    user_id: user.user_id,
                    session_type: 'ADMIN',
                    revoked_at: null,
                },
                data: { revoked_at: new Date() },
            });
            await admin_audit_service_1.adminAuditService.record({
                adminUserId: user.user_id,
                actorIdentifier: user.email || user.mobile_no,
                ipAddress: meta.ipAddress ?? null,
                userAgent: meta.userAgent ?? null,
            }, {
                module: 'admin_auth',
                action: 'admin_auth.password_reset_completed',
                entityType: 'admin_user',
                entityId: user.user_id.toString(),
                metadata: { sessionsRevoked: true, lockoutCleared: true },
            }, tx);
        });
        return { reset: true };
    }
    /**
     * POST /api/v1/admin/auth/login/verify-2fa
     */
    async verifyTwoFactorLogin(input, meta = {}) {
        const payload = (0, admin_totp_util_1.verifyTwoFactorChallengeToken)(input.challengeToken);
        const userId = BigInt(payload.sub);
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
        if (!user || !user.admin_details || !user.admin_details.totp_enabled) {
            throw new app_error_1.UnauthorizedError('Two-factor authentication is not active.', 'INVALID_2FA_CHALLENGE');
        }
        const adminRoles = this.assertActiveAdminUser(user);
        const auditCtx = {
            adminUserId: user.user_id,
            actorIdentifier: user.email || user.mobile_no,
            ipAddress: meta.ipAddress ?? null,
            userAgent: meta.userAgent ?? null,
        };
        if (user.admin_details.locked_until && user.admin_details.locked_until > new Date()) {
            const remainingSeconds = Math.max(1, Math.ceil((user.admin_details.locked_until.getTime() - Date.now()) / 1000));
            throw new app_error_1.LockedError(`Account is locked. Try again in ${remainingSeconds} seconds.`, 'ACCOUNT_LOCKED');
        }
        let verified = false;
        let usedRecoveryHash = null;
        if (/^\d{6}$/.test(input.code.trim()) && user.admin_details.totp_secret_encrypted) {
            const secret = (0, admin_totp_util_1.decryptTotpSecret)(user.admin_details.totp_secret_encrypted);
            const totpRes = (0, admin_totp_util_1.verifyTotpCode)(secret, input.code, 1);
            if (totpRes.valid && totpRes.matchedStep !== null) {
                if (!checkAndMarkTotpStepUsed(user.user_id, totpRes.matchedStep)) {
                    throw new app_error_1.UnauthorizedError('This TOTP code has already been used. Please wait for the next code.', 'TOTP_CODE_REPLAYED');
                }
                verified = true;
            }
        }
        if (!verified && Array.isArray(user.admin_details.totp_recovery_codes)) {
            const candidateHash = (0, admin_totp_util_1.hashRecoveryCode)(input.code);
            const storedHashes = user.admin_details.totp_recovery_codes;
            if (storedHashes.includes(candidateHash)) {
                verified = true;
                usedRecoveryHash = candidateHash;
            }
        }
        if (!verified) {
            const nextAttempts = (user.admin_details.failed_login_attempts ?? 0) + 1;
            const shouldLock = nextAttempts >= 5;
            const lockedUntil = shouldLock ? new Date(Date.now() + 15 * 60 * 1000) : null;
            await database_1.prisma.admin_details.update({
                where: { user_id: user.user_id },
                data: {
                    failed_login_attempts: nextAttempts,
                    locked_until: lockedUntil,
                    updated_on: new Date(),
                },
            });
            await admin_audit_service_1.adminAuditService.record(auditCtx, {
                module: 'admin_auth',
                action: 'admin_auth.totp_challenge_failed',
                entityType: 'admin_user',
                entityId: user.user_id.toString(),
                metadata: { failedAttempts: nextAttempts, locked: shouldLock },
            });
            if (shouldLock) {
                throw new app_error_1.LockedError('Account locked for 15 minutes due to repeated failed 2FA attempts.', 'ACCOUNT_LOCKED');
            }
            throw new app_error_1.UnauthorizedError('Invalid 2FA verification or recovery code.', 'INVALID_TOTP_CODE');
        }
        const remainingRecoveryCodes = usedRecoveryHash
            ? (user.admin_details.totp_recovery_codes || []).filter((h) => h !== usedRecoveryHash)
            : undefined;
        const tokens = await database_1.prisma.$transaction(async (tx) => {
            const issued = await session_service_1.sessionService.issueTokenPair({
                userId: user.user_id,
                deviceId: payload.deviceId,
                deviceType: payload.deviceType || 'WEB',
                deviceName: 'Admin Web Panel',
                ipAddress: meta.ipAddress,
                userAgent: meta.userAgent,
                tokenType: 'ADMIN_ACCESS',
            }, tx);
            await tx.admin_details.update({
                where: { user_id: user.user_id },
                data: {
                    failed_login_attempts: 0,
                    locked_until: null,
                    last_login_at: new Date(),
                    ...(remainingRecoveryCodes !== undefined
                        ? { totp_recovery_codes: remainingRecoveryCodes }
                        : {}),
                    updated_on: new Date(),
                },
            });
            await admin_audit_service_1.adminAuditService.record(auditCtx, {
                module: 'admin_auth',
                action: 'admin_auth.totp_challenge_succeeded',
                entityType: 'admin_user',
                entityId: user.user_id.toString(),
                metadata: { usedRecoveryCode: Boolean(usedRecoveryHash) },
            }, tx);
            return issued;
        });
        const rbac = await (0, rbac_resolver_service_1.resolveAdminPermissions)(user.user_id);
        return {
            requiresTwoFactor: false,
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            tokenType: 'Bearer',
            expiresIn: tokens.expiresIn,
            admin: this.mapAdminProfile(user, adminRoles, rbac),
        };
    }
    /**
     * POST /api/v1/admin/auth/2fa/setup
     */
    async setupTotp(userId, meta = {}) {
        const user = await database_1.prisma.users.findUnique({
            where: { user_id: userId },
            include: { admin_details: true },
        });
        if (!user || !user.admin_details) {
            throw new app_error_1.NotFoundError('Admin account not found.', 'ADMIN_NOT_FOUND');
        }
        const secret = (0, admin_totp_util_1.generateBase32Secret)();
        const encrypted = (0, admin_totp_util_1.encryptTotpSecret)(secret);
        const otpauthUri = (0, admin_totp_util_1.buildOtpAuthUri)({
            secret,
            accountName: user.email || user.mobile_no,
        });
        await database_1.prisma.admin_details.update({
            where: { user_id: userId },
            data: {
                totp_secret_encrypted: encrypted,
                updated_on: new Date(),
            },
        });
        await admin_audit_service_1.adminAuditService.record({
            adminUserId: userId,
            actorIdentifier: user.email || user.mobile_no,
            ipAddress: meta.ipAddress ?? null,
            userAgent: meta.userAgent ?? null,
        }, {
            module: 'admin_auth',
            action: 'admin_auth.totp_setup_initiated',
            entityType: 'admin_user',
            entityId: userId.toString(),
        });
        return { secret, otpauthUri };
    }
    /**
     * POST /api/v1/admin/auth/2fa/enable
     */
    async enableTotp(userId, code, meta = {}) {
        const user = await database_1.prisma.users.findUnique({
            where: { user_id: userId },
            include: { admin_details: true },
        });
        if (!user || !user.admin_details || !user.admin_details.totp_secret_encrypted) {
            throw new app_error_1.BadRequestError('TOTP setup has not been initiated yet.', 'TOTP_SETUP_REQUIRED');
        }
        const secret = (0, admin_totp_util_1.decryptTotpSecret)(user.admin_details.totp_secret_encrypted);
        const totpRes = (0, admin_totp_util_1.verifyTotpCode)(secret, code, 1);
        if (!totpRes.valid) {
            throw new app_error_1.BadRequestError('Invalid 6-digit TOTP code.', 'INVALID_TOTP_CODE');
        }
        const { plaintextCodes, hashedCodes } = (0, admin_totp_util_1.generateRecoveryCodes)(8);
        await database_1.prisma.$transaction(async (tx) => {
            await tx.admin_details.update({
                where: { user_id: userId },
                data: {
                    totp_enabled: true,
                    totp_enabled_at: new Date(),
                    totp_recovery_codes: hashedCodes,
                    updated_on: new Date(),
                },
            });
            await admin_audit_service_1.adminAuditService.record({
                adminUserId: userId,
                actorIdentifier: user.email || user.mobile_no,
                ipAddress: meta.ipAddress ?? null,
                userAgent: meta.userAgent ?? null,
            }, {
                module: 'admin_auth',
                action: 'admin_auth.totp_enabled',
                entityType: 'admin_user',
                entityId: userId.toString(),
            }, tx);
        });
        return {
            totpEnabled: true,
            recoveryCodes: plaintextCodes,
        };
    }
    /**
     * POST /api/v1/admin/auth/2fa/disable
     */
    async disableTotp(userId, currentPassword, code, meta = {}) {
        const user = await database_1.prisma.users.findUnique({
            where: { user_id: userId },
            include: { admin_details: true },
        });
        if (!user || !user.admin_details || !user.admin_details.totp_enabled) {
            throw new app_error_1.BadRequestError('TOTP 2FA is not currently enabled.', 'TOTP_NOT_ENABLED');
        }
        const passwordValid = await (0, admin_password_util_1.verifyAdminPassword)(currentPassword, user.password_hash);
        if (!passwordValid) {
            throw new app_error_1.UnauthorizedError('Current password is incorrect.', 'INVALID_CREDENTIALS');
        }
        let codeValid = false;
        if (/^\d{6}$/.test(code.trim()) && user.admin_details.totp_secret_encrypted) {
            const secret = (0, admin_totp_util_1.decryptTotpSecret)(user.admin_details.totp_secret_encrypted);
            codeValid = (0, admin_totp_util_1.verifyTotpCode)(secret, code, 1).valid;
        }
        if (!codeValid && Array.isArray(user.admin_details.totp_recovery_codes)) {
            const candidateHash = (0, admin_totp_util_1.hashRecoveryCode)(code);
            codeValid = user.admin_details.totp_recovery_codes.includes(candidateHash);
        }
        if (!codeValid) {
            throw new app_error_1.BadRequestError('Invalid TOTP or recovery code.', 'INVALID_TOTP_CODE');
        }
        await database_1.prisma.$transaction(async (tx) => {
            await tx.admin_details.update({
                where: { user_id: userId },
                data: {
                    totp_enabled: false,
                    totp_secret_encrypted: null,
                    totp_recovery_codes: null,
                    totp_enabled_at: null,
                    updated_on: new Date(),
                },
            });
            await admin_audit_service_1.adminAuditService.record({
                adminUserId: userId,
                actorIdentifier: user.email || user.mobile_no,
                ipAddress: meta.ipAddress ?? null,
                userAgent: meta.userAgent ?? null,
            }, {
                module: 'admin_auth',
                action: 'admin_auth.totp_disabled',
                entityType: 'admin_user',
                entityId: userId.toString(),
            }, tx);
        });
        return { totpEnabled: false };
    }
}
exports.AdminAuthService = AdminAuthService;
exports.adminAuthService = new AdminAuthService();
