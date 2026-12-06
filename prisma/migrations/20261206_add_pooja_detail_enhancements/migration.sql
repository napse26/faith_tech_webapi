-- Pooja Detail Enhancements: Common Participation Steps, Common FAQs, Structured Why Perform Items, About Puja/Mandir/Bhagwan, and Verified Priest Stats

ALTER TABLE poojas
  ADD COLUMN IF NOT EXISTS why_perform_items JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS about_mandir TEXT,
  ADD COLUMN IF NOT EXISTS about_bhagwan TEXT;

ALTER TABLE priests
  ADD COLUMN IF NOT EXISTS city VARCHAR(120),
  ADD COLUMN IF NOT EXISTS verified_since_year INT DEFAULT 2024,
  ADD COLUMN IF NOT EXISTS total_pujas_performed INT DEFAULT 500,
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS avatar_url VARCHAR(500);

CREATE TABLE IF NOT EXISTS pooja_participation_steps (
  step_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pooja_id UUID NULL REFERENCES poojas(pooja_id) ON DELETE CASCADE,
  step_number INT NOT NULL,
  title VARCHAR(160) NOT NULL,
  description TEXT NOT NULL,
  is_active BOOLEAN DEFAULT TRUE,
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ(6) DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pooja_participation_steps_lookup
  ON pooja_participation_steps (pooja_id, is_active, sort_order);

CREATE TABLE IF NOT EXISTS pooja_faqs (
  faq_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pooja_id UUID NULL REFERENCES poojas(pooja_id) ON DELETE CASCADE,
  question VARCHAR(300) NOT NULL,
  answer TEXT NOT NULL,
  is_active BOOLEAN DEFAULT TRUE,
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ(6) DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pooja_faqs_lookup
  ON pooja_faqs (pooja_id, is_active, sort_order);

-- Seed common "How to Participate in Puja?" steps (idempotent)
INSERT INTO pooja_participation_steps (pooja_id, step_number, title, description, is_active, sort_order)
SELECT NULL, v.step_number, v.title, v.description, TRUE, v.sort_order
FROM (VALUES
  (1, 'Select Puja', 'Select a puja package and bhet daan options such as vastra daan, gau seva, brahman bhojan etc.', 1),
  (2, 'Pay Dakshina', 'Securely pay your dakshina using UPI, Card, Net Banking or DharmaDarshan Wallet.', 2),
  (3, 'Fill Sankalp Form', 'Enter offering name(s), gotra, prasad delivery address & puja wish.', 3),
  (4, 'On Puja Date – Watch Puja Video', 'Short darshan video will be shared on Puja tithi. Full video with name-gotra will be sent on WhatsApp within 3-5 days.', 4),
  (5, 'Prasad Delivered at Home', 'Authentic consecrated prasad from the temple will be delivered within 7 - 10 days.', 5)
) AS v(step_number, title, description, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM pooja_participation_steps WHERE pooja_id IS NULL AND step_number = v.step_number
);

-- Seed common "Frequently Asked Questions" (idempotent, DharmaDarshan branding)
INSERT INTO pooja_faqs (pooja_id, question, answer, is_active, sort_order)
SELECT NULL, v.question, v.answer, TRUE, v.sort_order
FROM (VALUES
  (
    'How does online puja booking work on DharmaDarshan?',
    'Choose your preferred puja and package, complete your dakshina payment securely, and submit your family Name & Gotra in the Sankalp form. Our verified temple Acharyas perform the Vedic ritual on your behalf and share the darshan video with you.',
    1
  ),
  (
    'Will I receive prasad at home after the puja?',
    'Yes. Authentic consecrated temple prasad, sacred kumkum, raksha sutra, and holy Gangajal are packed carefully after the ritual and delivered to your address via Speed Post within 7–10 days.',
    2
  ),
  (
    'Who performs the puja and is it authentic?',
    'Every puja on DharmaDarshan is performed by verified, authorized Vedic Acharyas affiliated with renowned temples following strict Agamic and Shastric traditions. Your Name and Gotra are recited aloud during Sankalp.',
    3
  ),
  (
    'Can I book a puja for someone else?',
    'Yes! You can easily book a puja for your parents, spouse, children, or loved ones. Simply enter their Name, Gotra, and preferred prasad delivery address in the Sankalp form during checkout.',
    4
  ),
  (
    'What payment methods are accepted?',
    'DharmaDarshan accepts UPI, credit cards, debit cards, net banking, and DharmaDarshan Wallet. All transactions are processed through a secure payment gateway with full encryption.',
    5
  )
) AS v(question, answer, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM pooja_faqs WHERE pooja_id IS NULL AND question = v.question
);

-- Backfill priest metadata for existing records where null
UPDATE priests
SET
  verified_since_year = COALESCE(verified_since_year, 2024),
  total_pujas_performed = COALESCE(total_pujas_performed, 500 + (COALESCE(experience_years, 5) * 45)),
  is_verified = COALESCE(is_verified, TRUE),
  city = COALESCE(city, NULLIF(TRIM(SPLIT_PART(COALESCE(temple_affiliation, ''), ',', 2)), ''), 'Varanasi')
WHERE verified_since_year IS NULL OR total_pujas_performed IS NULL OR city IS NULL;
