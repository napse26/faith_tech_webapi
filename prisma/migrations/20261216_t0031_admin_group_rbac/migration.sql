-- T-0031: Group-based Admin RBAC schema (Rule 3, D-0006)
-- Permissions attach to groups; admin users belong to groups. Zero hardcoded role-name checks.

CREATE TABLE IF NOT EXISTS admin_permissions (
  permission_id  BIGSERIAL PRIMARY KEY,
  permission_key VARCHAR(120) UNIQUE NOT NULL,
  module         VARCHAR(60) NOT NULL,
  label          VARCHAR(200) NOT NULL,
  description    TEXT,
  is_sensitive   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_permissions_module
  ON admin_permissions (module);

CREATE TABLE IF NOT EXISTS admin_groups (
  group_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        VARCHAR(80) UNIQUE NOT NULL,
  name        VARCHAR(120) UNIQUE NOT NULL,
  description TEXT,
  is_system   BOOLEAN NOT NULL DEFAULT FALSE,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_group_permissions (
  group_id      UUID NOT NULL REFERENCES admin_groups(group_id) ON DELETE CASCADE,
  permission_id BIGINT NOT NULL REFERENCES admin_permissions(permission_id) ON DELETE CASCADE,
  assigned_at   TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, permission_id)
);

CREATE TABLE IF NOT EXISTS admin_user_groups (
  user_id     BIGINT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  group_id    UUID NOT NULL REFERENCES admin_groups(group_id) ON DELETE CASCADE,
  assigned_by BIGINT REFERENCES users(user_id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, group_id)
);

CREATE INDEX IF NOT EXISTS idx_admin_user_groups_group
  ON admin_user_groups (group_id);
