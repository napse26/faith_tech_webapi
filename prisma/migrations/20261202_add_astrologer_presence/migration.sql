-- ============================================================================
-- Migration: Add Real-Time Astrologer Presence Management System Tables
-- Safety Guarantee: 100% ADDITIVE ONLY (No DROP, No TRUNCATE, No ALTER DROP)
-- Existing production tables and data remain completely untouched.
-- ============================================================================

-- 1. Create PostgreSQL Enums safely (idempotent)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PresenceStatus') THEN
        CREATE TYPE "PresenceStatus" AS ENUM (
            'ONLINE',
            'OFFLINE',
            'BUSY',
            'ON_CHAT',
            'ON_CALL',
            'ON_BREAK',
            'AWAY'
        );
    END IF;
END
$$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ConnectionStatus') THEN
        CREATE TYPE "ConnectionStatus" AS ENUM (
            'CONNECTED',
            'DISCONNECTED'
        );
    END IF;
END
$$;

-- 2. Create astrologer_presence table
CREATE TABLE IF NOT EXISTS astrologer_presence (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    astrologer_id BIGINT NOT NULL UNIQUE REFERENCES astrologers(astrologer_id) ON DELETE CASCADE ON UPDATE NO ACTION,
    status "PresenceStatus" NOT NULL DEFAULT 'OFFLINE',
    connection_status "ConnectionStatus" NOT NULL DEFAULT 'DISCONNECTED',
    is_available BOOLEAN NOT NULL DEFAULT FALSE,
    is_on_break BOOLEAN NOT NULL DEFAULT FALSE,
    break_reason VARCHAR(255),
    break_started_at TIMESTAMPTZ(6),
    break_expires_at TIMESTAMPTZ(6),
    last_heartbeat_at TIMESTAMPTZ(6),
    last_online_at TIMESTAMPTZ(6),
    last_offline_at TIMESTAMPTZ(6),
    current_consultation_id VARCHAR(100),
    current_consultation_type VARCHAR(30),
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_astro_presence_status ON astrologer_presence (status);
CREATE INDEX IF NOT EXISTS idx_astro_presence_last_heartbeat ON astrologer_presence (last_heartbeat_at);
CREATE INDEX IF NOT EXISTS idx_astro_presence_created_at ON astrologer_presence (created_at);
CREATE INDEX IF NOT EXISTS idx_astro_presence_break_expires ON astrologer_presence (break_expires_at) WHERE is_on_break = TRUE;

-- 3. Create astrologer_device_sessions table
CREATE TABLE IF NOT EXISTS astrologer_device_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    astrologer_id BIGINT NOT NULL REFERENCES astrologers(astrologer_id) ON DELETE CASCADE ON UPDATE NO ACTION,
    device_id VARCHAR(255) NOT NULL,
    socket_session_id VARCHAR(255),
    is_connected BOOLEAN NOT NULL DEFAULT TRUE,
    last_heartbeat_at TIMESTAMPTZ(6),
    connected_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    disconnected_at TIMESTAMPTZ(6),
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_astro_device_session UNIQUE (astrologer_id, device_id)
);

CREATE INDEX IF NOT EXISTS idx_astro_dev_sess_astrologer ON astrologer_device_sessions (astrologer_id);
CREATE INDEX IF NOT EXISTS idx_astro_dev_sess_connected ON astrologer_device_sessions (astrologer_id, is_connected);
CREATE INDEX IF NOT EXISTS idx_astro_dev_sess_heartbeat ON astrologer_device_sessions (last_heartbeat_at);
CREATE INDEX IF NOT EXISTS idx_astro_dev_sess_socket ON astrologer_device_sessions (socket_session_id);
CREATE INDEX IF NOT EXISTS idx_astro_dev_sess_created ON astrologer_device_sessions (created_at);

-- 4. Create astrologer_presence_logs table
CREATE TABLE IF NOT EXISTS astrologer_presence_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    astrologer_id BIGINT NOT NULL REFERENCES astrologers(astrologer_id) ON DELETE CASCADE ON UPDATE NO ACTION,
    previous_status "PresenceStatus",
    new_status "PresenceStatus" NOT NULL,
    changed_by VARCHAR(100) NOT NULL,
    reason VARCHAR(255),
    metadata JSONB,
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_astro_pres_log_astrologer ON astrologer_presence_logs (astrologer_id);
CREATE INDEX IF NOT EXISTS idx_astro_pres_log_status ON astrologer_presence_logs (new_status);
CREATE INDEX IF NOT EXISTS idx_astro_pres_log_created_at ON astrologer_presence_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_astro_pres_log_astro_time ON astrologer_presence_logs (astrologer_id, created_at DESC);

-- 5. Backfill astrologer_presence for existing astrologers (additive, idempotent)
INSERT INTO astrologer_presence (
    astrologer_id,
    status,
    connection_status,
    is_available,
    last_online_at,
    created_at,
    updated_at
)
SELECT
    a.astrologer_id,
    CASE
        WHEN COALESCE(a.is_online, FALSE) = TRUE AND COALESCE(a.is_busy, FALSE) = TRUE THEN 'BUSY'::"PresenceStatus"
        WHEN COALESCE(a.is_online, FALSE) = TRUE THEN 'ONLINE'::"PresenceStatus"
        ELSE 'OFFLINE'::"PresenceStatus"
    END,
    CASE
        WHEN COALESCE(a.is_online, FALSE) = TRUE THEN 'CONNECTED'::"ConnectionStatus"
        ELSE 'DISCONNECTED'::"ConnectionStatus"
    END,
    COALESCE(a.is_online, FALSE),
    CASE WHEN COALESCE(a.is_online, FALSE) = TRUE THEN NOW() ELSE NULL END,
    NOW(),
    NOW()
FROM astrologers a
ON CONFLICT (astrologer_id) DO NOTHING;
