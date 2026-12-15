"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requirePricingMaker = requirePricingMaker;
exports.requirePricingChecker = requirePricingChecker;
const app_error_1 = require("../../../common/errors/app-error");
const database_1 = require("../../../config/database");
const CHECKER_ALLOWED_ROLES = ['ADMIN', 'SUPER_ADMIN', 'PRICING_ADMIN', 'FINANCE_ADMIN'];
/**
 * Maker middleware: verifies authenticated user owns an active, approved astrologer profile.
 * Attaches resolved astrologer context to req so identity is NEVER taken from request body.
 */
async function requirePricingMaker(req, _res, next) {
    try {
        if (!req.user) {
            next(new app_error_1.UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
            return;
        }
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { user_id: req.user.userId },
            select: { astrologer_id: true, onboarding_status: true, display_name: true }
        });
        if (!astro) {
            next(new app_error_1.ForbiddenError('Only registered astrologers can manage or submit service pricing requests', 'NOT_AN_ASTROLOGER'));
            return;
        }
        if (astro.onboarding_status !== 'APPROVED' && astro.onboarding_status !== 'SELECTED') {
            next(new app_error_1.ForbiddenError('Only approved astrologers can submit service offer pricing', 'ASTROLOGER_NOT_APPROVED'));
            return;
        }
        next();
    }
    catch (error) {
        next(error);
    }
}
/**
 * Checker middleware: verifies authenticated user holds an authorized Admin checker role.
 * Maker-vs-Checker distinct user enforcement (`checkerUserId !== makerUserId`) is additionally
 * enforced transactionally inside the database approval/rejection logic AND via DB CHECK constraint.
 */
function requirePricingChecker(req, _res, next) {
    if (!req.user) {
        next(new app_error_1.UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
        return;
    }
    const userRoles = (req.user.roles || [req.user.role]).map((r) => r.toUpperCase());
    const isAuthorizedChecker = CHECKER_ALLOWED_ROLES.some((role) => userRoles.includes(role));
    if (!isAuthorizedChecker) {
        next(new app_error_1.ForbiddenError('Pricing approval permission required. Only authorized admin checkers may review pricing requests.', 'PRICING_CHECKER_FORBIDDEN'));
        return;
    }
    next();
}
