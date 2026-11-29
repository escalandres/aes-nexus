-- ============================================================================
-- Migración 003: CRM (Clientes y Proveedores) y Empleados
-- Módulos: /api/v1/crm/clients, /api/v1/crm/vendors, /api/v1/empleados
-- ============================================================================

CREATE TABLE IF NOT EXISTS crm_clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  client_code VARCHAR(40) NULL,
  entity_type VARCHAR(20) NOT NULL DEFAULT 'company' CHECK (entity_type IN ('company', 'individual')),
  company VARCHAR(180) NOT NULL,
  name VARCHAR(150) NOT NULL,
  email VARCHAR(180) NOT NULL,
  phone VARCHAR(40) NOT NULL DEFAULT '',
  rfc VARCHAR(24) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Activo' CHECK (status IN ('Activo', 'Prospecto', 'Inactivo')),
  country VARCHAR(8) NULL DEFAULT 'MX',
  currency VARCHAR(8) NOT NULL DEFAULT 'MXN',
  payment_terms VARCHAR(40) NOT NULL DEFAULT 'Contado',
  city VARCHAR(120) NULL,
  state VARCHAR(120) NULL,
  notes TEXT NULL,
  addresses JSONB NOT NULL DEFAULT '[]'::jsonb,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_crm_clients_org_updated
  ON crm_clients (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_clients_org_email
  ON crm_clients (organization_id, LOWER(email))
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_clients_org_rfc
  ON crm_clients (organization_id, rfc)
  WHERE rfc IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_clients_org_ext
  ON crm_clients (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS crm_suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  vendor_code VARCHAR(40) NULL,
  entity_type VARCHAR(20) NOT NULL DEFAULT 'company' CHECK (entity_type IN ('company', 'individual')),
  company VARCHAR(180) NOT NULL,
  name VARCHAR(150) NOT NULL,
  email VARCHAR(180) NOT NULL,
  phone VARCHAR(40) NOT NULL DEFAULT '',
  rfc VARCHAR(24) NULL,
  category VARCHAR(80) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Activo' CHECK (status IN ('Activo', 'Inactivo')),
  country VARCHAR(8) NULL DEFAULT 'MX',
  currency VARCHAR(8) NOT NULL DEFAULT 'MXN',
  payment_terms VARCHAR(40) NOT NULL DEFAULT 'Crédito 30 días',
  addresses JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NULL,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_crm_suppliers_org_updated
  ON crm_suppliers (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_suppliers_org_rfc
  ON crm_suppliers (organization_id, rfc)
  WHERE rfc IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_suppliers_org_ext
  ON crm_suppliers (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS crm_employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  employee_code VARCHAR(30) NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  email VARCHAR(180) NOT NULL,
  phone VARCHAR(40) NULL,
  position VARCHAR(120) NOT NULL,
  department_id UUID NULL REFERENCES admin_departments(id) ON DELETE SET NULL,
  location_id UUID NULL REFERENCES admin_locations(id) ON DELETE SET NULL,
  subsidiary_id UUID NULL REFERENCES admin_subsidiaries(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'Activo' CHECK (status IN ('Activo', 'Inactivo', 'Vacaciones')),
  contract_type VARCHAR(40) NOT NULL,
  payment_frequency VARCHAR(24) NOT NULL,
  gross_monthly_salary NUMERIC(18,2) NOT NULL CHECK (gross_monthly_salary >= 0),
  rfc VARCHAR(24) NULL,
  curp VARCHAR(24) NULL,
  nss VARCHAR(20) NULL,
  bank_pack_values JSONB NULL,
  user_id UUID NULL REFERENCES core_users(id) ON DELETE SET NULL,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, employee_code)
);

CREATE INDEX IF NOT EXISTS idx_crm_employees_org_updated
  ON crm_employees (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_employees_org_refs
  ON crm_employees (organization_id, subsidiary_id, department_id, location_id)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_employees_org_ext
  ON crm_employees (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;
