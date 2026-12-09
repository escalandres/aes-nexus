-- ============================================================================
-- Migration 020: Garantizar una única subsidiaria matriz por organización
-- (la primera creada al configurar la empresa)
-- ============================================================================

WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY organization_id
      ORDER BY
        CASE WHEN UPPER(code) = 'MATRIZ' THEN 0 ELSE 1 END,
        CASE WHEN is_headquarters THEN 0 ELSE 1 END,
        created_at ASC,
        id ASC
    ) AS rn
  FROM admin_subsidiaries
  WHERE deleted_at IS NULL
)
UPDATE admin_subsidiaries AS s
SET is_headquarters = (ranked.rn = 1),
    updated_at = NOW()
FROM ranked
WHERE s.id = ranked.id
  AND s.is_headquarters IS DISTINCT FROM (ranked.rn = 1);

CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_subsidiaries_single_headquarters
  ON admin_subsidiaries (organization_id)
  WHERE deleted_at IS NULL AND is_headquarters = TRUE;
