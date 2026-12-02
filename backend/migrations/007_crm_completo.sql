-- ============================================================================
-- Migración 007: Módulo CRM Completo (Cuentas Bancarias Proveedores, Nómina,
-- Oportunidades / Pipeline Comercial y Actividades CRM)
-- Compatible con PostgreSQL 16+ (Neon PostgreSQL & Docker PostgreSQL)
-- ============================================================================

-- 1. Cuentas bancarias de proveedores (dispersión EBP / pagos a proveedores)
CREATE TABLE IF NOT EXISTS crm_supplier_bank_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE CASCADE,
  supplier_id UUID NOT NULL REFERENCES crm_suppliers(id) ON DELETE CASCADE,
  alias VARCHAR(120) NOT NULL,
  bank_name VARCHAR(120) NOT NULL,
  clabe VARCHAR(24) NULL,
  account_number VARCHAR(40) NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'MXN',
  default_reference VARCHAR(120) NULL,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  bank_pack_values JSONB NULL,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_crm_supplier_bank_accounts_supplier
  ON crm_supplier_bank_accounts (organization_id, supplier_id, is_default DESC)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_supplier_bank_accounts_default
  ON crm_supplier_bank_accounts (organization_id, supplier_id)
  WHERE is_default = TRUE AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_supplier_bank_accounts_org_ext
  ON crm_supplier_bank_accounts (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 2. Corridas de Nómina (RRHH & Nómina)
CREATE TABLE IF NOT EXISTS crm_payroll_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio VARCHAR(30) NOT NULL,
  period_label VARCHAR(120) NOT NULL,
  frequency VARCHAR(24) NOT NULL CHECK (frequency IN ('Quincenal', 'Semanal', 'Mensual', 'Extraordinaria')),
  start_date DATE NULL,
  end_date DATE NULL,
  payment_date DATE NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'Borrador' CHECK (status IN ('Borrador', 'Aprobada', 'Pagada')),
  payment_method VARCHAR(60) NOT NULL DEFAULT 'Transferencia SPEI',
  employees_count INTEGER NOT NULL DEFAULT 0 CHECK (employees_count >= 0),
  total_gross NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (total_gross >= 0),
  total_bonuses NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (total_bonuses >= 0),
  total_deductions NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (total_deductions >= 0),
  total_net NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (total_net >= 0),
  notes TEXT NULL,
  receipts JSONB NOT NULL DEFAULT '[]'::jsonb,
  bank_account_id UUID NULL,
  expense_policy_id UUID NULL,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, folio)
);

ALTER TABLE crm_payroll_runs
  ADD COLUMN IF NOT EXISTS start_date DATE NULL,
  ADD COLUMN IF NOT EXISTS end_date DATE NULL,
  ADD COLUMN IF NOT EXISTS payment_method VARCHAR(60) NOT NULL DEFAULT 'Transferencia SPEI',
  ADD COLUMN IF NOT EXISTS employees_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_bonuses NUMERIC(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS notes TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_crm_payroll_runs_org_payment
  ON crm_payroll_runs (organization_id, payment_date DESC, status)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_payroll_runs_org_ext
  ON crm_payroll_runs (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 3. Oportunidades y Pipeline Comercial
CREATE TABLE IF NOT EXISTS crm_opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  title VARCHAR(200) NOT NULL,
  client_id UUID NULL REFERENCES crm_clients(id) ON DELETE SET NULL,
  company VARCHAR(180) NOT NULL,
  owner_name VARCHAR(150) NOT NULL,
  stage VARCHAR(40) NOT NULL CHECK (stage IN ('Prospecto', 'Calificada', 'Propuesta', 'Negociación', 'Ganada', 'Perdida')),
  value NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (value >= 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'MXN',
  probability INTEGER NOT NULL DEFAULT 50 CHECK (probability BETWEEN 0 AND 100),
  expected_close_date DATE NULL,
  notes TEXT NULL,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_crm_opportunities_org_stage
  ON crm_opportunities (organization_id, stage, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_opportunities_org_client
  ON crm_opportunities (organization_id, client_id)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_opportunities_org_ext
  ON crm_opportunities (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 4. Actividades Comerciales y Seguimiento
CREATE TABLE IF NOT EXISTS crm_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  related_entity VARCHAR(180) NULL,
  client_id UUID NULL REFERENCES crm_clients(id) ON DELETE SET NULL,
  opportunity_id UUID NULL REFERENCES crm_opportunities(id) ON DELETE SET NULL,
  assignee VARCHAR(150) NOT NULL,
  due_date TIMESTAMPTZ NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'Pendiente' CHECK (status IN ('Pendiente', 'Completada', 'Reprogramada')),
  icon VARCHAR(24) NULL,
  tone VARCHAR(24) NULL,
  notes TEXT NULL,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_crm_activities_org_due
  ON crm_activities (organization_id, status, due_date ASC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_activities_org_opp
  ON crm_activities (organization_id, opportunity_id)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_activities_org_ext
  ON crm_activities (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 5. Triggers updated_at y Vista Analítica de Pipeline CRM
DO $$
DECLARE
  tbl TEXT;
  crm_tables TEXT[] := ARRAY[
    'crm_supplier_bank_accounts',
    'crm_payroll_runs',
    'crm_opportunities',
    'crm_activities'
  ];
BEGIN
  FOREACH tbl IN ARRAY crm_tables LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_touch_%I ON %I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_touch_%I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();',
      tbl, tbl
    );
  END LOOP;
END $$;

CREATE OR REPLACE VIEW vw_crm_pipeline_summary AS
SELECT
  o.organization_id,
  o.stage,
  COUNT(*)::int AS opportunities_count,
  COALESCE(SUM(o.value), 0)::numeric(18,2) AS gross_pipeline_value,
  COALESCE(SUM(o.value * (o.probability::numeric / 100.0)), 0)::numeric(18,2) AS weighted_pipeline_value
FROM crm_opportunities o
WHERE o.deleted_at IS NULL
GROUP BY o.organization_id, o.stage;

-- 6. Datos semilla idempotentes para CRM en la organización base
INSERT INTO crm_clients (
  id, organization_id, client_code, entity_type, company, name, email, phone, rfc,
  status, country, currency, payment_terms, city, state, notes, addresses,
  external_id, external_source, external_synced_at
)
VALUES (
  'c1a00001-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'CLI-001',
  'company',
  'Grupo Industrial Regio S.A. de C.V.',
  'Laura Garza Montemayor',
  'laura.garza@regioindustrial.mx',
  '+52 81 8340 1200',
  'GIR980412AB1',
  'Activo',
  'MX',
  'MXN',
  'Crédito 30 días',
  'Monterrey',
  'Nuevo León',
  'Cliente corporativo con entregas programadas mensuales.',
  '[{"street":"Av. Constitución 1450 Pte.","colony":"Centro","city":"Monterrey","state":"Nuevo León","zipCode":"64000","country":"MX","isShipping":true,"isBilling":true}]'::jsonb,
  'shp_cus_894210',
  'shopify',
  NOW()
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO crm_suppliers (
  id, organization_id, vendor_code, entity_type, company, name, email, phone, rfc,
  category, status, country, currency, payment_terms, addresses, notes,
  external_id, external_source, external_synced_at
)
VALUES (
  '1ca00001-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'PRV-001',
  'company',
  'Logística y Suministros del Norte S.A.',
  'Fernando Saldívar',
  'cxp@logisticadelnorte.mx',
  '+52 81 8122 4400',
  'LSN051120XY9',
  'Logística y Hardware',
  'Activo',
  'MX',
  'MXN',
  'Crédito 30 días',
  '[]'::jsonb,
  NULL,
  'ERP-PRV-001',
  'contpaqi',
  NOW()
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO crm_opportunities (
  id, organization_id, title, client_id, company, owner_name, stage, value, currency, probability, expected_close_date, notes
)
VALUES
  (
    '01a00001-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    'Expansión TPV Sucursales Norte',
    'c1a00001-0000-4000-8000-000000000001',
    'Grupo Industrial Regio S.A. de C.V.',
    'Laura Garza Montemayor',
    'Propuesta',
    68500.00,
    'MXN',
    65,
    '2026-12-15',
    'Propuesta anual de equipamiento y soporte.'
  ),
  (
    '01a00001-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000001',
    'Renovación Licencias Almacén',
    NULL,
    'Taller Norte',
    'Diego Fernández',
    'Negociación',
    42300.00,
    'MXN',
    80,
    '2026-12-08',
    'Validando condiciones de crédito a 15 días.'
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO crm_activities (
  id, organization_id, title, related_entity, client_id, opportunity_id, assignee, due_date, status, icon, tone, notes
)
VALUES
  (
    'a1a00001-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    'Enviar propuesta comercial TPV',
    'Grupo Industrial Regio S.A. de C.V.',
    'c1a00001-0000-4000-8000-000000000001',
    '01a00001-0000-4000-8000-000000000001',
    'Andrea Morales Escala',
    '2026-12-01T10:30:00Z',
    'Pendiente',
    'send',
    'blue',
    'Incluir desglose de hardware y tiempos de entrega.'
  ),
  (
    'a1a00001-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000001',
    'Llamada de seguimiento comercial',
    'Taller Norte',
    NULL,
    '01a00001-0000-4000-8000-000000000002',
    'Carlos Herrera',
    '2026-12-02T13:00:00Z',
    'Pendiente',
    'phone',
    'amber',
    'Confirmar aprobación de presupuesto.'
  )
ON CONFLICT (id) DO NOTHING;
