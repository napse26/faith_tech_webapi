-- T-0041: Immutable append-only admin_audit_logs table + DB immutability trigger (Rule 4, D-0013)

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  audit_id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id    BIGINT REFERENCES users(user_id) ON DELETE SET NULL,
  actor_identifier VARCHAR(200),
  module           VARCHAR(60) NOT NULL,
  action           VARCHAR(120) NOT NULL,
  entity_type      VARCHAR(80),
  entity_id        VARCHAR(120),
  before_json      JSONB,
  after_json       JSONB,
  metadata_json    JSONB,
  reason           TEXT,
  ip_address       VARCHAR(45),
  user_agent       TEXT,
  trace_id         VARCHAR(100),
  created_at       TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created
  ON admin_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_module_action_created
  ON admin_audit_logs (module, action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_actor_created
  ON admin_audit_logs (admin_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_entity_created
  ON admin_audit_logs (entity_type, entity_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_admin_audit_logs_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_logs rows are immutable and cannot be updated or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_admin_audit_logs_immutable ON admin_audit_logs;
CREATE TRIGGER trg_admin_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON admin_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_admin_audit_logs_mutation();
