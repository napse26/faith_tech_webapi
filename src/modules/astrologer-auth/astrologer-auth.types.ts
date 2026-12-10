export const ASTROLOGER_AUTH_ERROR_CODES = {
  ASTROLOGER_NOT_FOUND: 'ASTROLOGER_NOT_FOUND',
  ONBOARDING_INCOMPLETE: 'ONBOARDING_INCOMPLETE',
  APPROVAL_PENDING: 'APPROVAL_PENDING',
  APPLICATION_REJECTED: 'APPLICATION_REJECTED',
  ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  ACCOUNT_BLOCKED: 'ACCOUNT_BLOCKED',
  INVALID_OTP: 'INVALID_OTP',
  OTP_EXPIRED: 'OTP_EXPIRED',
  OTP_ATTEMPTS_EXCEEDED: 'OTP_ATTEMPTS_EXCEEDED',
  RESEND_COOLDOWN_ACTIVE: 'RESEND_COOLDOWN_ACTIVE',
  RESEND_LIMIT_EXCEEDED: 'RESEND_LIMIT_EXCEEDED',
  INVALID_REFRESH_TOKEN: 'INVALID_REFRESH_TOKEN',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  INVALID_ACCESS_TOKEN: 'INVALID_ACCESS_TOKEN',
} as const;

export type AstrologerAuthErrorCode =
  (typeof ASTROLOGER_AUTH_ERROR_CODES)[keyof typeof ASTROLOGER_AUTH_ERROR_CODES];

export interface AstrologerJwtPayload {
  sub: string; // users.user_id
  astrologerId: string; // astrologers.astrologer_id
  sid: string; // astrologer_sessions.id
  typ: 'ASTROLOGER_ACCESS';
  role: 'ASTROLOGER';
  jti: string;
  iss?: string;
  aud?: string;
  iat?: number;
  exp?: number;
}

export interface AuthenticatedAstrologer {
  astrologerId: bigint;
  userId: bigint;
  sessionId: string;
  mobileNumber: string;
  fullName: string;
  approvalStatus: string;
  deviceId: string | null;
}

export interface AstrologerProfileDto {
  id: number;
  userId: number;
  fullName: string;
  displayName: string;
  mobileNumber: string;
  email: string | null;
  profileImage: string | null;
  approvalStatus: string;
  isVerified: boolean;
  isOnline: boolean;
  experienceYears: number;
  avgRating: number;
  totalConsultations: number;
}

export interface AstrologerLoginOtpResponse {
  maskedPhoneNumber: string;
  otpLength: number;
  expiresIn: number;
  resendAfter: number;
  sampleOtp?: string;
}

export interface AstrologerAuthTokenResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  astrologer: AstrologerProfileDto;
}

export interface AstrologerLoginInput {
  mobileNumber: string;
  countryCode: string;
  deviceId?: string;
  deviceType?: string;
  fcmToken?: string;
}

export interface AstrologerVerifyOtpInput {
  mobileNumber: string;
  countryCode: string;
  otp: string;
  deviceId?: string;
  deviceType?: string;
  fcmToken?: string;
}

export interface AstrologerResendOtpInput {
  mobileNumber: string;
  countryCode: string;
  deviceId?: string;
  deviceType?: string;
  fcmToken?: string;
}
