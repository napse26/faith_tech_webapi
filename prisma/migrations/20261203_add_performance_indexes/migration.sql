-- Performance Optimization Indexes for Astrologer, Review, Pooja, and Wallet APIs
-- Safe & Idempotent (IF NOT EXISTS)

-- 1. Astrologer Listing, Filtering, Sorting & Gallery
CREATE INDEX IF NOT EXISTS idx_astrologers_public_rating
  ON astrologers (onboarding_status, is_featured DESC, avg_rating DESC);

CREATE INDEX IF NOT EXISTS idx_astrologers_public_experience
  ON astrologers (onboarding_status, is_featured DESC, experience_years DESC);

CREATE INDEX IF NOT EXISTS idx_astrologers_public_chat_rate
  ON astrologers (onboarding_status, is_featured DESC, chat_rate ASC);

CREATE INDEX IF NOT EXISTS idx_astrologers_public_recommended
  ON astrologers (onboarding_status, is_recommended, is_featured DESC);

CREATE INDEX IF NOT EXISTS idx_astrologers_public_gender
  ON astrologers (onboarding_status, gender, is_featured DESC);

CREATE INDEX IF NOT EXISTS idx_astrologer_gallery_active_order
  ON astrologer_gallery (astrologer_id, is_active, display_order ASC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_astro_spec_spec_id
  ON astrologer_specializations (specialization_id, astrologer_id);

CREATE INDEX IF NOT EXISTS idx_astro_lang_lang_id
  ON astrologer_languages (language_id, astrologer_id);

-- 2. Reviews Listing & SQL GROUP BY Rating Summaries
CREATE INDEX IF NOT EXISTS idx_common_reviews_astro_approved_time
  ON common_reviews (astrologer_id, review_type, review_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_common_reviews_astro_svc_time
  ON common_reviews (astrologer_id, review_type, review_status, service_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_common_reviews_pooja_approved_time
  ON common_reviews (pooja_id, review_type, review_status, created_at DESC);

-- 3. Pooja Catalog Listing, Packages, Slots & Bookings
CREATE INDEX IF NOT EXISTS idx_poojas_published_featured_created
  ON poojas (status, is_featured DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_poojas_published_category_featured
  ON poojas (status, category_id, is_featured DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_poojas_published_rating
  ON poojas (status, rating DESC);

CREATE INDEX IF NOT EXISTS idx_pooja_packages_active_price
  ON pooja_packages (pooja_id, is_active, price ASC);

CREATE INDEX IF NOT EXISTS idx_pooja_slots_active_date
  ON pooja_slots (pooja_id, is_active, slot_date ASC, start_time ASC);

CREATE INDEX IF NOT EXISTS idx_pooja_bookings_pooja_status
  ON pooja_bookings (pooja_id, status);

-- 4. Wallet Transactions, Holds, Credit Lots, Allocations & Chat Billing
CREATE INDEX IF NOT EXISTS idx_wallet_txns_wallet_created
  ON wallet_transactions (wallet_id, created_on DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_txns_wallet_type_status
  ON wallet_transactions (wallet_id, transaction_type, status, created_on DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_txns_wallet_ref
  ON wallet_transactions (wallet_id, reference_no);

CREATE INDEX IF NOT EXISTS idx_wallet_holds_wallet_status_created
  ON wallet_holds (wallet_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_credit_lots_wallet_status
  ON wallet_credit_lots (wallet_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_txn_alloc_txn_id
  ON wallet_transaction_allocations (wallet_transaction_id);

CREATE INDEX IF NOT EXISTS idx_chat_billing_entries_wallet_txn
  ON chat_billing_entries (wallet_transaction_id);

CREATE INDEX IF NOT EXISTS idx_wallet_refund_req_wallet_created
  ON wallet_refund_requests (wallet_id, created_at DESC);
