-- Astro Partner Mobile App: Additive Schema Extensions & New Tables
-- Fully backward-compatible with Dharma Darshan consumer app (dharma-darshan-rn).

-- 1. Extend astrologers table with Partner Onboarding & Multi-Channel fields
ALTER TABLE astrologers
  ADD COLUMN IF NOT EXISTS application_token           VARCHAR(20),
  ADD COLUMN IF NOT EXISTS draft_step                  INT DEFAULT 1,
  ADD COLUMN IF NOT EXISTS terms_accepted_at           TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS dpdp_consent_version        VARCHAR(20),
  ADD COLUMN IF NOT EXISTS date_of_birth               DATE,
  ADD COLUMN IF NOT EXISTS learning_source             VARCHAR(100),
  ADD COLUMN IF NOT EXISTS institute_or_guru_name      VARCHAR(200),
  ADD COLUMN IF NOT EXISTS daily_hours_available       INT DEFAULT 6,
  ADD COLUMN IF NOT EXISTS has_full_time_job           BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS active_on_another_app       BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS instagram_url               VARCHAR(500),
  ADD COLUMN IF NOT EXISTS youtube_url                 VARCHAR(500),
  ADD COLUMN IF NOT EXISTS reapply_eligible_after      DATE,
  ADD COLUMN IF NOT EXISTS top_specialties             TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS rate_tier_label             VARCHAR(30) DEFAULT 'Tier 1',
  ADD COLUMN IF NOT EXISTS chat_consultations_enabled  BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS audio_consultations_enabled BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS video_consultations_enabled BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS preferred_shift             VARCHAR(20) DEFAULT 'EVENING',
  ADD COLUMN IF NOT EXISTS action_required_fields      TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS action_required_title       VARCHAR(150),
  ADD COLUMN IF NOT EXISTS live_welcome_acknowledged   BOOLEAN DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_astrologers_application_token
  ON astrologers (application_token)
  WHERE application_token IS NOT NULL;

-- 2. Extend astrologer_kyc with DigiLocker & Penny-Drop verification fields
ALTER TABLE astrologer_kyc
  ADD COLUMN IF NOT EXISTS pan_verification_status     VARCHAR(20) DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS pan_rejection_reason        TEXT,
  ADD COLUMN IF NOT EXISTS aadhaar_masked              VARCHAR(20),
  ADD COLUMN IF NOT EXISTS digilocker_verified         BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS digilocker_ref_id           VARCHAR(100),
  ADD COLUMN IF NOT EXISTS digilocker_verified_at      TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS penny_drop_status           VARCHAR(20) DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS penny_drop_ref_id           VARCHAR(100),
  ADD COLUMN IF NOT EXISTS penny_drop_verified_at      TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS updated_on                  TIMESTAMPTZ(6) DEFAULT NOW();

-- 3. Create astrologer_interviews table
CREATE TABLE IF NOT EXISTS astrologer_interviews (
  interview_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  astrologer_id         BIGINT NOT NULL REFERENCES astrologers(astrologer_id) ON DELETE CASCADE,
  status                VARCHAR(30) NOT NULL DEFAULT 'SCHEDULED',
  scheduled_at          TIMESTAMPTZ(6) NOT NULL,
  meeting_url           VARCHAR(500),
  official_caller_nos   TEXT[] DEFAULT ARRAY[]::TEXT[],
  shortlisted_at        TIMESTAMPTZ(6),
  reschedule_reason     TEXT,
  preferred_slot_note   VARCHAR(200),
  interviewer_user_id   BIGINT,
  interviewer_notes     TEXT,
  completed_at          TIMESTAMPTZ(6),
  created_at            TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_astro_interviews_astro
  ON astrologer_interviews (astrologer_id, created_at DESC);

-- 4. Create astrologer_withdrawals table (with idempotency & 10% TDS breakdown)
CREATE TABLE IF NOT EXISTS astrologer_withdrawals (
  withdrawal_id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  astrologer_id         BIGINT NOT NULL REFERENCES astrologers(astrologer_id) ON DELETE CASCADE,
  idempotency_key       VARCHAR(100) NOT NULL UNIQUE,
  gross_amount          DECIMAL(18, 2) NOT NULL,
  tds_percentage        DECIMAL(5, 2) NOT NULL DEFAULT 10.00,
  tds_amount            DECIMAL(18, 2) NOT NULL,
  net_payout_amount     DECIMAL(18, 2) NOT NULL,
  currency              VARCHAR(10) NOT NULL DEFAULT 'INR',
  payout_method         VARCHAR(30) NOT NULL DEFAULT 'BANK_TRANSFER',
  bank_snapshot         JSONB NOT NULL,
  status                VARCHAR(30) NOT NULL DEFAULT 'REQUESTED',
  utr_reference         VARCHAR(100),
  failure_reason        TEXT,
  requested_at          TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  processed_by          BIGINT,
  processed_at          TIMESTAMPTZ(6)
);

CREATE INDEX IF NOT EXISTS idx_astro_withdrawals_astro
  ON astrologer_withdrawals (astrologer_id, requested_at DESC);

CREATE INDEX IF NOT EXISTS idx_astro_withdrawals_status
  ON astrologer_withdrawals (status);

-- 5. Create partner_notifications table
CREATE TABLE IF NOT EXISTS partner_notifications (
  notification_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  astrologer_id         BIGINT NOT NULL REFERENCES astrologers(astrologer_id) ON DELETE CASCADE,
  category              VARCHAR(30) NOT NULL,
  title                 VARCHAR(200) NOT NULL,
  body                  TEXT NOT NULL,
  deep_link             VARCHAR(255),
  metadata              JSONB,
  is_read               BOOLEAN NOT NULL DEFAULT FALSE,
  created_at            TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_notif_astro
  ON partner_notifications (astrologer_id, is_read, created_at DESC);

-- 6. Seed master Specializations, Languages, and ASTROLOGER role (idempotent)
INSERT INTO specializations (specialization_name) VALUES
  ('Vedic'),
  ('Tarot'),
  ('Numerology'),
  ('Vastu'),
  ('KP'),
  ('Palmistry'),
  ('Prashna'),
  ('Gemology')
ON CONFLICT (specialization_name) DO NOTHING;

INSERT INTO languages (language_name) VALUES
  ('Hindi'),
  ('English'),
  ('Tamil'),
  ('Telugu'),
  ('Bengali'),
  ('Marathi'),
  ('Gujarati'),
  ('Punjabi')
ON CONFLICT (language_name) DO NOTHING;

INSERT INTO roles (role_name) VALUES ('ASTROLOGER')
ON CONFLICT (role_name) DO NOTHING;
