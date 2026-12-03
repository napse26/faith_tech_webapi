"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authenticate = authenticate;
exports.requireRole = requireRole;
exports.optionalAuthenticate = optionalAuthenticate;
const session_service_1 = require("../../modules/sessions/session.service");
const database_1 = require("../../config/database");
const app_error_1 = require("../errors/app-error");
async function authenticate(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        next(new app_error_1.UnauthorizedError('Missing or malformed Authorization header', 'UNAUTHORIZED'));
        return;
    }
    const token = authHeader.substring(7).trim();
    try {
        const payload = session_service_1.sessionService.verifyAccessToken(token);
        const userId = BigInt(payload.sub);
        // Parallelize session revocation check and user+roles lookup (cuts 1 full DB round-trip per auth request)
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
                        select: {
                            roles: {
                                select: { role_name: true }
                            }
                        }
                    }
                }
            })
        ]);
        if (!session || session.revoked_at !== null || session.expires_at < new Date()) {
            next(new app_error_1.UnauthorizedError('Session has been revoked or expired', 'SESSION_REVOKED'));
            return;
        }
        // Touch session activity asynchronously
        database_1.prisma.user_sessions.update({
            where: { id: session.id },
            data: { last_active_at: new Date() }
        }).catch(() => { });
        if (!user) {
            next(new app_error_1.UnauthorizedError('User account not found', 'USER_NOT_FOUND'));
            return;
        }
        const accountStatus = user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE');
        if (accountStatus === 'BLOCKED') {
            next(new app_error_1.ForbiddenError('Account has been blocked', 'ACCOUNT_BLOCKED'));
            return;
        }
        if (accountStatus === 'SUSPENDED') {
            next(new app_error_1.ForbiddenError('Account has been suspended', 'ACCOUNT_SUSPENDED'));
            return;
        }
        const userRoles = user.user_roles.map(ur => ur.roles?.role_name).filter(Boolean);
        const primaryRole = userRoles[0] || 'CUSTOMER';
        req.user = {
            id: user.user_id.toString(),
            userId: user.user_id,
            sessionId: payload.sid,
            mobileNumber: user.mobile_no,
            role: primaryRole,
            roles: userRoles.length > 0 ? userRoles : ['CUSTOMER'],
            status: accountStatus
        };
        next();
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
        const userRoles = req.user.roles || [req.user.role];
        const hasRole = allowedRoles.some(role => userRoles.includes(role));
        if (!hasRole) {
            next(new app_error_1.ForbiddenError(`Access denied. Required roles: ${allowedRoles.join(', ')}`, 'FORBIDDEN'));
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
                    include: {
                        roles: true
                    }
                }
            }
        });
        if (user) {
            const userRoles = user.user_roles.map(ur => ur.roles?.role_name).filter(Boolean);
            const primaryRole = userRoles[0] || 'CUSTOMER';
            req.user = {
                id: user.user_id.toString(),
                userId: user.user_id,
                sessionId: payload.sid,
                mobileNumber: user.mobile_no,
                role: primaryRole,
                roles: userRoles.length > 0 ? userRoles : ['CUSTOMER'],
                status: user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE')
            };
        }
    }
    catch {
        // Ignore invalid token on optional auth
    }
    next();
}
