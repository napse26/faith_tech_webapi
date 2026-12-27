"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ADMIN_PANEL_ROLES = exports.requireSelectedAstrologer = exports.authenticateAstrologer = void 0;
exports.authenticate = authenticate;
exports.authenticateCustomer = authenticateCustomer;
exports.authenticateAdmin = authenticateAdmin;
exports.requireRole = requireRole;
exports.requirePermission = requirePermission;
exports.requireAnyPermission = requireAnyPermission;
exports.optionalAuthenticate = optionalAuthenticate;
const session_service_1 = require("../../modules/sessions/session.service");
const database_1 = require("../../config/database");
const app_error_1 = require("../errors/app-error");
const logger_1 = require("../utils/logger");
const cache_1 = require("../utils/cache");
const rbac_resolver_service_1 = require("../../modules/admin-rbac/rbac-resolver.service");
const astrologer_eligibility_1 = require("../../modules/astrologer-auth/astrologer-eligibility");
const astrologer_auth_middleware_1 = require("../../modules/astrologer-auth/astrologer-auth.middleware");
Object.defineProperty(exports, "authenticateAstrologer", { enumerable: true, get: function () { return astrologer_auth_middleware_1.authenticateAstrologer; } });
Object.defineProperty(exports, "requireSelectedAstrologer", { enumerable: true, get: function () { return astrologer_auth_middleware_1.requireSelectedAstrologer; } });
exports.ADMIN_PANEL_ROLES = new Set([
    'ADMIN',
    'SUPER_ADMIN',
    'FINANCE_ADMIN',
    'SUPPORT_EXECUTIVE',
    'CONTENT_MODERATOR',
    'OPERATIONS_MANAGER',
    'MARKETING_ADMIN',
    'AUDITOR',
    'PRIEST_COORDINATOR',
    'QUALITY_ANALYST',
    'PARTNER_MANAGER',
    'FINANCE_VIEWER'
]);
async function authenticate(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        next(new app_error_1.UnauthorizedError('Missing or malformed Authorization header', 'UNAUTHORIZED'));
        return;
    }
    const token = authHeader.substring(7).trim();
    try {
        const payload = session_service_1.sessionService.verifyAccessToken(token);
        // If token was issued via Astrologer Auth, validate against astrologer_sessions & live APPROVED status
        if (payload.typ === 'ASTROLOGER_ACCESS' && payload.astrologerId) {
            const astrologerId = BigInt(payload.astrologerId);
            const userId = BigInt(payload.sub);
            const [astroSession, astro] = await Promise.all([
                database_1.prisma.astrologer_sessions.findUnique({
                    where: { id: payload.sid },
                    select: { id: true, astrologer_id: true, revoked_at: true, expires_at: true }
                }),
                database_1.prisma.astrologers.findUnique({
                    where: { astrologer_id: astrologerId },
                    include: {
                        users_astrologers_user_idTousers: {
                            select: {
                                user_id: true,
                                mobile_no: true,
                                status: true,
                                is_active: true,
                                user_roles: {
                                    orderBy: { user_role_id: 'asc' },
                                    select: { roles: { select: { role_name: true } } }
                                }
                            }
                        }
                    }
                })
            ]);
            if (!astroSession ||
                astroSession.astrologer_id !== astrologerId ||
                astroSession.revoked_at !== null ||
                astroSession.expires_at < new Date()) {
                next(new app_error_1.UnauthorizedError('Session has been revoked or expired', 'SESSION_EXPIRED'));
                return;
            }
            if (!astro || astro.user_id !== userId) {
                next(new app_error_1.UnauthorizedError('Astrologer account not found', 'ASTROLOGER_NOT_FOUND'));
                return;
            }
            const astroUser = astro.users_astrologers_user_idTousers;
            (0, astrologer_eligibility_1.assertAccountCanAuthenticate)({
                userStatus: astroUser.status,
                onboardingStatus: astro.onboarding_status
            });
            const astroRoles = astroUser.user_roles
                .map(ur => ur.roles?.role_name)
                .filter(Boolean);
            if (astroRoles.length === 0) {
                next(new app_error_1.ForbiddenError('User account has no assigned role. Please contact support.', 'ROLE_NOT_ASSIGNED'));
                return;
            }
            req.user = {
                id: astroUser.user_id.toString(),
                userId: astroUser.user_id,
                sessionId: astroSession.id,
                mobileNumber: astroUser.mobile_no,
                role: astroRoles.includes('ASTROLOGER') ? 'ASTROLOGER' : astroRoles[0],
                roles: astroRoles,
                status: astroUser.status || 'ACTIVE',
                tokenType: 'ASTROLOGER_ACCESS'
            };
            next();
            return;
        }
        const userId = BigInt(payload.sub);
        const sessionCacheKey = `auth:session:${payload.sid}:${payload.sub}`;
        let cacheMiss = false;
        const authCtx = await cache_1.appCache.getOrSet(sessionCacheKey, 30, async () => {
            cacheMiss = true;
            const [session, user] = await Promise.all([
                database_1.prisma.user_sessions.findUnique({
                    where: { id: payload.sid },
                    select: { id: true, revoked_at: true, expires_at: true }
                }),
                database_1.prisma.users.findUnique({
                    where: { user_id: userId },
                    select: {
                        user_id: true,
                        mobile_no: true,
                        status: true,
                        is_active: true,
                        user_roles: {
                            orderBy: { user_role_id: 'asc' },
                            select: {
                                roles: {
                                    select: { role_name: true }
                                }
                            }
                        }
                    }
                })
            ]);
            if (!session || !user)
                return null;
            return {
                sessionId: session.id,
                expiresAt: session.expires_at.toISOString(),
                revoked: session.revoked_at !== null,
                userId: user.user_id.toString(),
                mobileNo: user.mobile_no,
                status: user.status,
                isActive: user.is_active,
                roles: user.user_roles.map(ur => ur.roles?.role_name).filter(Boolean)
            };
        });
        if (!authCtx || authCtx.revoked || new Date(authCtx.expiresAt) < new Date()) {
            next(new app_error_1.UnauthorizedError('Session has been revoked or expired', 'SESSION_REVOKED'));
            return;
        }
        // Touch session activity only on cache miss (once per 30s) to avoid remote DB write per request
        if (cacheMiss) {
            database_1.prisma.user_sessions.update({
                where: { id: authCtx.sessionId },
                data: { last_active_at: new Date() }
            }).catch(() => { });
        }
        const accountStatus = authCtx.status || (authCtx.isActive ? 'ACTIVE' : 'INACTIVE');
        if (accountStatus === 'BLOCKED') {
            next(new app_error_1.ForbiddenError('Account has been blocked', 'ACCOUNT_BLOCKED'));
            return;
        }
        if (accountStatus === 'SUSPENDED') {
            next(new app_error_1.ForbiddenError('Account has been suspended', 'ACCOUNT_SUSPENDED'));
            return;
        }
        const userRoles = authCtx.roles;
        if (userRoles.length === 0) {
            next(new app_error_1.ForbiddenError('User account has no assigned role. Please contact support.', 'ROLE_NOT_ASSIGNED'));
            return;
        }
        req.user = {
            id: authCtx.userId,
            userId: BigInt(authCtx.userId),
            sessionId: payload.sid,
            mobileNumber: authCtx.mobileNo,
            role: userRoles[0],
            roles: userRoles,
            status: accountStatus,
            tokenType: payload.typ === 'ADMIN_ACCESS' ? 'ADMIN_ACCESS' : 'CUSTOMER_ACCESS'
        };
        next();
    }
    catch (error) {
        next(error);
    }
}
/**
 * Strict Customer App authentication middleware.
 * Accepts ONLY tokens issued by Customer Login API (/api/v1/auth/*) with CUSTOMER role.
 * Rejects Astrologer tokens (ASTROLOGER_ACCESS) and Admin tokens (ADMIN_ACCESS).
 */
async function authenticateCustomer(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        next(new app_error_1.UnauthorizedError('Missing or malformed Authorization header', 'UNAUTHORIZED'));
        return;
    }
    const token = authHeader.substring(7).trim();
    try {
        const payload = session_service_1.sessionService.verifyAccessToken(token);
        if (payload.typ !== 'CUSTOMER_ACCESS') {
            next(new app_error_1.UnauthorizedError('Customer access token required. Please authenticate via Customer Login API (/api/v1/auth).', 'INVALID_ACCESS_TOKEN'));
            return;
        }
        await authenticate(req, res, (err) => {
            if (err) {
                next(err);
                return;
            }
            if (!req.user || !req.user.roles.includes('CUSTOMER')) {
                next(new app_error_1.ForbiddenError('Access denied. Customer role required.', 'CUSTOMER_ROLE_REQUIRED'));
                return;
            }
            next();
        });
    }
    catch (error) {
        next(error);
    }
}
/**
 * Strict Admin Panel authentication middleware.
 * Accepts ONLY tokens issued by Admin Login API (/api/v1/admin/auth/*) with an active Admin role.
 * Rejects Customer tokens (CUSTOMER_ACCESS) and Astrologer tokens (ASTROLOGER_ACCESS).
 */
async function authenticateAdmin(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        next(new app_error_1.UnauthorizedError('Missing or malformed Authorization header', 'UNAUTHORIZED'));
        return;
    }
    const token = authHeader.substring(7).trim();
    try {
        const payload = session_service_1.sessionService.verifyAccessToken(token);
        if (payload.typ !== 'ADMIN_ACCESS') {
            next(new app_error_1.UnauthorizedError('Admin access token required. Please authenticate via Admin Login API (/api/v1/admin/auth).', 'INVALID_ACCESS_TOKEN'));
            return;
        }
        await authenticate(req, res, async (err) => {
            if (err) {
                next(err);
                return;
            }
            const hasAdminRole = req.user?.roles.some((r) => exports.ADMIN_PANEL_ROLES.has(r));
            if (!req.user || !hasAdminRole) {
                next(new app_error_1.ForbiddenError('Access denied. Admin panel role required.', 'ADMIN_ROLE_REQUIRED'));
                return;
            }
            try {
                const resolved = await (0, rbac_resolver_service_1.resolveAdminPermissions)(req.user.userId);
                if (resolved.groups.length === 0) {
                    logger_1.logger.warn({
                        event: 'rbac.no_group_assigned',
                        userId: req.user.userId.toString(),
                        method: req.method,
                        path: req.originalUrl,
                    }, 'rbac.no_group_assigned');
                    next(new app_error_1.ForbiddenError('Admin account is not assigned to any active permission group.', 'NO_ADMIN_GROUP_ASSIGNED'));
                    return;
                }
                req.user.groups = resolved.groups;
                req.user.permissions = resolved.permissions;
                next();
            }
            catch (resolveErr) {
                next(resolveErr);
            }
        });
    }
    catch (error) {
        next(error);
    }
}
function requireRole(...allowedRoles) {
    return (req, res, next) => {
        if (!req.user) {
            next(new app_error_1.UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
            return;
        }
        const userRoles = req.user.roles;
        if (!userRoles || userRoles.length === 0) {
            next(new app_error_1.ForbiddenError('User account has no assigned role', 'ROLE_NOT_ASSIGNED'));
            return;
        }
        const hasRole = allowedRoles.some(role => userRoles.includes(role));
        if (!hasRole) {
            next(new app_error_1.ForbiddenError(`Access denied. Required roles: ${allowedRoles.join(', ')}`, 'FORBIDDEN'));
            return;
        }
        next();
    };
}
/**
 * Group-derived permission enforcement (zero hardcoded role names).
 * Requires ALL listed permission keys to be present in req.user.permissions.
 */
function requirePermission(...requiredKeys) {
    return (req, _res, next) => {
        if (!req.user) {
            next(new app_error_1.UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
            return;
        }
        const granted = new Set(req.user.permissions || []);
        const missing = requiredKeys.filter((k) => !granted.has(k));
        if (missing.length > 0) {
            logger_1.logger.warn({
                event: 'rbac.permission_denied',
                userId: req.user.userId.toString(),
                requiredPermissions: requiredKeys,
                missingPermissions: missing,
                method: req.method,
                path: req.originalUrl,
            }, 'rbac.permission_denied');
            next(new app_error_1.ForbiddenError(`Access denied. Missing required permission: ${missing.join(', ')}`, 'INSUFFICIENT_PERMISSION'));
            return;
        }
        next();
    };
}
/**
 * Requires AT LEAST ONE of the listed permission keys to be present in req.user.permissions.
 */
function requireAnyPermission(...keys) {
    return (req, _res, next) => {
        if (!req.user) {
            next(new app_error_1.UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
            return;
        }
        const granted = new Set(req.user.permissions || []);
        const hasAny = keys.some((k) => granted.has(k));
        if (!hasAny) {
            logger_1.logger.warn({
                event: 'rbac.permission_denied',
                userId: req.user.userId.toString(),
                requiredAnyPermissions: keys,
                method: req.method,
                path: req.originalUrl,
            }, 'rbac.permission_denied');
            next(new app_error_1.ForbiddenError(`Access denied. Requires one of: ${keys.join(', ')}`, 'INSUFFICIENT_PERMISSION'));
            return;
        }
        next();
    };
}
async function optionalAuthenticate(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        next();
        return;
    }
    const token = authHeader.substring(7).trim();
    try {
        const payload = session_service_1.sessionService.verifyAccessToken(token);
        const session = await database_1.prisma.user_sessions.findUnique({
            where: { id: payload.sid },
            select: { id: true, revoked_at: true, expires_at: true }
        });
        if (!session || session.revoked_at !== null || session.expires_at < new Date()) {
            next();
            return;
        }
        const user = await database_1.prisma.users.findUnique({
            where: { user_id: BigInt(payload.sub) },
            include: {
                user_roles: {
                    orderBy: { user_role_id: 'asc' },
                    include: {
                        roles: true
                    }
                }
            }
        });
        if (user) {
            const userRoles = user.user_roles.map(ur => ur.roles?.role_name).filter(Boolean);
            if (userRoles.length > 0) {
                req.user = {
                    id: user.user_id.toString(),
                    userId: user.user_id,
                    sessionId: payload.sid,
                    mobileNumber: user.mobile_no,
                    role: userRoles[0],
                    roles: userRoles,
                    status: user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE')
                };
            }
        }
    }
    catch {
        // Ignore invalid token on optional auth
    }
    next();
}
