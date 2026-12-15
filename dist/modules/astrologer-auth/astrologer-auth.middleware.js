"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authenticateAstrologer = authenticateAstrologer;
exports.requireSelectedAstrologer = requireSelectedAstrologer;
const app_error_1 = require("../../common/errors/app-error");
const astrologer_auth_service_1 = require("./astrologer-auth.service");
const astrologer_auth_repository_1 = require("./astrologer-auth.repository");
const astrologer_eligibility_1 = require("./astrologer-eligibility");
const astrologer_auth_types_1 = require("./astrologer-auth.types");
/**
 * Authenticates an Astrologer App JWT (`typ: 'ASTROLOGER_ACCESS'`) against `astrologer_sessions`
 * and loads live `users` + `astrologers` status and server-controlled permissions.
 *
 * Allows authenticated access for DRAFT, SUBMITTED, UNDER_REVIEW, ACTION_REQUIRED,
 * PROFILE_SHORTLISTED, UNDER_EVALUATION, SELECTED/APPROVED, REJECTED, and restricted SUSPENDED
 * so astrologers can manage drafts and track application status before approval.
 * Strictly blocks BLOCKED/DELETED accounts and Customer/Admin tokens.
 */
async function authenticateAstrologer(req, _res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        next(new app_error_1.UnauthorizedError('Missing or malformed Authorization header.', 'UNAUTHORIZED'));
        return;
    }
    const token = authHeader.substring(7).trim();
    try {
        const payload = astrologer_auth_service_1.astrologerAuthService.verifyAccessToken(token);
        const astrologerId = BigInt(payload.astrologerId);
        const userId = BigInt(payload.sub);
        const [session, astro] = await Promise.all([
            astrologer_auth_repository_1.astrologerAuthRepository.findSessionById(payload.sid),
            astrologer_auth_repository_1.astrologerAuthRepository.findAstrologerById(astrologerId),
        ]);
        if (!session ||
            session.astrologer_id !== astrologerId ||
            session.revoked_at !== null ||
            session.expires_at < new Date()) {
            next(new app_error_1.UnauthorizedError('Session has expired or been revoked. Please log in again.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.SESSION_EXPIRED));
            return;
        }
        if (!astro || astro.user_id !== userId) {
            next(new app_error_1.UnauthorizedError('Astrologer account not found.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.ASTROLOGER_NOT_FOUND));
            return;
        }
        const user = astro.users_astrologers_user_idTousers;
        // Account-level gate: strictly reject BLOCKED or DELETED accounts
        (0, astrologer_eligibility_1.assertAccountCanAuthenticate)({
            userStatus: user.status,
            onboardingStatus: astro.onboarding_status,
        });
        const applicationStatus = (0, astrologer_eligibility_1.normalizeApplicationStatus)(astro.onboarding_status, user.status, user.is_active);
        const permissions = (0, astrologer_eligibility_1.computeAstrologerPermissions)({
            onboardingStatus: astro.onboarding_status,
            userStatus: user.status,
            userIsActive: user.is_active,
            isVerified: astro.is_verified,
            reapplyEligibleAfter: astro.reapply_eligible_after,
        });
        const userRoles = user.user_roles
            .map((ur) => ur.roles?.role_name)
            .filter((r) => Boolean(r));
        const effectiveRoles = userRoles.includes('ASTROLOGER')
            ? userRoles
            : ['ASTROLOGER', ...userRoles];
        const accountStatus = user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE');
        req.astrologerAuth = {
            astrologerId: astro.astrologer_id,
            userId: user.user_id,
            sessionId: session.id,
            mobileNumber: user.mobile_no,
            fullName: astro.display_name || astro.legal_name || user.full_name || 'Astrologer',
            accountStatus,
            applicationStatus,
            rawOnboardingStatus: astro.onboarding_status || 'DRAFT',
            approvalStatus: applicationStatus,
            permissions,
            roles: effectiveRoles,
            deviceId: session.device_id,
        };
        req.user = {
            id: user.user_id.toString(),
            userId: user.user_id,
            sessionId: session.id,
            mobileNumber: user.mobile_no,
            role: 'ASTROLOGER',
            roles: effectiveRoles,
            status: accountStatus,
            tokenType: 'ASTROLOGER_ACCESS',
        };
        next();
    }
    catch (error) {
        next(error);
    }
}
/**
 * Consultation & Full Dashboard Guard (must run after `authenticateAstrologer`).
 * Strictly enforces that the astrologer's live DB status is SELECTED/APPROVED and account is ACTIVE.
 * Immediately denies consultation/dashboard APIs if a previously approved astrologer is suspended.
 */
function requireSelectedAstrologer(req, _res, next) {
    if (!req.astrologerAuth) {
        next(new app_error_1.UnauthorizedError('Astrologer authentication required.', 'UNAUTHORIZED'));
        return;
    }
    try {
        (0, astrologer_eligibility_1.assertAstrologerEligible)({
            onboardingStatus: req.astrologerAuth.rawOnboardingStatus,
            userStatus: req.astrologerAuth.accountStatus,
            userIsActive: req.astrologerAuth.accountStatus !== 'INACTIVE',
        });
        next();
    }
    catch (error) {
        next(error);
    }
}
