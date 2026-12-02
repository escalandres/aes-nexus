-- ============================================================================
-- Migración 014: Módulo de Gastos Completo
-- Cubre: Pólizas de Gastos (exp_expenses), Presupuestos y Alertas (exp_budgets),
--        Gastos Recurrentes (exp_recurring_templates),
--        Integridad Referencial Multi-Tenant, Índices, Vistas y Semillas
-- Compatible con PostgreSQL 16+ (Neon PostgreSQL & Docker PostgreSQL)
-- ============================================================================

-- 1. Plantillas de Gastos Recurrentes (creada antes para FK desde exp_expenses)
CREATE TABLE IF NOT EXISTS exp_recurring_templates (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  title               VARCHAR(200) NOT NULL,
  nature              VARCHAR(32) NOT NULL,
  category            VARCHAR(60) NOT NULL,
  cost_behavior       VARCHAR(16) NOT NULL DEFAULT 'Fijo',
  beneficiary         VARCHAR(180) NOT NULL,
  description         TEXT NOT NULL,
  amount              NUMERIC(18,2) NOT NULL,
  has_tax             BOOLEAN NOT NULL DEFAULT TRUE,
  payment_method      VARCHAR(80) NOT NULL DEFAULT 'Transferencia SPEI',
  bank_account_id     UUID NULL REFERENCES fin_bank_accounts(id) ON DELETE SET NULL,
  bank_account_name   VARCHAR(180) NOT NULL DEFAULT 'BBVA México',
  department_id       UUID NULL REFERENCES admin_departments(id) ON DELETE SET NULL,
  department_name     VARCHAR(140) NOT NULL DEFAULT 'Administración',
  cost_center         VARCHAR(40) NULL,
  location_id         UUID NULL REFERENCES admin_locations(id) ON DELETE SET NULL,
  location_name       VARCHAR(140) NULL,
  chart_account_id    UUID NULL REFERENCES fin_chart_accounts(id) ON DELETE SET NULL,
  account_code        VARCHAR(32) NULL,
  account_name        VARCHAR(180) NULL,
  frequency           VARCHAR(24) NOT NULL DEFAULT 'Mensual',
  next_run_date       DATE NOT NULL,
  last_generated_date DATE NULL,
  active              BOOLEAN NOT NULL DEFAULT TRUE,
  external_id         VARCHAR(120) NULL,
  external_source     VARCHAR(80) NULL,
  external_synced_at  TIMESTAMPTZ NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at          TIMESTAMPTZ NULL,
  CONSTRAINT exp_recurring_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT exp_recurring_nature_check CHECK (
    nature IN ('Administrativo', 'Operativo', 'Financiero', 'Costo de venta', 'Impuestos')
  ),
  CONSTRAINT exp_recurring_category_check CHECK (
    category IN (
      'Arrendamiento',
      'Servicios',
      'Nómina y honorarios',
      'Logística y fletes',
      'Software y herramientas',
      'Impuestos y derechos',
      'Viáticos y representación',
      'Comisiones e intereses'
    )
  ),
  CONSTRAINT exp_recurring_behavior_check CHECK (cost_behavior IN ('Fijo', 'Variable')),
  CONSTRAINT exp_recurring_frequency_check CHECK (frequency IN ('Mensual', 'Quincenal', 'Anual')),
  CONSTRAINT exp_recurring_amount_check CHECK (amount > 0)
);

CREATE INDEX IF NOT EXISTS idx_exp_recurring_active_next
  ON exp_recurring_templates (organization_id, active, next_run_date)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_exp_recurring_external_uq
  ON exp_recurring_templates (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 2. Presupuestos Mensuales y Reglas de Alerta por Naturaleza / Categoría
CREATE TABLE IF NOT EXISTS exp_budgets (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id        UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  nature                 VARCHAR(32) NOT NULL,
  category               VARCHAR(60) NULL,
  department_id          UUID NULL REFERENCES admin_departments(id) ON DELETE SET NULL,
  department_name        VARCHAR(140) NULL,
  monthly_limit          NUMERIC(18,2) NOT NULL,
  warning_threshold_pct  NUMERIC(5,2) NOT NULL DEFAULT 80,
  critical_threshold_pct NUMERIC(5,2) NOT NULL DEFAULT 95,
  alerts_enabled         BOOLEAN NOT NULL DEFAULT TRUE,
  active                 BOOLEAN NOT NULL DEFAULT TRUE,
  external_id            VARCHAR(120) NULL,
  external_source        VARCHAR(80) NULL,
  external_synced_at     TIMESTAMPTZ NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at             TIMESTAMPTZ NULL,
  CONSTRAINT exp_budgets_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT exp_budgets_nature_check CHECK (
    nature IN ('Administrativo', 'Operativo', 'Financiero', 'Costo de venta', 'Impuestos')
  ),
  CONSTRAINT exp_budgets_limit_check CHECK (monthly_limit > 0),
  CONSTRAINT exp_budgets_threshold_check CHECK (
    warning_threshold_pct > 0
    AND warning_threshold_pct <= 100
    AND critical_threshold_pct >= warning_threshold_pct
    AND critical_threshold_pct <= 200
  )
);

CREATE INDEX IF NOT EXISTS idx_exp_budgets_nature_active
  ON exp_budgets (organization_id, nature, active)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_exp_budgets_external_uq
  ON exp_budgets (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 3. Registro de Gastos y Pólizas Contables
CREATE TABLE IF NOT EXISTS exp_expenses (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio              VARCHAR(40) NOT NULL,
  expense_date       DATE NOT NULL DEFAULT CURRENT_DATE,
  category           VARCHAR(60) NOT NULL,
  company_category   VARCHAR(40) NOT NULL DEFAULT 'Gastos administrativos',
  expense_nature     VARCHAR(32) NOT NULL DEFAULT 'Administrativo',
  status             VARCHAR(24) NOT NULL DEFAULT 'Pendiente',
  cost_behavior      VARCHAR(16) NOT NULL DEFAULT 'Fijo',
  department_id      UUID NULL REFERENCES admin_departments(id) ON DELETE SET NULL,
  department_name    VARCHAR(140) NULL,
  cost_center        VARCHAR(40) NULL,
  location_id        UUID NULL REFERENCES admin_locations(id) ON DELETE SET NULL,
  location_name      VARCHAR(140) NULL,
  chart_account_id   UUID NULL REFERENCES fin_chart_accounts(id) ON DELETE SET NULL,
  account_code       VARCHAR(32) NULL,
  account_name       VARCHAR(180) NULL,
  bank_account_id    UUID NULL REFERENCES fin_bank_accounts(id) ON DELETE SET NULL,
  bank_account_name  VARCHAR(180) NULL,
  description        TEXT NOT NULL,
  beneficiary        VARCHAR(180) NOT NULL,
  amount             NUMERIC(18,2) NOT NULL,
  tax                NUMERIC(18,2) NOT NULL DEFAULT 0,
  total              NUMERIC(18,2) NOT NULL,
  payment_method     VARCHAR(80) NOT NULL DEFAULT 'Transferencia SPEI',
  reference_doc      VARCHAR(120) NULL,
  issuer_rfc         VARCHAR(24) NULL,
  recorded_by        VARCHAR(150) NOT NULL DEFAULT 'Sistema',
  is_recurring       BOOLEAN NOT NULL DEFAULT FALSE,
  recurrence_id      UUID NULL REFERENCES exp_recurring_templates(id) ON DELETE SET NULL,
  paid_at            TIMESTAMPTZ NULL,
  notes              TEXT NULL,
  external_id        VARCHAR(120) NULL,
  external_source    VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at         TIMESTAMPTZ NULL,
  CONSTRAINT exp_expenses_org_folio_uq UNIQUE (organization_id, folio),
  CONSTRAINT exp_expenses_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT exp_expenses_category_check CHECK (
    category IN (
      'Arrendamiento',
      'Servicios',
      'Nómina y honorarios',
      'Logística y fletes',
      'Software y herramientas',
      'Impuestos y derechos',
      'Viáticos y representación',
      'Comisiones e intereses'
    )
  ),
  CONSTRAINT exp_expenses_company_cat_check CHECK (
    company_category IN ('Gastos administrativos', 'Gastos operativos', 'Gastos financieros')
  ),
  CONSTRAINT exp_expenses_nature_check CHECK (
    expense_nature IN ('Administrativo', 'Operativo', 'Financiero', 'Costo de venta', 'Impuestos')
  ),
  CONSTRAINT exp_expenses_status_check CHECK (
    status IN ('Pendiente', 'Aprobado', 'Pagado', 'Cancelado')
  ),
  CONSTRAINT exp_expenses_behavior_check CHECK (cost_behavior IN ('Fijo', 'Variable')),
  CONSTRAINT exp_expenses_amounts_check CHECK (amount > 0 AND tax >= 0 AND total >= amount)
);

CREATE INDEX IF NOT EXISTS idx_exp_expenses_status_date
  ON exp_expenses (organization_id, status, expense_date DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_exp_expenses_nature_cat
  ON exp_expenses (organization_id, expense_nature, category)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_exp_expenses_dept
  ON exp_expenses (organization_id, department_id)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_exp_expenses_external_uq
  ON exp_expenses (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- Conectar fin_payment_transactions y crm_payroll_runs hacia exp_expenses si aplica
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'fin_payment_transactions' AND column_name = 'expense_id'
  ) THEN
    ALTER TABLE fin_payment_transactions
      ADD COLUMN expense_id UUID NULL REFERENCES exp_expenses(id) ON DELETE SET NULL;
  END IF;
END $$;

-- 4. Integridad Referencial Multi-Tenant para Gastos
CREATE OR REPLACE FUNCTION fn_verify_expense_tenant_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  IF NEW.department_id IS NOT NULL THEN
    SELECT COUNT(1) INTO v_count FROM admin_departments WHERE id = NEW.department_id AND organization_id = NEW.organization_id AND deleted_at IS NULL;
    IF v_count = 0 THEN
      RAISE EXCEPTION 'El departamento (%) no pertenece a la organización (%)', NEW.department_id, NEW.organization_id;
    END IF;
  END IF;

  IF NEW.location_id IS NOT NULL THEN
    SELECT COUNT(1) INTO v_count FROM admin_locations WHERE id = NEW.location_id AND organization_id = NEW.organization_id AND deleted_at IS NULL;
    IF v_count = 0 THEN
      RAISE EXCEPTION 'La ubicación (%) no pertenece a la organización (%)', NEW.location_id, NEW.organization_id;
    END IF;
  END IF;

  IF NEW.chart_account_id IS NOT NULL THEN
    SELECT COUNT(1) INTO v_count FROM fin_chart_accounts WHERE id = NEW.chart_account_id AND organization_id = NEW.organization_id AND deleted_at IS NULL;
    IF v_count = 0 THEN
      RAISE EXCEPTION 'La cuenta contable (%) no pertenece a la organización (%)', NEW.chart_account_id, NEW.organization_id;
    END IF;
  END IF;

  IF NEW.bank_account_id IS NOT NULL THEN
    SELECT COUNT(1) INTO v_count FROM fin_bank_accounts WHERE id = NEW.bank_account_id AND organization_id = NEW.organization_id AND deleted_at IS NULL;
    IF v_count = 0 THEN
      RAISE EXCEPTION 'La cuenta bancaria (%) no pertenece a la organización (%)', NEW.bank_account_id, NEW.organization_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_exp_expenses_tenant_integrity ON exp_expenses;
CREATE TRIGGER trg_exp_expenses_tenant_integrity
  BEFORE INSERT OR UPDATE ON exp_expenses
  FOR EACH ROW EXECUTE FUNCTION fn_verify_expense_tenant_integrity();

DROP TRIGGER IF EXISTS trg_exp_recurring_tenant_integrity ON exp_recurring_templates;
CREATE TRIGGER trg_exp_recurring_tenant_integrity
  BEFORE INSERT OR UPDATE ON exp_recurring_templates
  FOR EACH ROW EXECUTE FUNCTION fn_verify_expense_tenant_integrity();

DROP TRIGGER IF EXISTS trg_exp_expenses_touch_updated_at ON exp_expenses;
CREATE TRIGGER trg_exp_expenses_touch_updated_at
  BEFORE UPDATE ON exp_expenses
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_exp_budgets_touch_updated_at ON exp_budgets;
CREATE TRIGGER trg_exp_budgets_touch_updated_at
  BEFORE UPDATE ON exp_budgets
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_exp_recurring_touch_updated_at ON exp_recurring_templates;
CREATE TRIGGER trg_exp_recurring_touch_updated_at
  BEFORE UPDATE ON exp_recurring_templates
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

-- 5. Vista operativa de Control de Gastos
CREATE OR REPLACE VIEW vw_expenses_summary AS
SELECT
  organization_id,
  COUNT(*) FILTER (WHERE deleted_at IS NULL) AS total_policies,
  COUNT(*) FILTER (WHERE deleted_at IS NULL AND status = 'Pendiente') AS pending_count,
  COUNT(*) FILTER (WHERE deleted_at IS NULL AND status = 'Aprobado') AS approved_count,
  COUNT(*) FILTER (WHERE deleted_at IS NULL AND status = 'Pagado') AS paid_count,
  COALESCE(SUM(total) FILTER (WHERE deleted_at IS NULL AND status <> 'Cancelado'), 0) AS total_active_amount,
  COALESCE(SUM(total) FILTER (WHERE deleted_at IS NULL AND status = 'Pagado'), 0) AS total_paid_amount,
  COALESCE(SUM(total) FILTER (WHERE deleted_at IS NULL AND status <> 'Cancelado' AND cost_behavior = 'Fijo'), 0) AS fixed_expenses_total,
  COALESCE(SUM(total) FILTER (WHERE deleted_at IS NULL AND status <> 'Cancelado' AND cost_behavior = 'Variable'), 0) AS variable_expenses_total
FROM exp_expenses
GROUP BY organization_id;

-- 6. Semillas idempotentes base para Brújula Estudio (00000000-0000-4000-8000-000000000001)
INSERT INTO exp_budgets (
  id, organization_id, nature, monthly_limit, warning_threshold_pct, critical_threshold_pct, alerts_enabled, active
) VALUES
  ('e9b00001-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'Administrativo', 62000, 80, 95, TRUE, TRUE),
  ('e9b00001-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Operativo', 18000, 80, 95, TRUE, TRUE),
  ('e9b00001-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'Financiero', 10000, 80, 95, TRUE, TRUE),
  ('e9b00001-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', 'Costo de venta', 24000, 80, 95, TRUE, TRUE),
  ('e9b00001-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001', 'Impuestos', 11200, 80, 95, TRUE, TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO exp_recurring_templates (
  id, organization_id, title, nature, category, cost_behavior, beneficiary, description,
  amount, has_tax, payment_method, bank_account_id, bank_account_name, department_name,
  cost_center, location_name, account_code, account_name, frequency, next_run_date, last_generated_date, active
) VALUES
  ('e9c00001-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001',
   'Renta mensual bodega y oficinas Vallejo', 'Administrativo', 'Arrendamiento', 'Fijo',
   'Inmobiliaria Industrial Vallejo S.A.', 'Renta mensual de bodega y oficinas Calz. Vallejo',
   32000, TRUE, 'Transferencia SPEI', 'f2000001-0000-4000-8000-000000000001', 'BBVA México',
   'Dirección General', 'CC-100', 'Almacén Central Vallejo', '6001-001', 'Gastos de arrendamiento y bodegas',
   'Mensual', '2026-12-05', '2026-11-05', TRUE),
  ('e9c00001-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001',
   'Suministro eléctrico CFE Naves A y B', 'Operativo', 'Servicios', 'Fijo',
   'Comisión Federal de Electricidad', 'Suministro mensual de energía eléctrica CFE Nave A y B',
   7450, TRUE, 'Domiciliación bancaria', 'f2000001-0000-4000-8000-000000000001', 'BBVA México',
   'Operaciones y Logística', 'CC-200', 'Almacén Central Vallejo', '6003-001', 'Servicios públicos y energía eléctrica',
   'Mensual', '2026-12-04', '2026-11-04', TRUE),
  ('e9c00001-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001',
   'Hosting nube, respaldos y licencias SaaS', 'Administrativo', 'Software y herramientas', 'Fijo',
   'Nube Digital / Cloud Services', 'Suscripción nube, hosting servidores y respaldos dedicados',
   6800, TRUE, 'Tarjeta corporativa', 'f2000001-0000-4000-8000-000000000001', 'BBVA México',
   'Tecnología y Sistemas', 'CC-500', 'Sede Corporativa Reforma', '6004-001', 'Software, licencias y hosting en la nube',
   'Mensual', '2026-12-02', '2026-11-02', TRUE),
  ('e9c00001-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001',
   'Intereses línea revolvente capital de trabajo', 'Financiero', 'Comisiones e intereses', 'Fijo',
   'Grupo Financiero Banorte', 'Intereses ordinarios devengados de línea de crédito revolvente capital de trabajo',
   6400, FALSE, 'Domiciliación bancaria', 'f2000001-0000-4000-8000-000000000002', 'Banorte',
   'Finanzas y Tesorería', 'CC-300', 'Sede Corporativa Reforma', '7001-001', 'Comisiones bancarias e intereses financieros',
   'Quincenal', '2026-11-25', '2026-10-25', TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO exp_expenses (
  id, organization_id, folio, expense_date, category, company_category, expense_nature, status,
  cost_behavior, department_name, cost_center, location_name, account_code, account_name,
  bank_account_id, bank_account_name, description, beneficiary, amount, tax, total,
  payment_method, reference_doc, issuer_rfc, recorded_by, is_recurring, recurrence_id
) VALUES
  ('e9a00001-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'GST-2026-001', '2026-11-05',
   'Arrendamiento', 'Gastos administrativos', 'Administrativo', 'Pagado', 'Fijo',
   'Dirección General', 'CC-100', 'Almacén Central Vallejo', '6001-001', 'Gastos de arrendamiento y bodegas',
   'f2000001-0000-4000-8000-000000000001', 'BBVA México',
   'Renta mensual de bodega y oficinas Calz. Vallejo', 'Inmobiliaria Industrial Vallejo S.A.',
   32000, 5120, 37120, 'Transferencia SPEI', 'FAC-INM-8821', 'IIV980312K91', 'Andrea Morales',
   TRUE, 'e9c00001-0000-4000-8000-000000000001'),
  ('e9a00001-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'GST-2026-002', '2026-11-04',
   'Servicios', 'Gastos operativos', 'Operativo', 'Pagado', 'Fijo',
   'Operaciones y Logística', 'CC-200', 'Almacén Central Vallejo', '6003-001', 'Servicios públicos y energía eléctrica',
   'f2000001-0000-4000-8000-000000000001', 'BBVA México',
   'Suministro de energía eléctrica CFE Nave A y B', 'Comisión Federal de Electricidad',
   7450, 1192, 8642, 'Domiciliación bancaria', 'CFE-OCT-9901', 'CSS160330CP7', 'Andrea Morales',
   TRUE, 'e9c00001-0000-4000-8000-000000000002'),
  ('e9a00001-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'GST-2026-003', '2026-11-02',
   'Software y herramientas', 'Gastos administrativos', 'Administrativo', 'Pagado', 'Fijo',
   'Tecnología y Sistemas', 'CC-500', 'Sede Corporativa Reforma', '6004-001', 'Software, licencias y hosting en la nube',
   'f2000001-0000-4000-8000-000000000001', 'BBVA México',
   'Suscripción nube, hosting servidores y respaldos dedicados', 'Nube Digital / Cloud Services',
   6800, 1088, 7888, 'Tarjeta corporativa', 'INV-CLOUD-44', NULL, 'Andrea Morales',
   TRUE, 'e9c00001-0000-4000-8000-000000000003'),
  ('e9a00001-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', 'GST-2026-004', '2026-10-31',
   'Logística y fletes', 'Gastos operativos', 'Costo de venta', 'Pagado', 'Variable',
   'Operaciones y Logística', 'CC-200', 'Sucursal y Bodega Monterrey', '5001-001', 'Costo de ventas de mercancías',
   'f2000001-0000-4000-8000-000000000002', 'Banorte',
   'Flete consolidado y empaque directo de pedidos CDMX - Monterrey', 'Logística del Valle',
   14200, 2272, 16472, 'Transferencia SPEI', 'FLET-TRF-001', 'LDV140822M44', 'Andrea Morales',
   FALSE, NULL),
  ('e9a00001-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001', 'GST-2026-005', '2026-10-30',
   'Nómina y honorarios', 'Gastos administrativos', 'Administrativo', 'Pagado', 'Fijo',
   'Finanzas y Tesorería', 'CC-300', 'Sede Corporativa Reforma', '6002-001', 'Sueldos, nómina y honorarios asimilados',
   'f2000001-0000-4000-8000-000000000001', 'BBVA México',
   'Honorarios asesoría contable y dictamen fiscal mensual', 'Despacho Contable García & Asoc.',
   12000, 1920, 13920, 'Transferencia SPEI', 'HON-OCT-2026', 'DCG051109RT2', 'Andrea Morales',
   FALSE, NULL),
  ('e9a00001-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000001', 'GST-2026-006', '2026-10-29',
   'Comisiones e intereses', 'Gastos financieros', 'Financiero', 'Pagado', 'Variable',
   'Finanzas y Tesorería', 'CC-300', 'Sede Corporativa Reforma', '7001-001', 'Comisiones bancarias e intereses financieros',
   'f2000001-0000-4000-8000-000000000001', 'BBVA México',
   'Comisiones bancarias por dispersión SPEI, anualidad TPV y manejo de cuenta', 'BBVA México S.A.',
   2850, 456, 3306, 'Domiciliación bancaria', 'EDO-BBVA-1026', NULL, 'Gabriela Morales',
   FALSE, NULL),
  ('e9a00001-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000001', 'GST-2026-007', '2026-10-25',
   'Comisiones e intereses', 'Gastos financieros', 'Financiero', 'Pagado', 'Fijo',
   'Finanzas y Tesorería', 'CC-300', 'Sede Corporativa Reforma', '7001-001', 'Comisiones bancarias e intereses financieros',
   'f2000001-0000-4000-8000-000000000002', 'Banorte',
   'Intereses ordinarios devengados de línea de crédito revolvente capital de trabajo', 'Grupo Financiero Banorte',
   6400, 0, 6400, 'Domiciliación bancaria', 'INT-BNT-202610', NULL, 'Gabriela Morales',
   TRUE, 'e9c00001-0000-4000-8000-000000000004'),
  ('e9a00001-0000-4000-8000-000000000008', '00000000-0000-4000-8000-000000000001', 'GST-2026-008', '2026-11-06',
   'Impuestos y derechos', 'Gastos administrativos', 'Impuestos', 'Pendiente', 'Fijo',
   'Finanzas y Tesorería', 'CC-300', 'Sede Corporativa Reforma', '2005-001', 'Impuestos y retenciones por pagar',
   'f2000001-0000-4000-8000-000000000001', 'BBVA México',
   'Impuesto sobre nómina (3% CDMX) y derechos de funcionamiento mensual', 'Tesorería de la Ciudad de México',
   9400, 0, 9400, 'Transferencia SPEI', 'ISN-NOV-2026', NULL, 'Gabriela Morales',
   FALSE, NULL)
ON CONFLICT (organization_id, folio) DO NOTHING;

INSERT INTO sys_folio_sequences (organization_id, prefix, fiscal_year, current_value)
VALUES ('00000000-0000-4000-8000-000000000001', 'GST', 2026, 8)
ON CONFLICT (organization_id, prefix, fiscal_year) DO UPDATE
SET current_value = GREATEST(sys_folio_sequences.current_value, 8);

INSERT INTO sys_schema_migrations (filename)
VALUES ('014_gastos_completo.sql')
ON CONFLICT (filename) DO NOTHING;
