-- ============================================================================
-- Migration: Astrologer Service-Wise Pricing & Maker-Checker Admin Approval
-- Safety Guarantee: 100% ADDITIVE ONLY (No DROP, No TRUNCATE, No ALTER DROP)
-- Preserves all existing production tables, columns, and records.
-- ============================================================================

-- 1. Create PricingApprovalStatus Enum (idempotent)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PricingApprovalStatus') THEN
        CREATE TYPE "PricingApprovalStatus" AS ENUM (
            'PENDING',
            'APPROVED',
            'REJECTED',
            'CANCELLED',
            'SUPERSEDED',
            'EXPIRED'
        );
    END IF;
END
$$;

-- 2. Extend existing service_master with additive pricing configuration columns
ALTER TABLE service_master ADD COLUMN IF NOT EXISTS service_code VARCHAR(50);
ALTER TABLE service_master ADD COLUMN IF NOT EXISTS pricing_unit VARCHAR(30) DEFAULT 'PER_MINUTE';
ALTER TABLE service_master ADD COLUMN IF NOT EXISTS min_allowed_price DECIMAL(10, 2) DEFAULT 5.00;
ALTER TABLE service_master ADD COLUMN IF NOT EXISTS max_discount_percentage DECIMAL(5, 2) DEFAULT 80.00;

-- Backfill canonical service_code values for existing service_master rows
UPDATE service_master SET service_code = 'VOICE_CALL', pricing_unit = 'PER_MINUTE'
WHERE service_master_id = 1 AND (service_code IS NULL OR service_code = '');

UPDATE service_master SET service_code = 'VIDEO_CALL', pricing_unit = 'PER_MINUTE'
WHERE service_master_id = 2 AND (service_code IS NULL OR service_code = '');

UPDATE service_master SET service_code = 'CHAT', pricing_unit = 'PER_MINUTE'
WHERE service_master_id = 3 AND (service_code IS NULL OR service_code = '');

UPDATE service_master SET service_code = 'DETAILED_KUNDLI', pricing_unit = 'PER_REPORT'
WHERE service_master_id = 4 AND (service_code IS NULL OR service_code = '');

UPDATE service_master SET service_code = 'SPECIALIZED_PUJA', pricing_unit = 'PER_SESSION'
WHERE service_master_id = 5 AND (service_code IS NULL OR service_code = '');

-- Add LIVE_CONSULTATION service if not already present
INSERT INTO service_master (service_name, service_code, pricing_unit, min_allowed_price, max_discount_percentage, status)
SELECT 'Live Consultation', 'LIVE_CONSULTATION', 'PER_MINUTE', 5.00, 80.00, 1
WHERE NOT EXISTS (SELECT 1 FROM service_master WHERE service_code = 'LIVE_CONSULTATION');

CREATE UNIQUE INDEX IF NOT EXISTS uq_service_master_code
    ON service_master (service_code) WHERE service_code IS NOT NULL;

-- 3. Create astrologer_service_pricing (currently approved customer-facing pricing)
CREATE TABLE IF NOT EXISTS astrologer_service_pricing (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    astrologer_id BIGINT NOT NULL REFERENCES astrologers(astrologer_id) ON DELETE CASCADE ON UPDATE NO ACTION,
    service_master_id INT REFERENCES service_master(service_master_id) ON DELETE SET NULL ON UPDATE NO ACTION,
    service_type VARCHAR(50) NOT NULL,
    base_price DECIMAL(10, 2) NOT NULL,
    offer_price DECIMAL(10, 2),
    discount_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    discount_percentage DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    pricing_unit VARCHAR(30) NOT NULL DEFAULT 'PER_MINUTE',
    approval_status "PricingApprovalStatus" NOT NULL DEFAULT 'APPROVED',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    effective_from TIMESTAMPTZ(6),
    effective_until TIMESTAMPTZ(6),
    active_request_id UUID,
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_astrologer_service_pricing UNIQUE (astrologer_id, service_type),
    CONSTRAINT chk_asp_base_price_positive CHECK (base_price > 0),
    CONSTRAINT chk_asp_offer_price_valid CHECK (offer_price IS NULL OR (offer_price > 0 AND offer_price <= base_price))
);

CREATE INDEX IF NOT EXISTS idx_asp_astrologer ON astrologer_service_pricing (astrologer_id);
CREATE INDEX IF NOT EXISTS idx_asp_service_type ON astrologer_service_pricing (service_type);
CREATE INDEX IF NOT EXISTS idx_asp_active_offers ON astrologer_service_pricing (is_active, effective_until)
    WHERE offer_price IS NOT NULL;

-- 4. Create astrologer_pricing_requests (Maker-Checker workflow requests)
CREATE TABLE IF NOT EXISTS astrologer_pricing_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    astrologer_id BIGINT NOT NULL REFERENCES astrologers(astrologer_id) ON DELETE CASCADE ON UPDATE NO ACTION,
    service_master_id INT REFERENCES service_master(service_master_id) ON DELETE SET NULL ON UPDATE NO ACTION,
    service_type VARCHAR(50) NOT NULL,
    current_base_price DECIMAL(10, 2) NOT NULL,
    current_offer_price DECIMAL(10, 2),
    proposed_offer_price DECIMAL(10, 2) NOT NULL,
    discount_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    discount_percentage DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    reason VARCHAR(500),
    status "PricingApprovalStatus" NOT NULL DEFAULT 'PENDING',
    maker_user_id BIGINT NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT ON UPDATE NO ACTION,
    checker_user_id BIGINT REFERENCES users(user_id) ON DELETE RESTRICT ON UPDATE NO ACTION,
    submitted_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    approved_at TIMESTAMPTZ(6),
    rejected_at TIMESTAMPTZ(6),
    cancelled_at TIMESTAMPTZ(6),
    effective_from TIMESTAMPTZ(6),
    effective_until TIMESTAMPTZ(6),
    admin_remarks VARCHAR(500),
    rejection_reason VARCHAR(500),
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_apr_proposed_positive CHECK (proposed_offer_price > 0),
    CONSTRAINT chk_apr_maker_checker_distinct CHECK (checker_user_id IS NULL OR checker_user_id <> maker_user_id)
);

-- Enforce at most ONE active PENDING request per (astrologer_id, service_type)
CREATE UNIQUE INDEX IF NOT EXISTS uq_astro_pricing_req_one_pending
    ON astrologer_pricing_requests (astrologer_id, service_type)
    WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_apr_astrologer ON astrologer_pricing_requests (astrologer_id);
CREATE INDEX IF NOT EXISTS idx_apr_status ON astrologer_pricing_requests (status);
CREATE INDEX IF NOT EXISTS idx_apr_service_type ON astrologer_pricing_requests (service_type);
CREATE INDEX IF NOT EXISTS idx_apr_submitted_at ON astrologer_pricing_requests (submitted_at DESC);

-- 5. Create astrologer_pricing_history (immutable audit trail)
CREATE TABLE IF NOT EXISTS astrologer_pricing_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    astrologer_id BIGINT NOT NULL REFERENCES astrologers(astrologer_id) ON DELETE CASCADE ON UPDATE NO ACTION,
    service_master_id INT REFERENCES service_master(service_master_id) ON DELETE SET NULL ON UPDATE NO ACTION,
    service_type VARCHAR(50) NOT NULL,
    old_base_price DECIMAL(10, 2),
    new_base_price DECIMAL(10, 2),
    old_offer_price DECIMAL(10, 2),
    new_offer_price DECIMAL(10, 2),
    request_id UUID REFERENCES astrologer_pricing_requests(id) ON DELETE SET NULL ON UPDATE NO ACTION,
    changed_by_user_id BIGINT NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT ON UPDATE NO ACTION,
    action VARCHAR(50) NOT NULL,
    remarks VARCHAR(500),
    metadata JSONB,
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_aph_astrologer ON astrologer_pricing_history (astrologer_id);
CREATE INDEX IF NOT EXISTS idx_aph_service_type ON astrologer_pricing_history (service_type);
CREATE INDEX IF NOT EXISTS idx_aph_changed_by ON astrologer_pricing_history (changed_by_user_id);
CREATE INDEX IF NOT EXISTS idx_aph_created_at ON astrologer_pricing_history (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_aph_request_id ON astrologer_pricing_history (request_id);

-- 6. Additive pricing snapshot columns on consultation tables (zero data loss)
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS base_rate_per_minute DECIMAL(10, 2);
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS offer_rate_per_minute DECIMAL(10, 2);
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS pricing_request_id UUID;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS pricing_snapshot JSONB;

ALTER TABLE consultation_billing_sessions ADD COLUMN IF NOT EXISTS base_rate_per_minute DECIMAL(10, 2);
ALTER TABLE consultation_billing_sessions ADD COLUMN IF NOT EXISTS offer_rate_per_minute DECIMAL(10, 2);
ALTER TABLE consultation_billing_sessions ADD COLUMN IF NOT EXISTS pricing_request_id UUID;
ALTER TABLE consultation_billing_sessions ADD COLUMN IF NOT EXISTS pricing_snapshot JSONB;

-- 7. Backfill approved service-wise base prices for all existing astrologers (idempotent)
INSERT INTO astrologer_service_pricing (
    astrologer_id, service_master_id, service_type, base_price, offer_price,
    discount_amount, discount_percentage, currency, pricing_unit, approval_status, is_active
)
SELECT
    a.astrologer_id,
    (SELECT service_master_id FROM service_master WHERE service_code = 'CHAT' LIMIT 1),
    'CHAT',
    CASE WHEN COALESCE(a.chat_rate, 0) > 0 THEN a.chat_rate ELSE 20.00 END,
    NULL, 0.00, 0.00, 'INR', 'PER_MINUTE', 'APPROVED'::"PricingApprovalStatus", TRUE
FROM astrologers a
ON CONFLICT (astrologer_id, service_type) DO NOTHING;

INSERT INTO astrologer_service_pricing (
    astrologer_id, service_master_id, service_type, base_price, offer_price,
    discount_amount, discount_percentage, currency, pricing_unit, approval_status, is_active
)
SELECT
    a.astrologer_id,
    (SELECT service_master_id FROM service_master WHERE service_code = 'VOICE_CALL' LIMIT 1),
    'VOICE_CALL',
    CASE WHEN COALESCE(a.call_rate, 0) > 0 THEN a.call_rate ELSE 25.00 END,
    NULL, 0.00, 0.00, 'INR', 'PER_MINUTE', 'APPROVED'::"PricingApprovalStatus", TRUE
FROM astrologers a
ON CONFLICT (astrologer_id, service_type) DO NOTHING;

INSERT INTO astrologer_service_pricing (
    astrologer_id, service_master_id, service_type, base_price, offer_price,
    discount_amount, discount_percentage, currency, pricing_unit, approval_status, is_active
)
SELECT
    a.astrologer_id,
    (SELECT service_master_id FROM service_master WHERE service_code = 'VIDEO_CALL' LIMIT 1),
    'VIDEO_CALL',
    CASE WHEN COALESCE(a.video_rate, 0) > 0 THEN a.video_rate ELSE 40.00 END,
    NULL, 0.00, 0.00, 'INR', 'PER_MINUTE', 'APPROVED'::"PricingApprovalStatus", TRUE
FROM astrologers a
ON CONFLICT (astrologer_id, service_type) DO NOTHING;
