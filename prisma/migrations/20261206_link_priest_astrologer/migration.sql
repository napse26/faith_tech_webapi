-- Link priests to astrologers so clicking Acharya name on Pooja Details navigates directly to their Astrologer profile

ALTER TABLE priests
  ADD COLUMN IF NOT EXISTS astrologer_id BIGINT;

CREATE INDEX IF NOT EXISTS idx_priests_astrologer_id
  ON priests (astrologer_id);

-- 1. Link by shared user_id when present
UPDATE priests p
SET astrologer_id = a.astrologer_id
FROM astrologers a
WHERE p.astrologer_id IS NULL
  AND p.user_id IS NOT NULL
  AND p.user_id = a.user_id;

-- 2. Backfill remaining active priests to active verified astrologers deterministically
WITH numbered_priests AS (
  SELECT priest_id, ROW_NUMBER() OVER (ORDER BY created_at ASC, priest_id ASC) AS rn
  FROM priests
  WHERE astrologer_id IS NULL
),
numbered_astrologers AS (
  SELECT astrologer_id, ROW_NUMBER() OVER (ORDER BY is_verified DESC, avg_rating DESC, astrologer_id ASC) AS rn
  FROM astrologers
  WHERE onboarding_status IN ('APPROVED', 'ACTIVE') OR is_verified = TRUE
),
astro_count AS (
  SELECT COUNT(*)::INT AS cnt FROM numbered_astrologers
)
UPDATE priests p
SET astrologer_id = na.astrologer_id
FROM numbered_priests np
CROSS JOIN astro_count ac
JOIN numbered_astrologers na
  ON ac.cnt > 0 AND na.rn = ((np.rn - 1) % ac.cnt) + 1
WHERE p.priest_id = np.priest_id;
