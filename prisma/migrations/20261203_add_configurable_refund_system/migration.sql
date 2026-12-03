-- ============================================================================
-- Migration: Configurable Bank & Wallet Refund Management System
-- Safety Guarantee: 100% ADDITIVE ONLY (No DROP, No TRUNCATE, No ALTER DROP)
-- Existing wallet_refund_requests, pooja_bookings, payment_transactions preserved.
-- ============================================================================

-- 1. Create PostgreSQL Enums idempotently
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RefundMethod') THEN
        CREATE TYPE "RefundMethod" AS ENUM ('BANK_ACCOUNT', 'WALLET');
    END IF;
END
$$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RefundStatus') THEN
        CREATE TYPE "RefundStatus" AS ENUM (
            'PENDING',
            'PROCESSING',
            'SUCCESS',
            'PARTIALLY_SUCCESS',
            'FAILED',
            'REJECTED',
            'CANCELLED'
        );
    END IF;
END
$$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RefundMaximumPolicy') THEN
        CREATE TYPE "RefundMaximumPolicy" AS ENUM (
            'REJECT_METHOD',
            'SPLIT_REFUND',
            'ADMIN_REVIEW'
        );
    END IF;
END
$$;

-- 2. Create refund_configurations table
CREATE TABLE IF NOT EXISTS refund_configurations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bank_refund_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    bank_minimum_amount DECIMAL(12, 2) NOT NULL DEFAULT 100.00,
    bank_maximum_amount DECIMAL(12, 2) NOT NULL DEFAULT 10000.00,
    bank_processing_mode VARCHAR(50) NOT NULL DEFAULT 'GATEWAY_ORIGINAL_SOURCE',
    bank_processing_days INT NOT NULL DEFAULT 5,
    wallet_refund_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    wallet_minimum_amount DECIMAL(12, 2) NOT NULL DEFAULT 10.00,
    wallet_maximum_amount DECIMAL(12, 2) NOT NULL DEFAULT 20000.00,
    wallet_processing_mode VARCHAR(50) NOT NULL DEFAULT 'INSTANT_WALLET_CREDIT',
    bank_maximum_policy "RefundMaximumPolicy" NOT NULL DEFAULT 'ADMIN_REVIEW',
    wallet_maximum_policy "RefundMaximumPolicy" NOT NULL DEFAULT 'ADMIN_REVIEW',
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by BIGINT REFERENCES users(user_id) ON DELETE SET NULL ON UPDATE NO ACTION,
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_rc_bank_min_nonneg CHECK (bank_minimum_amount >= 0),
    CONSTRAINT chk_rc_bank_max_gt_min CHECK (bank_maximum_amount > bank_minimum_amount),
    CONSTRAINT chk_rc_wallet_min_nonneg CHECK (wallet_minimum_amount >= 0),
    CONSTRAINT chk_rc_wallet_max_gt_min CHECK (wallet_maximum_amount > wallet_minimum_amount)
);

-- Seed default refund configuration row if none exists
INSERT INTO refund_configurations (
    bank_refund_enabled, bank_minimum_amount, bank_maximum_amount,
    bank_processing_mode, bank_processing_days,
    wallet_refund_enabled, wallet_minimum_amount, wallet_maximum_amount,
    wallet_processing_mode,
    bank_maximum_policy, wallet_maximum_policy, currency, is_active
)
SELECT
    TRUE, 100.00, 10000.00,
    'GATEWAY_ORIGINAL_SOURCE', 5,
    TRUE, 10.00, 20000.00,
    'INSTANT_WALLET_CREDIT',
    'ADMIN_REVIEW'::"RefundMaximumPolicy",
    'ADMIN_REVIEW'::"RefundMaximumPolicy",
    'INR', TRUE
WHERE NOT EXISTS (SELECT 1 FROM refund_configurations WHERE is_active = TRUE);

-- 3. Create refund_configuration_history table
CREATE TABLE IF NOT EXISTS refund_configuration_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    configuration_id UUID NOT NULL REFERENCES refund_configurations(id) ON DELETE CASCADE ON UPDATE NO ACTION,
    previous_configuration JSONB,
    new_configuration JSONB NOT NULL,
    changed_by BIGINT NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT ON UPDATE NO ACTION,
    remarks VARCHAR(500),
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rch_config_id ON refund_configuration_history (configuration_id);
CREATE INDEX IF NOT EXISTS idx_rch_created_at ON refund_configuration_history (created_at DESC);

-- 4. Create booking_refund_requests table
CREATE TABLE IF NOT EXISTS booking_refund_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id BIGINT NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT ON UPDATE NO ACTION,
    booking_id VARCHAR(100) NOT NULL,
    booking_type VARCHAR(30) NOT NULL DEFAULT 'POOJA_BOOKING',
    payment_id VARCHAR(200),
    payment_transaction_id BIGINT REFERENCES payment_transactions(payment_transaction_id) ON DELETE SET NULL ON UPDATE NO ACTION,
    refund_method "RefundMethod" NOT NULL,
    requested_amount DECIMAL(18, 2) NOT NULL,
    eligible_refund_amount DECIMAL(18, 2) NOT NULL,
    processed_amount DECIMAL(18, 2) NOT NULL DEFAULT 0.00,
    remaining_amount DECIMAL(18, 2) NOT NULL DEFAULT 0.00,
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    status "RefundStatus" NOT NULL DEFAULT 'PENDING',
    refund_reason VARCHAR(500),
    calculation_snapshot JSONB,
    payment_gateway_refund_id VARCHAR(200),
    wallet_transaction_id BIGINT,
    approved_by BIGINT REFERENCES users(user_id) ON DELETE SET NULL ON UPDATE NO ACTION,
    approved_at TIMESTAMPTZ(6),
    processed_at TIMESTAMPTZ(6),
    failure_reason VARCHAR(500),
    rejection_reason VARCHAR(500),
    retry_count INT NOT NULL DEFAULT 0,
    idempotency_key VARCHAR(150) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_brr_amounts_nonneg CHECK (
        requested_amount >= 0 AND eligible_refund_amount >= 0 AND processed_amount >= 0 AND remaining_amount >= 0
    ),
    CONSTRAINT chk_brr_processed_le_eligible CHECK (processed_amount <= eligible_refund_amount)
);

-- Prevent duplicate active refunds for the same booking
CREATE UNIQUE INDEX IF NOT EXISTS uq_brr_one_active_per_booking
    ON booking_refund_requests (booking_id)
    WHERE status NOT IN ('REJECTED', 'CANCELLED');

CREATE INDEX IF NOT EXISTS idx_brr_customer ON booking_refund_requests (customer_id);
CREATE INDEX IF NOT EXISTS idx_brr_booking ON booking_refund_requests (booking_id);
CREATE INDEX IF NOT EXISTS idx_brr_status ON booking_refund_requests (status);
CREATE INDEX IF NOT EXISTS idx_brr_method ON booking_refund_requests (refund_method);
CREATE INDEX IF NOT EXISTS idx_brr_gateway_refund ON booking_refund_requests (payment_gateway_refund_id)
    WHERE payment_gateway_refund_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_brr_created_at ON booking_refund_requests (created_at DESC);

-- 5. Create refund_audit_logs table (immutable event trail for every refund transition)
CREATE TABLE IF NOT EXISTS refund_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    refund_request_id UUID NOT NULL REFERENCES booking_refund_requests(id) ON DELETE CASCADE ON UPDATE NO ACTION,
    previous_status "RefundStatus",
    new_status "RefundStatus" NOT NULL,
    action VARCHAR(50) NOT NULL,
    actor_user_id BIGINT REFERENCES users(user_id) ON DELETE SET NULL ON UPDATE NO ACTION,
    actor_role VARCHAR(30) NOT NULL DEFAULT 'SYSTEM',
    amount DECIMAL(18, 2),
    reference_id VARCHAR(200),
    remarks VARCHAR(500),
    metadata JSONB,
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ral_refund_id ON refund_audit_logs (refund_request_id);
CREATE INDEX IF NOT EXISTS idx_ral_created_at ON refund_audit_logs (created_at DESC);
