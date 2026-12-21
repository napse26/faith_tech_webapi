export const ASTROLOGER_AUTH_ERROR_CODES = {
  ASTROLOGER_NOT_FOUND: 'ASTROLOGER_NOT_FOUND',
  ONBOARDING_INCOMPLETE: 'ONBOARDING_INCOMPLETE',
  APPROVAL_PENDING: 'APPROVAL_PENDING',
  APPLICATION_REJECTED: 'APPLICATION_REJECTED',
  ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  ACCOUNT_BLOCKED: 'ACCOUNT_BLOCKED',
  ACCOUNT_DELETED: 'ACCOUNT_DELETED',
  APPLICATION_LOCKED: 'APPLICATION_LOCKED',
  REAPPLY_NOT_ELIGIBLE: 'REAPPLY_NOT_ELIGIBLE',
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

export type CanonicalApplicationStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'ACTION_REQUIRED'
  | 'PROFILE_SHORTLISTED'
  | 'UNDER_EVALUATION'
  | 'SELECTED'
  | 'REJECTED'
  | 'SUSPENDED';

export interface AstrologerPermissionsDto {
  canAccessApplication: boolean;
  canViewApplicationStatus: boolean;
  canEditApplication: boolean;
  canSubmitApplication: boolean;
  canAccessDashboard: boolean;
  canAcceptConsultations: boolean;
  canGoOnline: boolean;
  canManagePricing: boolean;
  canViewEarnings: boolean;
  canReapply: boolean;
  isRestricted: boolean;
}

export interface AstrologerJwtPayload {
  sub: string; // users.user_id
  astrologerId: string; // astrologers.astrologer_id
  sid: string; // astrologer_sessions.id
  typ: 'ASTROLOGER_ACCESS';
  role: 'ASTROLOGER';
  roles: string[];
  tokenVersion: number;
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
  accountStatus: string;
  applicationStatus: CanonicalApplicationStatus;
  rawOnboardingStatus: string;
  approvalStatus: string;
  permissions: AstrologerPermissionsDto;
  roles: string[];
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
  applicationStatus: CanonicalApplicationStatus;
  isVerified: boolean;
  isOnline: boolean;
  experienceYears: number;
  avgRating: number;
  totalConsultations: number;
}

export interface AstrologerInterviewSummaryDto {
  interviewId: string;
  status: string;
  scheduledAt: Date | string;
  meetingUrl: string | null;
  officialCallerNumbers: string[];
  shortlistedAt: Date | string | null;
  completedAt: Date | string | null;
}

export interface AstrologerOnboardingSummaryDto {
  applicationId: number;
  applicationToken: string | null;
  applicationStatus: CanonicalApplicationStatus;
  rawStatus: string;
  draftStep: number;
  adminRemarks: string | null;
  rejectionReason: string | null;
  reapplyEligibleAfter: Date | string | null;
  submittedAt: Date | string | null;
  reviewedAt: Date | string | null;
  actionRequired: {
    title: string;
    message: string;
    fields: string[];
  } | null;
  interview: AstrologerInterviewSummaryDto | null;
}

export interface AstrologerLoginOtpResponse {
  maskedPhoneNumber: string;
  otpLength: number;
  expiresIn: number;
  resendAfter: number;
  isNewRegistration?: boolean;
  applicationStatus?: CanonicalApplicationStatus;
  applicationToken?: string | null;
  sampleOtp?: string;
}

export interface AstrologerAuthTokenResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: {
    id: number;
    mobileNumber: string;
    roles: string[];
    accountStatus: string;
  };
  profile: AstrologerProfileDto;
  onboarding: AstrologerOnboardingSummaryDto;
  permissions: AstrologerPermissionsDto;
  /** Backwards-compatible alias for profile */
  astrologer: AstrologerProfileDto;
}

export interface AstrologerRegisterInput {
  mobileNumber: string;
  countryCode: string;
  fullName?: string;
  displayName?: string;
  email?: string;
  deviceId?: string;
  deviceType?: string;
  fcmToken?: string;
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
