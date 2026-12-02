-- ============================================================================
-- Migración 016: Soporte completo para Integraciones Custom (API Keys) y Logs
-- Añade updated_at y recent_logs a cfg_external_integrations + trigger touch
-- ============================================================================

ALTER TABLE cfg_external_integrations
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS recent_logs JSONB NOT NULL DEFAULT '[]'::jsonb;

DROP TRIGGER IF EXISTS trg_cfg_external_integrations_touch ON cfg_external_integrations;
CREATE TRIGGER trg_cfg_external_integrations_touch
  BEFORE UPDATE ON cfg_external_integrations
  FOR EACH ROW
  EXECUTE FUNCTION fn_touch_updated_at();
