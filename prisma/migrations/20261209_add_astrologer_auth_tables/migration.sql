-- Astrologer Authentication Tables (Isolated from Customer OTP & Session tables)
-- Reuses existing astrologers and users tables for onboarding & approval status.

-- 1. Astrologer OTP table (stores HMAC-SHA256 salted hash only, never plain-text OTP)
CREATE TABLE IF NOT EXISTS astrologer_otps (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  astrologer_id  BIGINT NOT NULL REFERENCES astrologers(astrologer_id) ON DELETE CASCADE,
  mobile_number  VARCHAR(20) NOT NULL,
  otp_hash       VARCHAR(128) NOT NULL,
  expires_at     TIMESTAMPTZ(6) NOT NULL,
  verified_at    TIMESTAMPTZ(6),
  revoked_at     TIMESTAMPTZ(6),
  attempts       INT NOT NULL DEFAULT 0,
  resend_count   INT NOT NULL DEFAULT 0,
  last_sent_at   TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  device_id      VARCHAR(255),
  device_type    VARCHAR(20),
  fcm_token      VARCHAR(512),
  created_at     TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_astrologer_otps_astro_created
  ON astrologer_otps (astrologer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_astrologer_otps_mobile_created
  ON astrologer_otps (mobile_number, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_astrologer_otps_expires
  ON astrologer_otps (expires_at);

-- 2. Astrologer Sessions table (stores SHA-256 refresh token hash only, never plain-text refresh token)
CREATE TABLE IF NOT EXISTS astrologer_sessions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  astrologer_id      BIGINT NOT NULL REFERENCES astrologers(astrologer_id) ON DELETE CASCADE,
  refresh_token_hash VARCHAR(128) NOT NULL,
  device_id          VARCHAR(255),
  device_type        VARCHAR(20),
  fcm_token          VARCHAR(512),
  ip_address         VARCHAR(45),
  user_agent         TEXT,
  expires_at         TIMESTAMPTZ(6) NOT NULL,
  revoked_at         TIMESTAMPTZ(6),
  last_login_at      TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  created_at         TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_astrologer_sessions_astro
  ON astrologer_sessions (astrologer_id);

CREATE INDEX IF NOT EXISTS idx_astrologer_sessions_astro_device
  ON astrologer_sessions (astrologer_id, device_id);

CREATE INDEX IF NOT EXISTS idx_astrologer_sessions_token_hash
  ON astrologer_sessions (refresh_token_hash);

CREATE INDEX IF NOT EXISTS idx_astrologer_sessions_expires
  ON astrologer_sessions (expires_at);
