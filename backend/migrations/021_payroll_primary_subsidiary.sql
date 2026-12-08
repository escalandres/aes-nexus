-- ============================================================================
-- Migration 021: Enlace de corridas de nómina a la subsidiaria principal
-- Asocia cada corrida de nómina a una subsidiaria pagadora (subsidiary_id)
-- manteniendo la regla de que cada colaborador percibe su nómina en su
-- subsidiaria principal, aun si participa temporalmente en otras subsidiarias.
-- ============================================================================

ALTER TABLE crm_payroll_runs
  ADD COLUMN IF NOT EXISTS subsidiary_id UUID NULL REFERENCES admin_subsidiaries(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_crm_payroll_runs_org_sub
  ON crm_payroll_runs (organization_id, subsidiary_id);
