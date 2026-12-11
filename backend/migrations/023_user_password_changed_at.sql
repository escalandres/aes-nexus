-- ============================================================================
-- Migration 023: Vigencia de contraseñas a 90 días (core_users.password_changed_at)
-- ============================================================================

ALTER TABLE core_users
  ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ NULL;

UPDATE core_users
SET password_changed_at = COALESCE(updated_at, created_at, NOW())
WHERE password_changed_at IS NULL
  AND password_hash IS NOT NULL;
