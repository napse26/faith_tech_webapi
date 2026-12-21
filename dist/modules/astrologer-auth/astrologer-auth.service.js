"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.astrologerAuthService = exports.AstrologerAuthService = void 0;
const crypto_1 = __importDefault(require("crypto"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const uuid_1 = require("uuid");
const env_1 = require("../../config/env");
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const crypto_2 = require("../../common/utils/crypto");
const phone_1 = require("../../common/utils/phone");
const sms_factory_1 = require("../../integrations/sms/sms.factory");
const audit_service_1 = require("../audit/audit.service");
const astrologer_auth_repository_1 = require("./astrologer-auth.repository");
const astrologer_eligibility_1 = require("./astrologer-eligibility");
const astrologer_auth_types_1 = require("./astrologer-auth.types");
const ASTROLOGER_AUTH_TX_OPTIONS = {
    maxWait: 10000,
    timeout: 20000,
};
function generateApplicationToken() {
    const num = crypto_1.default.randomInt(100000, 1000000);
    return `#AP-${num}`;
}
class AstrologerAuthService {
    smsProvider = (0, sms_factory_1.getSmsProvider)();
    getAccessTokenTtlSeconds() {
        const raw = (env_1.env.ASTROLOGER_JWT_ACCESS_TOKEN_TTL || '15m').trim().toLowerCase();
        const match = /^(\d+)(s|m|h|d)?$/.exec(raw);
        if (!match)
            return 900;
        const value = Number(match[1]);
        const unit = match[2] || 's';
        if (unit === 'd')
            return value * 86400;
        if (unit === 'h')
            return value * 3600;
        if (unit === 'm')
            return value * 60;
        return value;
    }
    /**
     * Signs an astrologer-scoped JWT access token containing server-controlled claims.
     */
    generateAccessToken(userId, astrologerId, sessionId, roles = ['ASTROLOGER']) {
        const effectiveRoles = roles.includes('ASTROLOGER')
            ? roles
            : ['ASTROLOGER', ...roles];
        const payload = {
            sub: userId.toString(),
            astrologerId: astrologerId.toString(),
            sid: sessionId,
            typ: 'ASTROLOGER_ACCESS',
            role: 'ASTROLOGER',
            roles: effectiveRoles,
            tokenVersion: 1,
            jti: (0, uuid_1.v4)(),
        };
        return jsonwebtoken_1.default.sign(payload, env_1.env.JWT_ACCESS_SECRET, {
            algorithm: 'HS256',
            expiresIn: (env_1.env.ASTROLOGER_JWT_ACCESS_TOKEN_TTL || '15m'),
            issuer: env_1.env.JWT_ISSUER,
            audience: env_1.env.JWT_AUDIENCE,
        });
    }
    /**
     * Verifies an astrologer JWT access token and ensures strict isolation from customer/admin tokens.
     */
    verifyAccessToken(token) {
        try {
            const decoded = jsonwebtoken_1.default.verify(token, env_1.env.JWT_ACCESS_SECRET, {
                algorithms: ['HS256'],
                issuer: env_1.env.JWT_ISSUER,
                audience: env_1.env.JWT_AUDIENCE,
            });
            if (decoded.typ !== 'ASTROLOGER_ACCESS' ||
                decoded.role !== 'ASTROLOGER' ||
                !decoded.sub ||
                !decoded.astrologerId ||
                !decoded.sid) {
                throw new app_error_1.UnauthorizedError('Invalid astrologer access token', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.INVALID_ACCESS_TOKEN);
            }
            return decoded;
        }
        catch (error) {
            if (error instanceof app_error_1.UnauthorizedError) {
                throw error;
            }
            if (error instanceof jsonwebtoken_1.default.TokenExpiredError) {
                throw new app_error_1.UnauthorizedError('Session has expired. Please refresh your token or log in again.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.SESSION_EXPIRED);
            }
            throw new app_error_1.UnauthorizedError('Invalid astrologer access token', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.INVALID_ACCESS_TOKEN);
        }
    }
    formatSaltedOtpHash(otp) {
        const salt = (0, crypto_2.generateSalt)(16);
        const digest = (0, crypto_2.hashOtp)(otp, salt);
        return `${salt}:${digest}`;
    }
    verifySaltedOtpHash(candidateOtp, storedHash) {
        if (env_1.env.USE_SAMPLE_OTP &&
            env_1.env.NODE_ENV !== 'production' &&
            candidateOtp === env_1.env.DEV_SAMPLE_OTP) {
            return true;
        }
        const parts = storedHash.split(':');
        if (parts.length !== 2)
            return false;
        const [salt, expectedHex] = parts;
        const computedHex = (0, crypto_2.hashOtp)(candidateOtp, salt);
        const computedBuf = Buffer.from(computedHex, 'hex');
        const expectedBuf = Buffer.from(expectedHex, 'hex');
        if (computedBuf.length !== expectedBuf.length)
            return false;
        return crypto_1.default.timingSafeEqual(computedBuf, expectedBuf);
    }
    buildPhoneCandidates(mobileNumber, countryCode) {
        const normalized = (0, phone_1.normalizePhoneNumber)(mobileNumber, countryCode);
        const candidates = Array.from(new Set([
            normalized.e164,
            normalized.nationalNumber,
            `${normalized.countryCode}${normalized.nationalNumber}`,
        ]));
        return {
            e164: normalized.e164,
            countryCode: normalized.countryCode,
            nationalNumber: normalized.nationalNumber,
            candidates,
        };
    }
    buildAuthContextPayload(astro) {
        const u = astro.users_astrologers_user_idTousers;
        const accountStatus = u.status || (u.is_active ? 'ACTIVE' : 'INACTIVE');
        const applicationStatus = (0, astrologer_eligibility_1.normalizeApplicationStatus)(astro.onboarding_status, u.status, u.is_active);
        const permissions = (0, astrologer_eligibility_1.computeAstrologerPermissions)({
            onboardingStatus: astro.onboarding_status,
            userStatus: u.status,
            userIsActive: u.is_active,
            isVerified: astro.is_verified,
            reapplyEligibleAfter: astro.reapply_eligible_after,
        });
        const userRoles = (u.user_roles || [])
            .map((ur) => ur.roles?.role_name)
            .filter((r) => Boolean(r));
        const effectiveRoles = userRoles.includes('ASTROLOGER')
            ? userRoles
            : ['ASTROLOGER', ...userRoles];
        const latestInterview = astro.astrologer_interviews?.[0] ?? null;
        const profile = {
            id: Number(astro.astrologer_id),
            userId: Number(astro.user_id),
            fullName: astro.display_name || astro.legal_name || u.full_name || 'Astrologer',
            displayName: astro.display_name,
            mobileNumber: u.mobile_no,
            email: u.email || null,
            profileImage: astro.profile_image || u.profile_image || null,
            approvalStatus: astro.onboarding_status || 'DRAFT',
            applicationStatus,
            isVerified: Boolean(astro.is_verified),
            isOnline: Boolean(astro.is_online),
            experienceYears: astro.experience_years ?? 0,
            avgRating: astro.avg_rating ? Number(astro.avg_rating) : 0,
            totalConsultations: astro.total_consultations ?? 0,
        };
        const onboarding = {
            applicationId: Number(astro.astrologer_id),
            applicationToken: astro.application_token ?? null,
            applicationStatus,
            rawStatus: astro.onboarding_status || 'DRAFT',
            draftStep: astro.draft_step ?? 1,
            adminRemarks: astro.admin_notes ?? null,
            rejectionReason: astro.rejection_reason ?? null,
            reapplyEligibleAfter: astro.reapply_eligible_after ?? null,
            submittedAt: astro.submitted_at ?? null,
            reviewedAt: astro.reviewed_at ?? null,
            actionRequired: applicationStatus === 'ACTION_REQUIRED'
                ? {
                    title: astro.action_required_title ?? 'Action Required',
                    message: astro.admin_notes ||
                        astro.rejection_reason ||
                        'Please update the requested details and resubmit.',
                    fields: astro.action_required_fields ?? [],
                }
                : null,
            interview: latestInterview
                ? {
                    interviewId: latestInterview.interview_id,
                    status: latestInterview.status,
                    scheduledAt: latestInterview.scheduled_at,
                    meetingUrl: latestInterview.meeting_url ?? null,
                    officialCallerNumbers: latestInterview.official_caller_nos ?? [],
                    shortlistedAt: latestInterview.shortlisted_at ?? null,
                    completedAt: latestInterview.completed_at ?? null,
                }
                : null,
        };
        return {
            user: {
                id: Number(u.user_id),
                mobileNumber: u.mobile_no,
                roles: effectiveRoles,
                accountStatus,
            },
            profile,
            onboarding,
            permissions,
        };
    }
    /**
     * A. POST /api/v1/astrologer/auth/register
     * Creates or reuses common user identity, assigns ASTROLOGER role (multi-role safe),
     * creates initial DRAFT astrologer profile + application token (preventing duplicates),
     * and sends a 4-digit verification OTP.
     */
    async register(input, meta = {}) {
        const phone = this.buildPhoneCandidates(input.mobileNumber, input.countryCode);
        const otpLength = env_1.env.ASTROLOGER_OTP_LENGTH || 4;
        const expirySeconds = env_1.env.ASTROLOGER_OTP_EXPIRY_SECONDS || 300;
        const cooldownSeconds = env_1.env.ASTROLOGER_OTP_RESEND_COOLDOWN_SECONDS || 60;
        const rawOtp = (0, crypto_2.generateOtp)(otpLength);
        const otpHash = this.formatSaltedOtpHash(rawOtp);
        const expiresAt = new Date(Date.now() + expirySeconds * 1000);
        const { user, astro, isNewRegistration } = await database_1.prisma.$transaction(async (tx) => {
            const existingUser = await astrologer_auth_repository_1.astrologerAuthRepository.findUserForRegistration(phone.candidates, tx);
            let userRecord;
            let hasAstroRole = false;
            let astroRecord = null;
            if (existingUser) {
                (0, astrologer_eligibility_1.assertAccountCanAuthenticate)({
                    userStatus: existingUser.status,
                    onboardingStatus: existingUser.astrologers_astrologers_user_idTousers?.onboarding_status,
                });
                userRecord = existingUser;
                hasAstroRole = existingUser.user_roles.some((ur) => ur.role_id === 2);
                astroRecord = existingUser.astrologers_astrologers_user_idTousers;
                if (input.email && !existingUser.email) {
                    await tx.users.update({
                        where: { user_id: existingUser.user_id },
                        data: { email: input.email },
                    });
                }
            }
            else {
                userRecord = await tx.users.create({
                    data: {
                        mobile_no: phone.e164,
                        country_code: phone.countryCode,
                        full_name: input.fullName || input.displayName || null,
                        email: input.email || null,
                        is_mobile_verified: false,
                        status: 'ACTIVE',
                        is_active: true,
                    },
                    select: {
                        user_id: true,
                        full_name: true,
                        status: true,
                        is_active: true,
                    },
                });
            }
            // Ensure ASTROLOGER role (role_id = 2) is linked without removing existing roles (e.g. CUSTOMER)
            if (!hasAstroRole) {
                await tx.user_roles.create({
                    data: {
                        user_id: userRecord.user_id,
                        role_id: 2,
                    },
                });
            }
            // Reuse existing astrologer profile if present, or create initial DRAFT profile
            let createdNewProfile = false;
            if (!astroRecord) {
                createdNewProfile = true;
                const appToken = generateApplicationToken();
                const created = await tx.astrologers.create({
                    data: {
                        user_id: userRecord.user_id,
                        display_name: input.displayName || input.fullName || userRecord.full_name || 'Astrologer',
                        legal_name: input.fullName || userRecord.full_name || null,
                        onboarding_status: 'DRAFT',
                        draft_step: 1,
                        application_token: appToken,
                        is_verified: false,
                        is_online: false,
                    },
                    select: {
                        astrologer_id: true,
                        onboarding_status: true,
                        application_token: true,
                    },
                });
                await tx.astrologer_status_history.create({
                    data: {
                        astrologer_id: created.astrologer_id,
                        from_status: null,
                        to_status: 'DRAFT',
                        actor_id: userRecord.user_id,
                        actor_role: 'ASTROLOGER',
                        reason: 'Astrologer registered and initial DRAFT application created',
                    },
                });
                astroRecord = created;
            }
            else if (!astroRecord.application_token) {
                // Ensure existing draft/profile always has an application token
                astroRecord = await tx.astrologers.update({
                    where: { astrologer_id: astroRecord.astrologer_id },
                    data: { application_token: generateApplicationToken() },
                    select: {
                        astrologer_id: true,
                        onboarding_status: true,
                        application_token: true,
                    },
                });
            }
            if (!createdNewProfile) {
                await astrologer_auth_repository_1.astrologerAuthRepository.revokeActiveOtps(astroRecord.astrologer_id, tx);
            }
            await astrologer_auth_repository_1.astrologerAuthRepository.createOtp({
                astrologerId: astroRecord.astrologer_id,
                mobileNumber: phone.e164,
                otpHash,
                expiresAt,
                resendCount: 0,
                deviceId: input.deviceId,
                deviceType: input.deviceType,
                fcmToken: input.fcmToken,
            }, tx);
            return {
                user: userRecord,
                astro: astroRecord,
                isNewRegistration: createdNewProfile,
            };
        }, ASTROLOGER_AUTH_TX_OPTIONS);
        try {
            await this.smsProvider.sendOtp(phone.e164, rawOtp, `Your DharmaDarshan Astrologer verification OTP is ${rawOtp}. Valid for ${Math.ceil(expirySeconds / 60)} minutes. Do not share this code.`);
            await audit_service_1.auditService.log({
                userId: user.user_id,
                phoneNumber: phone.e164,
                eventType: 'ASTROLOGER_REGISTER_OTP_SENT',
                ipAddress: meta.ipAddress,
                deviceId: input.deviceId,
                status: 'SUCCESS',
            });
        }
        catch {
            await audit_service_1.auditService.log({
                userId: user.user_id,
                phoneNumber: phone.e164,
                eventType: 'ASTROLOGER_OTP_DELIVERY_FAILED',
                ipAddress: meta.ipAddress,
                deviceId: input.deviceId,
                status: 'FAILED',
                failureReason: 'SMS_DELIVERY_FAILED',
            });
            if (env_1.env.NODE_ENV === 'production') {
                throw new app_error_1.BadRequestError('Failed to deliver OTP SMS. Please try again.', 'SMS_DELIVERY_FAILED');
            }
        }
        const applicationStatus = (0, astrologer_eligibility_1.normalizeApplicationStatus)(astro.onboarding_status, user.status, user.is_active);
        return {
            isNewRegistration,
            maskedPhoneNumber: (0, phone_1.maskPhoneNumber)(phone.e164),
            otpLength,
            expiresIn: expirySeconds,
            resendAfter: cooldownSeconds,
            applicationStatus,
            applicationToken: astro.application_token ?? null,
            ...(env_1.env.USE_SAMPLE_OTP &&
                env_1.env.NODE_ENV !== 'production' && {
                sampleOtp: env_1.env.DEV_SAMPLE_OTP || rawOtp,
            }),
        };
    }
    /**
     * B. POST /api/v1/astrologer/auth/login
     * Works for ALL registered astrologers (DRAFT, SUBMITTED, UNDER_REVIEW, ACTION_REQUIRED,
     * PROFILE_SHORTLISTED, UNDER_EVALUATION, SELECTED/APPROVED, REJECTED, and restricted SUSPENDED).
     * Admin approval is NOT required to log in and track application status.
     * Strictly rejects unregistered mobile numbers, customer-only users, and BLOCKED/DELETED accounts.
     */
    async initiateLogin(input, meta = {}) {
        const phone = this.buildPhoneCandidates(input.mobileNumber, input.countryCode);
        const astro = await astrologer_auth_repository_1.astrologerAuthRepository.findAstrologerByMobileCandidates(phone.candidates);
        if (!astro) {
            await audit_service_1.auditService.log({
                phoneNumber: phone.e164,
                eventType: 'ASTROLOGER_LOGIN_DENIED',
                ipAddress: meta.ipAddress,
                deviceId: input.deviceId,
                status: 'FAILED',
                failureReason: astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.ASTROLOGER_NOT_FOUND,
            });
            throw new app_error_1.NotFoundError('No astrologer account found for this mobile number.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.ASTROLOGER_NOT_FOUND);
        }
        const user = astro.users_astrologers_user_idTousers;
        // Only BLOCKED / DELETED accounts are barred from authenticating
        try {
            (0, astrologer_eligibility_1.assertAccountCanAuthenticate)({
                userStatus: user.status,
                onboardingStatus: astro.onboarding_status,
            });
        }
        catch (err) {
            await audit_service_1.auditService.log({
                userId: user.user_id,
                phoneNumber: phone.e164,
                eventType: 'ASTROLOGER_LOGIN_DENIED',
                ipAddress: meta.ipAddress,
                deviceId: input.deviceId,
                status: 'FAILED',
                failureReason: err?.errorCode || 'ACCOUNT_BLOCKED',
            });
            throw err;
        }
        const otpLength = env_1.env.ASTROLOGER_OTP_LENGTH || 4;
        const expirySeconds = env_1.env.ASTROLOGER_OTP_EXPIRY_SECONDS || 300;
        const cooldownSeconds = env_1.env.ASTROLOGER_OTP_RESEND_COOLDOWN_SECONDS || 60;
        const rawOtp = (0, crypto_2.generateOtp)(otpLength);
        const otpHash = this.formatSaltedOtpHash(rawOtp);
        const expiresAt = new Date(Date.now() + expirySeconds * 1000);
        await database_1.prisma.$transaction(async (tx) => {
            await astrologer_auth_repository_1.astrologerAuthRepository.revokeActiveOtps(astro.astrologer_id, tx);
            await astrologer_auth_repository_1.astrologerAuthRepository.createOtp({
                astrologerId: astro.astrologer_id,
                mobileNumber: phone.e164,
                otpHash,
                expiresAt,
                resendCount: 0,
                deviceId: input.deviceId,
                deviceType: input.deviceType,
                fcmToken: input.fcmToken,
            }, tx);
        }, ASTROLOGER_AUTH_TX_OPTIONS);
        try {
            await this.smsProvider.sendOtp(phone.e164, rawOtp, `Your DharmaDarshan Astrologer login OTP is ${rawOtp}. Valid for ${Math.ceil(expirySeconds / 60)} minutes. Do not share this code.`);
            await audit_service_1.auditService.log({
                userId: user.user_id,
                phoneNumber: phone.e164,
                eventType: 'ASTROLOGER_OTP_SENT',
                ipAddress: meta.ipAddress,
                deviceId: input.deviceId,
                status: 'SUCCESS',
            });
        }
        catch {
            await audit_service_1.auditService.log({
                userId: user.user_id,
                phoneNumber: phone.e164,
                eventType: 'ASTROLOGER_OTP_DELIVERY_FAILED',
                ipAddress: meta.ipAddress,
                deviceId: input.deviceId,
                status: 'FAILED',
                failureReason: 'SMS_DELIVERY_FAILED',
            });
            if (env_1.env.NODE_ENV === 'production') {
                throw new app_error_1.BadRequestError('Failed to deliver OTP SMS. Please try again.', 'SMS_DELIVERY_FAILED');
            }
        }
        const applicationStatus = (0, astrologer_eligibility_1.normalizeApplicationStatus)(astro.onboarding_status, user.status, user.is_active);
        return {
            maskedPhoneNumber: (0, phone_1.maskPhoneNumber)(phone.e164),
            otpLength,
            expiresIn: expirySeconds,
            resendAfter: cooldownSeconds,
            applicationStatus,
            applicationToken: astro.application_token ?? null,
            ...(env_1.env.USE_SAMPLE_OTP &&
                env_1.env.NODE_ENV !== 'production' && {
                sampleOtp: env_1.env.DEV_SAMPLE_OTP || rawOtp,
            }),
        };
    }
    /**
     * C. POST /api/v1/astrologer/auth/verify-otp
     * Verifies OTP, marks mobile verified, creates astrologer session, and returns
     * standardized Section 7 payload (tokens + user + profile + onboarding + permissions).
     */
    async verifyOtp(input, meta = {}) {
        const phone = this.buildPhoneCandidates(input.mobileNumber, input.countryCode);
        const astro = await astrologer_auth_repository_1.astrologerAuthRepository.findAstrologerByMobileCandidates(phone.candidates);
        if (!astro) {
            throw new app_error_1.NotFoundError('No astrologer account found for this mobile number.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.ASTROLOGER_NOT_FOUND);
        }
        const user = astro.users_astrologers_user_idTousers;
        (0, astrologer_eligibility_1.assertAccountCanAuthenticate)({
            userStatus: user.status,
            onboardingStatus: astro.onboarding_status,
        });
        const latestOtp = await astrologer_auth_repository_1.astrologerAuthRepository.findLatestActiveOtpForAstrologer(astro.astrologer_id, phone.e164);
        if (!latestOtp) {
            throw new app_error_1.BadRequestError('No active OTP found. Please request a new OTP.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.INVALID_OTP);
        }
        const maxAttempts = env_1.env.ASTROLOGER_OTP_MAX_ATTEMPTS || 5;
        if (latestOtp.attempts >= maxAttempts) {
            await astrologer_auth_repository_1.astrologerAuthRepository.revokeOtpById(latestOtp.id);
            throw new app_error_1.RateLimitError('Maximum OTP verification attempts exceeded. Please request a new OTP.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.OTP_ATTEMPTS_EXCEEDED);
        }
        if (latestOtp.expires_at < new Date()) {
            await astrologer_auth_repository_1.astrologerAuthRepository.revokeOtpById(latestOtp.id);
            await audit_service_1.auditService.log({
                userId: user.user_id,
                phoneNumber: phone.e164,
                eventType: 'ASTROLOGER_OTP_EXPIRED',
                ipAddress: meta.ipAddress,
                deviceId: input.deviceId || latestOtp.device_id || undefined,
                status: 'FAILED',
                failureReason: astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.OTP_EXPIRED,
            });
            throw new app_error_1.BadRequestError('OTP has expired. Please request a new verification code.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.OTP_EXPIRED);
        }
        const isValid = this.verifySaltedOtpHash(input.otp, latestOtp.otp_hash);
        if (!isValid) {
            const updatedOtp = await astrologer_auth_repository_1.astrologerAuthRepository.incrementOtpAttempts(latestOtp.id);
            await audit_service_1.auditService.log({
                userId: user.user_id,
                phoneNumber: phone.e164,
                eventType: 'ASTROLOGER_OTP_FAILED',
                ipAddress: meta.ipAddress,
                deviceId: input.deviceId || latestOtp.device_id || undefined,
                status: 'FAILED',
                failureReason: astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.INVALID_OTP,
            });
            if (updatedOtp.attempts >= maxAttempts) {
                await astrologer_auth_repository_1.astrologerAuthRepository.revokeOtpById(latestOtp.id);
                throw new app_error_1.RateLimitError('Maximum OTP verification attempts exceeded. Please request a new OTP.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.OTP_ATTEMPTS_EXCEEDED);
            }
            throw new app_error_1.BadRequestError('Invalid OTP entered. Please check and try again.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.INVALID_OTP);
        }
        const resolvedDeviceId = input.deviceId || latestOtp.device_id || undefined;
        const resolvedDeviceType = input.deviceType || latestOtp.device_type || undefined;
        const resolvedFcmToken = input.fcmToken || latestOtp.fcm_token || undefined;
        const rawRefreshToken = (0, crypto_2.generateOpaqueToken)(32);
        const refreshTokenHash = (0, crypto_2.hashToken)(rawRefreshToken);
        const refreshTtlDays = env_1.env.ASTROLOGER_REFRESH_TOKEN_TTL_DAYS || 30;
        const sessionExpiresAt = new Date(Date.now() + refreshTtlDays * 24 * 60 * 60 * 1000);
        const session = await database_1.prisma.$transaction(async (tx) => {
            await astrologer_auth_repository_1.astrologerAuthRepository.markOtpVerified(latestOtp.id, tx);
            // Mark mobile as verified on the common users record
            await tx.users.update({
                where: { user_id: user.user_id },
                data: { is_mobile_verified: true, updated_on: new Date() },
            });
            if (resolvedDeviceId) {
                await astrologer_auth_repository_1.astrologerAuthRepository.revokeDeviceSessions(astro.astrologer_id, resolvedDeviceId, tx);
            }
            const existingAstroRole = await tx.user_roles.findFirst({
                where: { user_id: user.user_id, role_id: 2 },
            });
            if (!existingAstroRole) {
                await tx.user_roles.create({
                    data: { user_id: user.user_id, role_id: 2 },
                });
            }
            const createdSession = await astrologer_auth_repository_1.astrologerAuthRepository.createSession({
                astrologerId: astro.astrologer_id,
                refreshTokenHash,
                deviceId: resolvedDeviceId,
                deviceType: resolvedDeviceType,
                fcmToken: resolvedFcmToken,
                ipAddress: meta.ipAddress,
                userAgent: meta.userAgent,
                expiresAt: sessionExpiresAt,
            }, tx);
            if (resolvedFcmToken) {
                const existingDevice = await tx.user_devices.findFirst({
                    where: { user_id: user.user_id, device_token: resolvedFcmToken },
                });
                if (existingDevice) {
                    await tx.user_devices.update({
                        where: { device_id: existingDevice.device_id },
                        data: { is_active: true, login_time: new Date() },
                    });
                }
                else {
                    await tx.user_devices.create({
                        data: {
                            user_id: user.user_id,
                            device_type: resolvedDeviceType || 'ANDROID',
                            device_token: resolvedFcmToken,
                            is_active: true,
                        },
                    });
                }
            }
            await audit_service_1.auditService.log({
                userId: user.user_id,
                phoneNumber: phone.e164,
                eventType: 'ASTROLOGER_LOGIN_SUCCESS',
                ipAddress: meta.ipAddress,
                deviceId: resolvedDeviceId,
                status: 'SUCCESS',
            }, tx);
            return createdSession;
        }, ASTROLOGER_AUTH_TX_OPTIONS);
        const authContext = this.buildAuthContextPayload(astro);
        const accessToken = this.generateAccessToken(user.user_id, astro.astrologer_id, session.id, authContext.user.roles);
        return {
            accessToken,
            refreshToken: rawRefreshToken,
            tokenType: 'Bearer',
            expiresIn: this.getAccessTokenTtlSeconds(),
            ...authContext,
            astrologer: authContext.profile,
        };
    }
    /**
     * D. POST /api/v1/astrologer/auth/resend-otp
     */
    async resendOtp(input, meta = {}) {
        const phone = this.buildPhoneCandidates(input.mobileNumber, input.countryCode);
        const astro = await astrologer_auth_repository_1.astrologerAuthRepository.findAstrologerByMobileCandidates(phone.candidates);
        if (!astro) {
            throw new app_error_1.NotFoundError('No astrologer account found for this mobile number.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.ASTROLOGER_NOT_FOUND);
        }
        const user = astro.users_astrologers_user_idTousers;
        (0, astrologer_eligibility_1.assertAccountCanAuthenticate)({
            userStatus: user.status,
            onboardingStatus: astro.onboarding_status,
        });
        const latestOtp = await astrologer_auth_repository_1.astrologerAuthRepository.findLatestOtpForAstrologer(astro.astrologer_id, phone.e164);
        const cooldownSeconds = env_1.env.ASTROLOGER_OTP_RESEND_COOLDOWN_SECONDS || 60;
        const maxResends = env_1.env.ASTROLOGER_OTP_MAX_RESENDS || 5;
        const otpLength = env_1.env.ASTROLOGER_OTP_LENGTH || 4;
        const expirySeconds = env_1.env.ASTROLOGER_OTP_EXPIRY_SECONDS || 300;
        const now = new Date();
        let nextResendCount = 1;
        if (latestOtp && latestOtp.verified_at === null) {
            const elapsedSeconds = Math.floor((now.getTime() - latestOtp.last_sent_at.getTime()) / 1000);
            if (elapsedSeconds < cooldownSeconds) {
                const remaining = cooldownSeconds - elapsedSeconds;
                throw new app_error_1.RateLimitError(`Please wait ${remaining} seconds before requesting a new OTP.`, astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.RESEND_COOLDOWN_ACTIVE);
            }
            if (latestOtp.resend_count >= maxResends) {
                throw new app_error_1.RateLimitError('Maximum OTP resend limit reached. Please try again later.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.RESEND_LIMIT_EXCEEDED);
            }
            nextResendCount = latestOtp.resend_count + 1;
        }
        const rawOtp = (0, crypto_2.generateOtp)(otpLength);
        const otpHash = this.formatSaltedOtpHash(rawOtp);
        const expiresAt = new Date(now.getTime() + expirySeconds * 1000);
        await database_1.prisma.$transaction(async (tx) => {
            await astrologer_auth_repository_1.astrologerAuthRepository.revokeActiveOtps(astro.astrologer_id, tx);
            await astrologer_auth_repository_1.astrologerAuthRepository.createOtp({
                astrologerId: astro.astrologer_id,
                mobileNumber: phone.e164,
                otpHash,
                expiresAt,
                resendCount: nextResendCount,
                deviceId: input.deviceId || latestOtp?.device_id || undefined,
                deviceType: input.deviceType || latestOtp?.device_type || undefined,
                fcmToken: input.fcmToken || latestOtp?.fcm_token || undefined,
            }, tx);
        }, ASTROLOGER_AUTH_TX_OPTIONS);
        try {
            await this.smsProvider.sendOtp(phone.e164, rawOtp, `Your new DharmaDarshan Astrologer login OTP is ${rawOtp}. Valid for ${Math.ceil(expirySeconds / 60)} minutes.`);
            await audit_service_1.auditService.log({
                userId: user.user_id,
                phoneNumber: phone.e164,
                eventType: 'ASTROLOGER_OTP_RESENT',
                ipAddress: meta.ipAddress,
                deviceId: input.deviceId || latestOtp?.device_id || undefined,
                status: 'SUCCESS',
            });
        }
        catch {
            await audit_service_1.auditService.log({
                userId: user.user_id,
                phoneNumber: phone.e164,
                eventType: 'ASTROLOGER_OTP_DELIVERY_FAILED',
                ipAddress: meta.ipAddress,
                deviceId: input.deviceId || latestOtp?.device_id || undefined,
                status: 'FAILED',
                failureReason: 'SMS_DELIVERY_FAILED',
            });
            if (env_1.env.NODE_ENV === 'production') {
                throw new app_error_1.BadRequestError('Failed to deliver OTP SMS. Please try again.', 'SMS_DELIVERY_FAILED');
            }
        }
        return {
            maskedPhoneNumber: (0, phone_1.maskPhoneNumber)(phone.e164),
            otpLength,
            expiresIn: expirySeconds,
            resendAfter: cooldownSeconds,
            ...(env_1.env.USE_SAMPLE_OTP &&
                env_1.env.NODE_ENV !== 'production' && {
                sampleOtp: env_1.env.DEV_SAMPLE_OTP || rawOtp,
            }),
        };
    }
    /**
     * E. POST /api/v1/astrologer/auth/refresh-token
     */
    async refreshToken(rawRefreshToken, meta = {}) {
        const tokenHash = (0, crypto_2.hashToken)(rawRefreshToken);
        const session = await astrologer_auth_repository_1.astrologerAuthRepository.findSessionByRefreshTokenHash(tokenHash);
        if (!session) {
            throw new app_error_1.UnauthorizedError('Invalid refresh token.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.INVALID_REFRESH_TOKEN);
        }
        if (session.revoked_at !== null) {
            await astrologer_auth_repository_1.astrologerAuthRepository.revokeAllSessionsForAstrologer(session.astrologer_id);
            await audit_service_1.auditService.log({
                eventType: 'ASTROLOGER_TOKEN_REUSE_DETECTED',
                ipAddress: meta.ipAddress,
                deviceId: session.device_id || undefined,
                status: 'FAILED',
                failureReason: astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.INVALID_REFRESH_TOKEN,
            });
            throw new app_error_1.UnauthorizedError('Refresh token has been revoked. Please log in again.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.INVALID_REFRESH_TOKEN);
        }
        if (session.expires_at < new Date()) {
            await astrologer_auth_repository_1.astrologerAuthRepository.revokeSessionById(session.id);
            throw new app_error_1.UnauthorizedError('Session has expired. Please log in again.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.SESSION_EXPIRED);
        }
        const astro = await astrologer_auth_repository_1.astrologerAuthRepository.findAstrologerById(session.astrologer_id);
        if (!astro) {
            await astrologer_auth_repository_1.astrologerAuthRepository.revokeSessionById(session.id);
            throw new app_error_1.NotFoundError('Astrologer account not found.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.ASTROLOGER_NOT_FOUND);
        }
        const user = astro.users_astrologers_user_idTousers;
        // Account-level block/delete check; pending/draft/selected/restricted suspended may refresh to read live status
        try {
            (0, astrologer_eligibility_1.assertAccountCanAuthenticate)({
                userStatus: user.status,
                onboardingStatus: astro.onboarding_status,
            });
        }
        catch (err) {
            await astrologer_auth_repository_1.astrologerAuthRepository.revokeAllSessionsForAstrologer(astro.astrologer_id);
            throw err;
        }
        const newRawRefreshToken = (0, crypto_2.generateOpaqueToken)(32);
        const newRefreshTokenHash = (0, crypto_2.hashToken)(newRawRefreshToken);
        const refreshTtlDays = env_1.env.ASTROLOGER_REFRESH_TOKEN_TTL_DAYS || 30;
        const newExpiresAt = new Date(Date.now() + refreshTtlDays * 24 * 60 * 60 * 1000);
        await database_1.prisma.$transaction(async (tx) => {
            const current = await astrologer_auth_repository_1.astrologerAuthRepository.findSessionById(session.id, tx);
            if (!current || current.revoked_at !== null) {
                throw new app_error_1.UnauthorizedError('Refresh token has already been rotated or revoked.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.INVALID_REFRESH_TOKEN);
            }
            await astrologer_auth_repository_1.astrologerAuthRepository.rotateSessionRefreshToken(current.id, newRefreshTokenHash, newExpiresAt, tx);
            await audit_service_1.auditService.log({
                userId: user.user_id,
                eventType: 'ASTROLOGER_TOKEN_REFRESHED',
                ipAddress: meta.ipAddress,
                deviceId: current.device_id || undefined,
                status: 'SUCCESS',
            }, tx);
        }, ASTROLOGER_AUTH_TX_OPTIONS);
        const authContext = this.buildAuthContextPayload(astro);
        const newAccessToken = this.generateAccessToken(user.user_id, astro.astrologer_id, session.id, authContext.user.roles);
        return {
            accessToken: newAccessToken,
            refreshToken: newRawRefreshToken,
            tokenType: 'Bearer',
            expiresIn: this.getAccessTokenTtlSeconds(),
            ...authContext,
            astrologer: authContext.profile,
        };
    }
    /**
     * F. POST /api/v1/astrologer/auth/logout
     */
    async logout(sessionId, userId, astrologerId, rawRefreshToken, meta = {}) {
        await database_1.prisma.$transaction(async (tx) => {
            await astrologer_auth_repository_1.astrologerAuthRepository.revokeSessionById(sessionId, tx);
            if (rawRefreshToken) {
                const tokenHash = (0, crypto_2.hashToken)(rawRefreshToken);
                const matched = await astrologer_auth_repository_1.astrologerAuthRepository.findSessionByRefreshTokenHash(tokenHash, tx);
                if (matched && matched.astrologer_id === astrologerId && matched.id !== sessionId) {
                    await astrologer_auth_repository_1.astrologerAuthRepository.revokeSessionById(matched.id, tx);
                }
            }
            await audit_service_1.auditService.log({
                userId,
                eventType: 'ASTROLOGER_LOGOUT',
                ipAddress: meta.ipAddress,
                status: 'SUCCESS',
            }, tx);
        }, ASTROLOGER_AUTH_TX_OPTIONS);
    }
    /**
     * G. GET /api/v1/astrologer/auth/me
     * Returns full live profile + onboarding status + server-controlled permissions.
     */
    async getProfile(astrologerId) {
        const astro = await astrologer_auth_repository_1.astrologerAuthRepository.findAstrologerById(astrologerId);
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer account not found.', astrologer_auth_types_1.ASTROLOGER_AUTH_ERROR_CODES.ASTROLOGER_NOT_FOUND);
        }
        const user = astro.users_astrologers_user_idTousers;
        (0, astrologer_eligibility_1.assertAccountCanAuthenticate)({
            userStatus: user.status,
            onboardingStatus: astro.onboarding_status,
        });
        const authContext = this.buildAuthContextPayload(astro);
        return {
            ...authContext.profile,
            ...authContext,
        };
    }
}
exports.AstrologerAuthService = AstrologerAuthService;
exports.astrologerAuthService = new AstrologerAuthService();
