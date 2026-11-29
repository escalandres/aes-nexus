-- ============================================================================
-- Migración 002: Empresas (Subsidiarias), Departamentos y Ubicaciones
-- Módulos: /api/v1/empresas, /api/v1/admin/*
-- ============================================================================

CREATE TABLE IF NOT EXISTS admin_subsidiaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  code VARCHAR(30) NOT NULL,
  legal_name VARCHAR(200) NOT NULL,
  trade_name VARCHAR(160) NOT NULL,
  tax_id VARCHAR(24) NOT NULL,
  country VARCHAR(80) NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'MXN',
  status VARCHAR(20) NOT NULL DEFAULT 'Activa' CHECK (status IN ('Activa', 'Inactiva')),
  is_headquarters BOOLEAN NOT NULL DEFAULT FALSE,
  linked_department_ids UUID[] NOT NULL DEFAULT '{}',
  linked_location_ids UUID[] NOT NULL DEFAULT '{}',
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, code)
);

CREATE INDEX IF NOT EXISTS idx_admin_subsidiaries_org_updated
  ON admin_subsidiaries (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_admin_subsidiaries_tax_id
  ON admin_subsidiaries (organization_id, tax_id)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_subsidiaries_org_ext
  ON admin_subsidiaries (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS admin_departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  code VARCHAR(30) NOT NULL,
  name VARCHAR(140) NOT NULL,
  cost_center VARCHAR(40) NOT NULL,
  leader VARCHAR(150) NOT NULL,
  subsidiary_id UUID NULL REFERENCES admin_subsidiaries(id) ON DELETE SET NULL,
  location_id UUID NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Activo' CHECK (status IN ('Activo', 'Inactivo')),
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, code)
);

CREATE INDEX IF NOT EXISTS idx_admin_departments_org_updated
  ON admin_departments (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_admin_departments_subsidiary
  ON admin_departments (organization_id, subsidiary_id)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_departments_org_ext
  ON admin_departments (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS admin_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  code VARCHAR(30) NOT NULL,
  name VARCHAR(140) NOT NULL,
  type VARCHAR(40) NOT NULL,
  city VARCHAR(100) NOT NULL,
  state VARCHAR(100) NOT NULL,
  address VARCHAR(250) NOT NULL,
  subsidiary_id UUID NULL REFERENCES admin_subsidiaries(id) ON DELETE SET NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Activa' CHECK (status IN ('Activa', 'Inactiva')),
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, code)
);

CREATE INDEX IF NOT EXISTS idx_admin_locations_org_updated
  ON admin_locations (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_admin_locations_subsidiary
  ON admin_locations (organization_id, subsidiary_id)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_locations_org_ext
  ON admin_locations (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;
