"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requirePricingMaker = requirePricingMaker;
exports.requirePricingChecker = requirePricingChecker;
const app_error_1 = require("../../../common/errors/app-error");
const database_1 = require("../../../config/database");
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
 * Checker middleware: verifies authenticated user holds the `pricing.approve` permission.
 * Maker-vs-Checker distinct user enforcement (`checkerUserId !== makerUserId`) is additionally
 * enforced transactionally inside the database approval/rejection logic AND via DB CHECK constraint.
 */
function requirePricingChecker(req, _res, next) {
    if (!req.user) {
        next(new app_error_1.UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
        return;
    }
    const permissions = req.user.permissions || [];
    const isAuthorizedChecker = permissions.includes('pricing.approve');
    if (!isAuthorizedChecker) {
        next(new app_error_1.ForbiddenError('Pricing approval permission (pricing.approve) required. Only authorized admin checkers may review pricing requests.', 'PRICING_CHECKER_FORBIDDEN'));
        return;
    }
    next();
}
