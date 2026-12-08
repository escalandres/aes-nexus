-- ============================================================================
-- Migration 020: Relación multi-subsidiaria para Proveedores (CRM / Compras)
-- Permite asignar una subsidiaria principal y múltiples subsidiarias
-- adicionales (con moneda, condiciones de pago, ID fiscal local y notas)
-- evitando duplicar registros de un mismo proveedor entre entidades/países.
-- ============================================================================

ALTER TABLE crm_suppliers
  ADD COLUMN IF NOT EXISTS primary_subsidiary_id UUID NULL REFERENCES admin_subsidiaries(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS crm_supplier_subsidiaries (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  supplier_id       UUID NOT NULL REFERENCES crm_suppliers(id) ON DELETE CASCADE,
  subsidiary_id     UUID NOT NULL REFERENCES admin_subsidiaries(id) ON DELETE CASCADE,
  is_primary        BOOLEAN NOT NULL DEFAULT FALSE,
  local_tax_id      VARCHAR(32) NULL,
  currency          VARCHAR(8) NULL,
  payment_terms     VARCHAR(40) NULL,
  notes             VARCHAR(200) NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_crm_supplier_subsidiaries_sup_sub UNIQUE (supplier_id, subsidiary_id)
);

CREATE INDEX IF NOT EXISTS idx_crm_supplier_subsidiaries_org_sub
  ON crm_supplier_subsidiaries (organization_id, subsidiary_id);

CREATE INDEX IF NOT EXISTS idx_crm_supplier_subsidiaries_org_sup
  ON crm_supplier_subsidiaries (organization_id, supplier_id);
