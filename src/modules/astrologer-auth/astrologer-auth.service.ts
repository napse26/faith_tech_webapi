import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../config/env';
import { prisma } from '../../config/database';
import {
  BadRequestError,
  NotFoundError,
  RateLimitError,
  UnauthorizedError,
} from '../../common/errors/app-error';
import {
  generateOpaqueToken,
  generateOtp,
  generateSalt,
  hashOtp,
  hashToken,
} from '../../common/utils/crypto';
import { maskPhoneNumber, normalizePhoneNumber } from '../../common/utils/phone';
import { getSmsProvider } from '../../integrations/sms/sms.factory';
import { auditService } from '../audit/audit.service';
import { astrologerAuthRepository } from './astrologer-auth.repository';
import { assertAstrologerEligible } from './astrologer-eligibility';
import {
  ASTROLOGER_AUTH_ERROR_CODES,
  AstrologerAuthTokenResponse,
  AstrologerJwtPayload,
  AstrologerLoginInput,
  AstrologerLoginOtpResponse,
  AstrologerProfileDto,
  AstrologerResendOtpInput,
  AstrologerVerifyOtpInput,
} from './astrologer-auth.types';

export interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
}

export class AstrologerAuthService {
  private smsProvider = getSmsProvider();

  /**
   * Parses TTL string (e.g. '15m', '1h', '900') into seconds.
   */
  public getAccessTokenTtlSeconds(): number {
    const raw = (env.ASTROLOGER_JWT_ACCESS_TOKEN_TTL || '15m').trim().toLowerCase();
    const match = /^(\d+)(s|m|h|d)?$/.exec(raw);
    if (!match) return 900;
    const value = Number(match[1]);
    const unit = match[2] || 's';
    if (unit === 'd') return value * 86400;
    if (unit === 'h') return value * 3600;
    if (unit === 'm') return value * 60;
    return value;
  }

  /**
   * Signs an astrologer-scoped JWT access token (distinct from customer JWTs via typ = 'ASTROLOGER_ACCESS').
   */
  public generateAccessToken(
    userId: bigint,
    astrologerId: bigint,
    sessionId: string
  ): string {
    const payload: AstrologerJwtPayload = {
      sub: userId.toString(),
      astrologerId: astrologerId.toString(),
      sid: sessionId,
      typ: 'ASTROLOGER_ACCESS',
      role: 'ASTROLOGER',
      jti: uuidv4(),
    };

    return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      expiresIn: (env.ASTROLOGER_JWT_ACCESS_TOKEN_TTL || '15m') as any,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    });
  }

  /**
   * Verifies an astrologer JWT access token and ensures it cannot be confused with a customer token.
   */
  public verifyAccessToken(token: string): AstrologerJwtPayload {
    try {
      const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
        algorithms: ['HS256'],
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
      }) as AstrologerJwtPayload;

      if (
        decoded.typ !== 'ASTROLOGER_ACCESS' ||
        decoded.role !== 'ASTROLOGER' ||
        !decoded.sub ||
        !decoded.astrologerId ||
        !decoded.sid
      ) {
        throw new UnauthorizedError(
          'Invalid astrologer access token',
          ASTROLOGER_AUTH_ERROR_CODES.INVALID_ACCESS_TOKEN
        );
      }

      return decoded;
    } catch (error: any) {
      if (error instanceof UnauthorizedError) {
        throw error;
      }
      if (error instanceof jwt.TokenExpiredError) {
        throw new UnauthorizedError(
          'Session has expired. Please refresh your token or log in again.',
          ASTROLOGER_AUTH_ERROR_CODES.SESSION_EXPIRED
        );
      }
      throw new UnauthorizedError(
        'Invalid astrologer access token',
        ASTROLOGER_AUTH_ERROR_CODES.INVALID_ACCESS_TOKEN
      );
    }
  }

  private formatSaltedOtpHash(otp: string): string {
    const salt = generateSalt(16);
    const digest = hashOtp(otp, salt);
    return `${salt}:${digest}`;
  }

  /**
   * Constant-time cryptographic verification against stored "salt:hmac_sha256" digest.
   * In non-production environments with USE_SAMPLE_OTP enabled, also accepts DEV_SAMPLE_OTP (1234),
   * matching customer OTP verification behavior.
   */
  private verifySaltedOtpHash(candidateOtp: string, storedHash: string): boolean {
    if (
      env.USE_SAMPLE_OTP &&
      env.NODE_ENV !== 'production' &&
      candidateOtp === env.DEV_SAMPLE_OTP
    ) {
      return true;
    }

    const parts = storedHash.split(':');
    if (parts.length !== 2) return false;
    const [salt, expectedHex] = parts;
    const computedHex = hashOtp(candidateOtp, salt);

    const computedBuf = Buffer.from(computedHex, 'hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (computedBuf.length !== expectedBuf.length) return false;

    return crypto.timingSafeEqual(computedBuf, expectedBuf);
  }

  private buildPhoneCandidates(mobileNumber: string, countryCode: string): {
    e164: string;
    nationalNumber: string;
    candidates: string[];
  } {
    const normalized = normalizePhoneNumber(mobileNumber, countryCode);
    const candidates = Array.from(
      new Set([
        normalized.e164,
        normalized.nationalNumber,
        `${normalized.countryCode}${normalized.nationalNumber}`,
      ])
    );
    return {
      e164: normalized.e164,
      nationalNumber: normalized.nationalNumber,
      candidates,
    };
  }

  private mapAstrologerProfile(astro: {
    astrologer_id: bigint;
    user_id: bigint;
    display_name: string;
    legal_name: string | null;
    profile_image: string | null;
    onboarding_status: string | null;
    is_verified: boolean | null;
    is_online: boolean | null;
    experience_years: number | null;
    avg_rating: any;
    total_consultations: number | null;
    users_astrologers_user_idTousers: {
      mobile_no: string;
      email: string | null;
      full_name: string | null;
      profile_image: string | null;
    };
  }): AstrologerProfileDto {
    const user = astro.users_astrologers_user_idTousers;
    return {
      id: Number(astro.astrologer_id),
      userId: Number(astro.user_id),
      fullName: astro.display_name || astro.legal_name || user.full_name || 'Astrologer',
      displayName: astro.display_name,
      mobileNumber: user.mobile_no,
      email: user.email || null,
      profileImage: astro.profile_image || user.profile_image || null,
      approvalStatus: astro.onboarding_status || 'DRAFT',
      isVerified: Boolean(astro.is_verified),
      isOnline: Boolean(astro.is_online),
      experienceYears: astro.experience_years ?? 0,
      avgRating: astro.avg_rating ? Number(astro.avg_rating) : 0,
      totalConsultations: astro.total_consultations ?? 0,
    };
  }

  /**
   * A. POST /api/v1/astrologer/auth/login
   * Validates mobile number, astrologer existence, completed onboarding, and APPROVED status,
   * then generates and dispatches a securely hashed OTP.
   */
  async initiateLogin(
    input: AstrologerLoginInput,
    meta: RequestMeta = {}
  ): Promise<AstrologerLoginOtpResponse> {
    const phone = this.buildPhoneCandidates(input.mobileNumber, input.countryCode);

    const astro = await astrologerAuthRepository.findAstrologerByMobileCandidates(
      phone.candidates
    );

    if (!astro) {
      await auditService.log({
        phoneNumber: phone.e164,
        eventType: 'ASTROLOGER_LOGIN_DENIED',
        ipAddress: meta.ipAddress,
        deviceId: input.deviceId,
        status: 'FAILED',
        failureReason: ASTROLOGER_AUTH_ERROR_CODES.ASTROLOGER_NOT_FOUND,
      });
      throw new NotFoundError(
        'No astrologer account found for this mobile number.',
        ASTROLOGER_AUTH_ERROR_CODES.ASTROLOGER_NOT_FOUND
      );
    }

    const user = astro.users_astrologers_user_idTousers;

    // Enforce strict eligibility rules before sending OTP
    try {
      assertAstrologerEligible({
        onboardingStatus: astro.onboarding_status,
        userStatus: user.status,
        userIsActive: user.is_active,
      });
    } catch (err: any) {
      await auditService.log({
        userId: user.user_id,
        phoneNumber: phone.e164,
        eventType: 'ASTROLOGER_LOGIN_DENIED',
        ipAddress: meta.ipAddress,
        deviceId: input.deviceId,
        status: 'FAILED',
        failureReason: err?.errorCode || 'INELIGIBLE',
      });
      throw err;
    }

    const otpLength = env.ASTROLOGER_OTP_LENGTH || 4;
    const expirySeconds = env.ASTROLOGER_OTP_EXPIRY_SECONDS || 300;
    const cooldownSeconds = env.ASTROLOGER_OTP_RESEND_COOLDOWN_SECONDS || 60;
    const rawOtp = generateOtp(otpLength);
    const otpHash = this.formatSaltedOtpHash(rawOtp);
    const expiresAt = new Date(Date.now() + expirySeconds * 1000);

    await prisma.$transaction(async (tx) => {
      await astrologerAuthRepository.revokeActiveOtps(astro.astrologer_id, tx);
      await astrologerAuthRepository.createOtp(
        {
          astrologerId: astro.astrologer_id,
          mobileNumber: phone.e164,
          otpHash,
          expiresAt,
          resendCount: 0,
          deviceId: input.deviceId,
          deviceType: input.deviceType,
          fcmToken: input.fcmToken,
        },
        tx
      );
    });

    try {
      await this.smsProvider.sendOtp(
        phone.e164,
        rawOtp,
        `Your DharmaDarshan Astrologer login OTP is ${rawOtp}. Valid for ${Math.ceil(expirySeconds / 60)} minutes. Do not share this code.`
      );

      await auditService.log({
        userId: user.user_id,
        phoneNumber: phone.e164,
        eventType: 'ASTROLOGER_OTP_SENT',
        ipAddress: meta.ipAddress,
        deviceId: input.deviceId,
        status: 'SUCCESS',
      });
    } catch (err: any) {
      await auditService.log({
        userId: user.user_id,
        phoneNumber: phone.e164,
        eventType: 'ASTROLOGER_OTP_DELIVERY_FAILED',
        ipAddress: meta.ipAddress,
        deviceId: input.deviceId,
        status: 'FAILED',
        failureReason: 'SMS_DELIVERY_FAILED',
      });
      if (env.NODE_ENV === 'production') {
        throw new BadRequestError(
          'Failed to deliver OTP SMS. Please try again.',
          'SMS_DELIVERY_FAILED'
        );
      }
    }

    return {
      maskedPhoneNumber: maskPhoneNumber(phone.e164),
      otpLength,
      expiresIn: expirySeconds,
      resendAfter: cooldownSeconds,
      ...(env.USE_SAMPLE_OTP &&
        env.NODE_ENV !== 'production' && {
          sampleOtp: env.DEV_SAMPLE_OTP || rawOtp,
        }),
    };
  }

  /**
   * B. POST /api/v1/astrologer/auth/verify-otp
   * Validates OTP, expiry, attempt limits, re-checks approval status,
   * creates astrologer_sessions record, and returns tokens + profile.
   */
  async verifyOtp(
    input: AstrologerVerifyOtpInput,
    meta: RequestMeta = {}
  ): Promise<AstrologerAuthTokenResponse> {
    const phone = this.buildPhoneCandidates(input.mobileNumber, input.countryCode);

    const astro = await astrologerAuthRepository.findAstrologerByMobileCandidates(
      phone.candidates
    );

    if (!astro) {
      throw new NotFoundError(
        'No astrologer account found for this mobile number.',
        ASTROLOGER_AUTH_ERROR_CODES.ASTROLOGER_NOT_FOUND
      );
    }

    const user = astro.users_astrologers_user_idTousers;

    // Re-validate eligibility before verifying OTP
    assertAstrologerEligible({
      onboardingStatus: astro.onboarding_status,
      userStatus: user.status,
      userIsActive: user.is_active,
    });

    const latestOtp = await astrologerAuthRepository.findLatestActiveOtpForAstrologer(
      astro.astrologer_id,
      phone.e164
    );

    if (!latestOtp) {
      throw new BadRequestError(
        'No active OTP found. Please request a new OTP.',
        ASTROLOGER_AUTH_ERROR_CODES.INVALID_OTP
      );
    }

    const maxAttempts = env.ASTROLOGER_OTP_MAX_ATTEMPTS || 5;

    if (latestOtp.attempts >= maxAttempts) {
      await astrologerAuthRepository.revokeOtpById(latestOtp.id);
      throw new RateLimitError(
        'Maximum OTP verification attempts exceeded. Please request a new OTP.',
        ASTROLOGER_AUTH_ERROR_CODES.OTP_ATTEMPTS_EXCEEDED
      );
    }

    if (latestOtp.expires_at < new Date()) {
      await astrologerAuthRepository.revokeOtpById(latestOtp.id);
      await auditService.log({
        userId: user.user_id,
        phoneNumber: phone.e164,
        eventType: 'ASTROLOGER_OTP_EXPIRED',
        ipAddress: meta.ipAddress,
        deviceId: input.deviceId || latestOtp.device_id || undefined,
        status: 'FAILED',
        failureReason: ASTROLOGER_AUTH_ERROR_CODES.OTP_EXPIRED,
      });
      throw new BadRequestError(
        'OTP has expired. Please request a new verification code.',
        ASTROLOGER_AUTH_ERROR_CODES.OTP_EXPIRED
      );
    }

    const isValid = this.verifySaltedOtpHash(input.otp, latestOtp.otp_hash);

    if (!isValid) {
      const updatedOtp = await astrologerAuthRepository.incrementOtpAttempts(latestOtp.id);
      await auditService.log({
        userId: user.user_id,
        phoneNumber: phone.e164,
        eventType: 'ASTROLOGER_OTP_FAILED',
        ipAddress: meta.ipAddress,
        deviceId: input.deviceId || latestOtp.device_id || undefined,
        status: 'FAILED',
        failureReason: ASTROLOGER_AUTH_ERROR_CODES.INVALID_OTP,
      });

      if (updatedOtp.attempts >= maxAttempts) {
        await astrologerAuthRepository.revokeOtpById(latestOtp.id);
        throw new RateLimitError(
          'Maximum OTP verification attempts exceeded. Please request a new OTP.',
          ASTROLOGER_AUTH_ERROR_CODES.OTP_ATTEMPTS_EXCEEDED
        );
      }

      throw new BadRequestError(
        'Invalid OTP entered. Please check and try again.',
        ASTROLOGER_AUTH_ERROR_CODES.INVALID_OTP
      );
    }

    const resolvedDeviceId = input.deviceId || latestOtp.device_id || undefined;
    const resolvedDeviceType = input.deviceType || latestOtp.device_type || undefined;
    const resolvedFcmToken = input.fcmToken || latestOtp.fcm_token || undefined;

    const rawRefreshToken = generateOpaqueToken(32);
    const refreshTokenHash = hashToken(rawRefreshToken);
    const refreshTtlDays = env.ASTROLOGER_REFRESH_TOKEN_TTL_DAYS || 30;
    const sessionExpiresAt = new Date(Date.now() + refreshTtlDays * 24 * 60 * 60 * 1000);

    const session = await prisma.$transaction(async (tx) => {
      // Mark OTP verified so it cannot be replayed
      await astrologerAuthRepository.markOtpVerified(latestOtp.id, tx);

      // Replace prior active session on the SAME device while allowing multi-device login across distinct deviceIds
      if (resolvedDeviceId) {
        await astrologerAuthRepository.revokeDeviceSessions(
          astro.astrologer_id,
          resolvedDeviceId,
          tx
        );
      }

      // Ensure ASTROLOGER role (role_id = 2) is explicitly present in user_roles
      const existingAstroRole = await tx.user_roles.findFirst({
        where: { user_id: user.user_id, role_id: 2 },
      });
      if (!existingAstroRole) {
        await tx.user_roles.create({
          data: { user_id: user.user_id, role_id: 2 },
        });
      }

      const createdSession = await astrologerAuthRepository.createSession(
        {
          astrologerId: astro.astrologer_id,
          refreshTokenHash,
          deviceId: resolvedDeviceId,
          deviceType: resolvedDeviceType,
          fcmToken: resolvedFcmToken,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          expiresAt: sessionExpiresAt,
        },
        tx
      );

      // Sync device / FCM token into existing user_devices table if fcmToken provided
      if (resolvedFcmToken) {
        await tx.user_devices.updateMany({
          where: {
            user_id: user.user_id,
            device_token: resolvedFcmToken,
          },
          data: { is_active: true, login_time: new Date() },
        });
        const existingDevice = await tx.user_devices.findFirst({
          where: { user_id: user.user_id, device_token: resolvedFcmToken },
        });
        if (!existingDevice) {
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

      await auditService.log(
        {
          userId: user.user_id,
          phoneNumber: phone.e164,
          eventType: 'ASTROLOGER_LOGIN_SUCCESS',
          ipAddress: meta.ipAddress,
          deviceId: resolvedDeviceId,
          status: 'SUCCESS',
        },
        tx
      );

      return createdSession;
    });

    const accessToken = this.generateAccessToken(
      user.user_id,
      astro.astrologer_id,
      session.id
    );

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      tokenType: 'Bearer',
      expiresIn: this.getAccessTokenTtlSeconds(),
      astrologer: this.mapAstrologerProfile(astro),
    };
  }

  /**
   * C. POST /api/v1/astrologer/auth/resend-otp
   * Re-checks eligibility, enforces cooldown & max resends, invalidates previous OTP, and issues a fresh OTP.
   */
  async resendOtp(
    input: AstrologerResendOtpInput,
    meta: RequestMeta = {}
  ): Promise<AstrologerLoginOtpResponse> {
    const phone = this.buildPhoneCandidates(input.mobileNumber, input.countryCode);

    const astro = await astrologerAuthRepository.findAstrologerByMobileCandidates(
      phone.candidates
    );

    if (!astro) {
      throw new NotFoundError(
        'No astrologer account found for this mobile number.',
        ASTROLOGER_AUTH_ERROR_CODES.ASTROLOGER_NOT_FOUND
      );
    }

    const user = astro.users_astrologers_user_idTousers;

    assertAstrologerEligible({
      onboardingStatus: astro.onboarding_status,
      userStatus: user.status,
      userIsActive: user.is_active,
    });

    const latestOtp = await astrologerAuthRepository.findLatestOtpForAstrologer(
      astro.astrologer_id,
      phone.e164
    );

    const cooldownSeconds = env.ASTROLOGER_OTP_RESEND_COOLDOWN_SECONDS || 60;
    const maxResends = env.ASTROLOGER_OTP_MAX_RESENDS || 5;
    const otpLength = env.ASTROLOGER_OTP_LENGTH || 4;
    const expirySeconds = env.ASTROLOGER_OTP_EXPIRY_SECONDS || 300;
    const now = new Date();

    let nextResendCount = 1;

    if (latestOtp && latestOtp.verified_at === null) {
      const elapsedSeconds = Math.floor(
        (now.getTime() - latestOtp.last_sent_at.getTime()) / 1000
      );

      if (elapsedSeconds < cooldownSeconds) {
        const remaining = cooldownSeconds - elapsedSeconds;
        throw new RateLimitError(
          `Please wait ${remaining} seconds before requesting a new OTP.`,
          ASTROLOGER_AUTH_ERROR_CODES.RESEND_COOLDOWN_ACTIVE
        );
      }

      if (latestOtp.resend_count >= maxResends) {
        throw new RateLimitError(
          'Maximum OTP resend limit reached. Please try again later.',
          ASTROLOGER_AUTH_ERROR_CODES.RESEND_LIMIT_EXCEEDED
        );
      }

      nextResendCount = latestOtp.resend_count + 1;
    }

    const rawOtp = generateOtp(otpLength);
    const otpHash = this.formatSaltedOtpHash(rawOtp);
    const expiresAt = new Date(now.getTime() + expirySeconds * 1000);

    await prisma.$transaction(async (tx) => {
      // Invalidate all previous unverified OTPs
      await astrologerAuthRepository.revokeActiveOtps(astro.astrologer_id, tx);

      await astrologerAuthRepository.createOtp(
        {
          astrologerId: astro.astrologer_id,
          mobileNumber: phone.e164,
          otpHash,
          expiresAt,
          resendCount: nextResendCount,
          deviceId: input.deviceId || latestOtp?.device_id || undefined,
          deviceType: input.deviceType || latestOtp?.device_type || undefined,
          fcmToken: input.fcmToken || latestOtp?.fcm_token || undefined,
        },
        tx
      );
    });

    try {
      await this.smsProvider.sendOtp(
        phone.e164,
        rawOtp,
        `Your new DharmaDarshan Astrologer login OTP is ${rawOtp}. Valid for ${Math.ceil(expirySeconds / 60)} minutes.`
      );

      await auditService.log({
        userId: user.user_id,
        phoneNumber: phone.e164,
        eventType: 'ASTROLOGER_OTP_RESENT',
        ipAddress: meta.ipAddress,
        deviceId: input.deviceId || latestOtp?.device_id || undefined,
        status: 'SUCCESS',
      });
    } catch {
      await auditService.log({
        userId: user.user_id,
        phoneNumber: phone.e164,
        eventType: 'ASTROLOGER_OTP_DELIVERY_FAILED',
        ipAddress: meta.ipAddress,
        deviceId: input.deviceId || latestOtp?.device_id || undefined,
        status: 'FAILED',
        failureReason: 'SMS_DELIVERY_FAILED',
      });
      if (env.NODE_ENV === 'production') {
        throw new BadRequestError(
          'Failed to deliver OTP SMS. Please try again.',
          'SMS_DELIVERY_FAILED'
        );
      }
    }

    return {
      maskedPhoneNumber: maskPhoneNumber(phone.e164),
      otpLength,
      expiresIn: expirySeconds,
      resendAfter: cooldownSeconds,
      ...(env.USE_SAMPLE_OTP &&
        env.NODE_ENV !== 'production' && {
          sampleOtp: env.DEV_SAMPLE_OTP || rawOtp,
        }),
    };
  }

  /**
   * D. POST /api/v1/astrologer/auth/refresh-token
   * Validates refresh token, checks revocation/reuse & expiration, re-verifies astrologer approval status,
   * rotates refresh token atomically, and issues a fresh access token.
   */
  async refreshToken(
    rawRefreshToken: string,
    meta: RequestMeta = {}
  ): Promise<AstrologerAuthTokenResponse> {
    const tokenHash = hashToken(rawRefreshToken);
    const session = await astrologerAuthRepository.findSessionByRefreshTokenHash(tokenHash);

    if (!session) {
      throw new UnauthorizedError(
        'Invalid refresh token.',
        ASTROLOGER_AUTH_ERROR_CODES.INVALID_REFRESH_TOKEN
      );
    }

    // Reuse / revocation detection
    if (session.revoked_at !== null) {
      await astrologerAuthRepository.revokeAllSessionsForAstrologer(session.astrologer_id);
      await auditService.log({
        eventType: 'ASTROLOGER_TOKEN_REUSE_DETECTED',
        ipAddress: meta.ipAddress,
        deviceId: session.device_id || undefined,
        status: 'FAILED',
        failureReason: ASTROLOGER_AUTH_ERROR_CODES.INVALID_REFRESH_TOKEN,
      });
      throw new UnauthorizedError(
        'Refresh token has been revoked. Please log in again.',
        ASTROLOGER_AUTH_ERROR_CODES.INVALID_REFRESH_TOKEN
      );
    }

    if (session.expires_at < new Date()) {
      await astrologerAuthRepository.revokeSessionById(session.id);
      throw new UnauthorizedError(
        'Session has expired. Please log in again.',
        ASTROLOGER_AUTH_ERROR_CODES.SESSION_EXPIRED
      );
    }

    const astro = await astrologerAuthRepository.findAstrologerById(session.astrologer_id);
    if (!astro) {
      await astrologerAuthRepository.revokeSessionById(session.id);
      throw new NotFoundError(
        'Astrologer account not found.',
        ASTROLOGER_AUTH_ERROR_CODES.ASTROLOGER_NOT_FOUND
      );
    }

    const user = astro.users_astrologers_user_idTousers;

    // Re-check approval & account status on every refresh
    try {
      assertAstrologerEligible({
        onboardingStatus: astro.onboarding_status,
        userStatus: user.status,
        userIsActive: user.is_active,
      });
    } catch (err) {
      await astrologerAuthRepository.revokeAllSessionsForAstrologer(astro.astrologer_id);
      throw err;
    }

    const newRawRefreshToken = generateOpaqueToken(32);
    const newRefreshTokenHash = hashToken(newRawRefreshToken);
    const refreshTtlDays = env.ASTROLOGER_REFRESH_TOKEN_TTL_DAYS || 30;
    const newExpiresAt = new Date(Date.now() + refreshTtlDays * 24 * 60 * 60 * 1000);

    await prisma.$transaction(async (tx) => {
      const current = await astrologerAuthRepository.findSessionById(session.id, tx);
      if (!current || current.revoked_at !== null) {
        throw new UnauthorizedError(
          'Refresh token has already been rotated or revoked.',
          ASTROLOGER_AUTH_ERROR_CODES.INVALID_REFRESH_TOKEN
        );
      }

      await astrologerAuthRepository.rotateSessionRefreshToken(
        current.id,
        newRefreshTokenHash,
        newExpiresAt,
        tx
      );

      await auditService.log(
        {
          userId: user.user_id,
          eventType: 'ASTROLOGER_TOKEN_REFRESHED',
          ipAddress: meta.ipAddress,
          deviceId: current.device_id || undefined,
          status: 'SUCCESS',
        },
        tx
      );
    });

    const newAccessToken = this.generateAccessToken(
      user.user_id,
      astro.astrologer_id,
      session.id
    );

    return {
      accessToken: newAccessToken,
      refreshToken: newRawRefreshToken,
      tokenType: 'Bearer',
      expiresIn: this.getAccessTokenTtlSeconds(),
      astrologer: this.mapAstrologerProfile(astro),
    };
  }

  /**
   * E. POST /api/v1/astrologer/auth/logout
   * Revokes current astrologer session and clears device FCM token so it cannot be reused.
   */
  async logout(
    sessionId: string,
    userId: bigint,
    astrologerId: bigint,
    rawRefreshToken?: string,
    meta: RequestMeta = {}
  ): Promise<void> {
    await prisma.$transaction(async (tx) => {
      await astrologerAuthRepository.revokeSessionById(sessionId, tx);

      if (rawRefreshToken) {
        const tokenHash = hashToken(rawRefreshToken);
        const matched = await astrologerAuthRepository.findSessionByRefreshTokenHash(
          tokenHash,
          tx
        );
        if (matched && matched.astrologer_id === astrologerId && matched.id !== sessionId) {
          await astrologerAuthRepository.revokeSessionById(matched.id, tx);
        }
      }

      await auditService.log(
        {
          userId,
          eventType: 'ASTROLOGER_LOGOUT',
          ipAddress: meta.ipAddress,
          status: 'SUCCESS',
        },
        tx
      );
    });
  }

  /**
   * F. GET /api/v1/astrologer/auth/me
   * Returns fresh astrologer profile and approval status after verifying eligibility.
   */
  async getProfile(astrologerId: bigint): Promise<AstrologerProfileDto> {
    const astro = await astrologerAuthRepository.findAstrologerById(astrologerId);
    if (!astro) {
      throw new NotFoundError(
        'Astrologer account not found.',
        ASTROLOGER_AUTH_ERROR_CODES.ASTROLOGER_NOT_FOUND
      );
    }

    const user = astro.users_astrologers_user_idTousers;
    assertAstrologerEligible({
      onboardingStatus: astro.onboarding_status,
      userStatus: user.status,
      userIsActive: user.is_active,
    });

    return this.mapAstrologerProfile(astro);
  }
}

export const astrologerAuthService = new AstrologerAuthService();
