import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';

export class AstrologerAuthRepository {
  /**
   * Finds an existing common user record by candidate mobile number formats.
   */
  async findUserByMobileCandidates(
    mobileCandidates: string[],
    tx: Prisma.TransactionClient = prisma
  ) {
    return tx.users.findFirst({
      where: {
        mobile_no: { in: mobileCandidates },
      },
      include: {
        user_roles: {
          orderBy: { user_role_id: 'asc' },
          include: { roles: true },
        },
        astrologers_astrologers_user_idTousers: {
          include: {
            astrologer_interviews: {
              orderBy: { created_at: 'desc' },
              take: 1,
            },
          },
        },
      },
    });
  }

  /**
   * Lightweight lookup for registration to avoid unnecessary nested joins inside the transaction.
   */
  async findUserForRegistration(
    mobileCandidates: string[],
    tx: Prisma.TransactionClient = prisma
  ) {
    return tx.users.findFirst({
      where: {
        mobile_no: { in: mobileCandidates },
      },
      select: {
        user_id: true,
        full_name: true,
        email: true,
        status: true,
        is_active: true,
        user_roles: {
          select: { role_id: true },
        },
        astrologers_astrologers_user_idTousers: {
          select: {
            astrologer_id: true,
            onboarding_status: true,
            application_token: true,
          },
        },
      },
    });
  }

  /**
   * Finds an astrologer record (with linked user, roles & latest interview) by candidate mobile number formats.
   * Strictly queries via astrologers table so customer-only users can never match login directly.
   */
  async findAstrologerByMobileCandidates(
    mobileCandidates: string[],
    tx: Prisma.TransactionClient = prisma
  ) {
    return tx.astrologers.findFirst({
      where: {
        users_astrologers_user_idTousers: {
          mobile_no: { in: mobileCandidates },
        },
      },
      include: {
        astrologer_interviews: {
          orderBy: { created_at: 'desc' },
          take: 1,
        },
        users_astrologers_user_idTousers: {
          select: {
            user_id: true,
            mobile_no: true,
            country_code: true,
            email: true,
            full_name: true,
            status: true,
            is_active: true,
            profile_image: true,
            user_roles: {
              orderBy: { user_role_id: 'asc' },
              include: { roles: true },
            },
          },
        },
      },
    });
  }

  /**
   * Finds an astrologer record (with linked user, roles & latest interview) by astrologer_id.
   */
  async findAstrologerById(
    astrologerId: bigint,
    tx: Prisma.TransactionClient = prisma
  ) {
    return tx.astrologers.findUnique({
      where: { astrologer_id: astrologerId },
      include: {
        astrologer_interviews: {
          orderBy: { created_at: 'desc' },
          take: 1,
        },
        users_astrologers_user_idTousers: {
          select: {
            user_id: true,
            mobile_no: true,
            country_code: true,
            email: true,
            full_name: true,
            status: true,
            is_active: true,
            profile_image: true,
            user_roles: {
              orderBy: { user_role_id: 'asc' },
              include: { roles: true },
            },
          },
        },
      },
    });
  }

  // ── OTP Queries (astrologer_otps) ───────────────────────────────────────────

  async findLatestOtpForAstrologer(
    astrologerId: bigint,
    mobileNumber: string,
    tx: Prisma.TransactionClient = prisma
  ) {
    return tx.astrologer_otps.findFirst({
      where: {
        astrologer_id: astrologerId,
        mobile_number: mobileNumber,
      },
      orderBy: { created_at: 'desc' },
    });
  }

  async findLatestActiveOtpForAstrologer(
    astrologerId: bigint,
    mobileNumber: string,
    tx: Prisma.TransactionClient = prisma
  ) {
    return tx.astrologer_otps.findFirst({
      where: {
        astrologer_id: astrologerId,
        mobile_number: mobileNumber,
        verified_at: null,
        revoked_at: null,
      },
      orderBy: { created_at: 'desc' },
    });
  }

  async revokeActiveOtps(
    astrologerId: bigint,
    tx: Prisma.TransactionClient = prisma
  ) {
    return tx.astrologer_otps.updateMany({
      where: {
        astrologer_id: astrologerId,
        verified_at: null,
        revoked_at: null,
      },
      data: {
        revoked_at: new Date(),
      },
    });
  }

  async createOtp(
    data: {
      astrologerId: bigint;
      mobileNumber: string;
      otpHash: string;
      expiresAt: Date;
      resendCount?: number;
      deviceId?: string;
      deviceType?: string;
      fcmToken?: string;
    },
    tx: Prisma.TransactionClient = prisma
  ) {
    return tx.astrologer_otps.create({
      data: {
        astrologer_id: data.astrologerId,
        mobile_number: data.mobileNumber,
        otp_hash: data.otpHash,
        expires_at: data.expiresAt,
        resend_count: data.resendCount ?? 0,
        last_sent_at: new Date(),
        device_id: data.deviceId,
        device_type: data.deviceType,
        fcm_token: data.fcmToken,
      },
    });
  }

  async incrementOtpAttempts(
    otpId: string,
    tx: Prisma.TransactionClient = prisma
  ) {
    return tx.astrologer_otps.update({
      where: { id: otpId },
      data: {
        attempts: { increment: 1 },
      },
    });
  }

  async markOtpVerified(
    otpId: string,
    tx: Prisma.TransactionClient = prisma
  ) {
    return tx.astrologer_otps.update({
      where: { id: otpId },
      data: {
        verified_at: new Date(),
      },
    });
  }

  async revokeOtpById(
    otpId: string,
    tx: Prisma.TransactionClient = prisma
  ) {
    return tx.astrologer_otps.update({
      where: { id: otpId },
      data: {
        revoked_at: new Date(),
      },
    });
  }

  // ── Session Queries (astrologer_sessions) ───────────────────────────────────

  async createSession(
    data: {
      astrologerId: bigint;
      refreshTokenHash: string;
      deviceId?: string;
      deviceType?: string;
      fcmToken?: string;
      ipAddress?: string;
      userAgent?: string;
      expiresAt: Date;
    },
    tx: Prisma.TransactionClient = prisma
  ) {
    const now = new Date();
    return tx.astrologer_sessions.create({
      data: {
        astrologer_id: data.astrologerId,
        refresh_token_hash: data.refreshTokenHash,
        device_id: data.deviceId,
        device_type: data.deviceType,
        fcm_token: data.fcmToken,
        ip_address: data.ipAddress,
        user_agent: data.userAgent,
        expires_at: data.expiresAt,
        last_login_at: now,
        updated_at: now,
      },
    });
  }

  async findSessionById(
    sessionId: string,
    tx: Prisma.TransactionClient = prisma
  ) {
    return tx.astrologer_sessions.findUnique({
      where: { id: sessionId },
    });
  }

  async findSessionByRefreshTokenHash(
    refreshTokenHash: string,
    tx: Prisma.TransactionClient = prisma
  ) {
    return tx.astrologer_sessions.findFirst({
      where: { refresh_token_hash: refreshTokenHash },
    });
  }

  async rotateSessionRefreshToken(
    sessionId: string,
    newRefreshTokenHash: string,
    newExpiresAt: Date,
    tx: Prisma.TransactionClient = prisma
  ) {
    const now = new Date();
    return tx.astrologer_sessions.update({
      where: { id: sessionId },
      data: {
        refresh_token_hash: newRefreshTokenHash,
        expires_at: newExpiresAt,
        last_login_at: now,
        updated_at: now,
      },
    });
  }

  async revokeSessionById(
    sessionId: string,
    tx: Prisma.TransactionClient = prisma
  ) {
    const now = new Date();
    return tx.astrologer_sessions.updateMany({
      where: {
        id: sessionId,
        revoked_at: null,
      },
      data: {
        revoked_at: now,
        fcm_token: null,
        updated_at: now,
      },
    });
  }

  async revokeDeviceSessions(
    astrologerId: bigint,
    deviceId: string,
    tx: Prisma.TransactionClient = prisma
  ) {
    const now = new Date();
    return tx.astrologer_sessions.updateMany({
      where: {
        astrologer_id: astrologerId,
        device_id: deviceId,
        revoked_at: null,
      },
      data: {
        revoked_at: now,
        updated_at: now,
      },
    });
  }

  async revokeAllSessionsForAstrologer(
    astrologerId: bigint,
    tx: Prisma.TransactionClient = prisma
  ) {
    const now = new Date();
    return tx.astrologer_sessions.updateMany({
      where: {
        astrologer_id: astrologerId,
        revoked_at: null,
      },
      data: {
        revoked_at: now,
        fcm_token: null,
        updated_at: now,
      },
    });
  }
}

export const astrologerAuthRepository = new AstrologerAuthRepository();
