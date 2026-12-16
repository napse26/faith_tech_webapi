-- T-0014: Create platform_settings table & fix astrologers.commission_percentage 0% default bug (G-05, D-0007)

CREATE TABLE IF NOT EXISTS platform_settings (
  key         VARCHAR(100) PRIMARY KEY,
  value_json  JSONB NOT NULL,
  description TEXT,
  updated_by  BIGINT REFERENCES users(user_id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

-- Seed baseline configurable financial defaults (B-0004 / D-0005 / D-0007)
INSERT INTO platform_settings (key, value_json, description)
VALUES
  ('default_commission_pct', '{"value": 20}'::jsonb, 'Global default platform commission percentage when astrologer override is NULL'),
  ('gst_pct', '{"value": 18}'::jsonb, 'Pass-through GST percentage added on top of customer wallet recharges'),
  ('tds_pct', '{"value": 10}'::jsonb, 'Default TDS percentage withheld on astrologer withdrawal requests'),
  ('min_withdrawal_inr', '{"value": 100}'::jsonb, 'Minimum astrologer withdrawal request amount in INR'),
  ('pooja_late_cancel_fee_pct', '{"value": 25}'::jsonb, 'Cancellation fee percentage for pooja bookings cancelled inside cutoff window')
ON CONFLICT (key) DO NOTHING;

-- Change astrologers.commission_percentage default from 0 to NULL so NULL explicitly inherits platform_settings.default_commission_pct
ALTER TABLE astrologers
  ALTER COLUMN commission_percentage DROP DEFAULT;

-- Safely clear untouched 0 defaults on unapproved applications so approving them without an explicit override inherits global default_commission_pct
UPDATE astrologers
SET commission_percentage = NULL
WHERE commission_percentage = 0
  AND COALESCE(onboarding_status, 'DRAFT') NOT IN ('SELECTED', 'APPROVED');
