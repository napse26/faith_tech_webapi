-- T-0016: Isolate CUSTOMER vs ADMIN sessions in user_sessions to prevent cross-app refresh escalation (G-15)

ALTER TABLE user_sessions
  ADD COLUMN IF NOT EXISTS session_type VARCHAR(20) NOT NULL DEFAULT 'CUSTOMER';

CREATE INDEX IF NOT EXISTS idx_sessions_user_type
  ON user_sessions (user_id, session_type);
