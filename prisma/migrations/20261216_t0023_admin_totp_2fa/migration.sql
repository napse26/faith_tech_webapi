-- T-0023: Optional RFC 6238 TOTP 2FA columns on admin_details

ALTER TABLE admin_details
  ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS totp_secret_encrypted TEXT NULL,
  ADD COLUMN IF NOT EXISTS totp_recovery_codes JSONB NULL,
  ADD COLUMN IF NOT EXISTS totp_enabled_at TIMESTAMPTZ NULL;
