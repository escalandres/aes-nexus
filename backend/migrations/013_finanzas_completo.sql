-- ============================================================================
-- Migración 013: Módulo de Finanzas Completo
-- Cubre: Catálogo Contable (fin_chart_accounts), Cuentas Bancarias (fin_bank_accounts),
--        Cuentas por Cobrar (fin_receivables), Cuentas por Pagar (fin_payables),
--        Packs EBP (fin_bank_format_packs), Lotes Bancarios (fin_ebp_batches),
--        Transacciones de Tesorería (fin_payment_transactions),
--        Integridad Referencial Multi-Tenant, Índices, Vistas y Semillas
-- Compatible con PostgreSQL 16+ (Neon PostgreSQL & Docker PostgreSQL)
-- ============================================================================

-- 1. Catálogo de Cuentas Contables
CREATE TABLE IF NOT EXISTS fin_chart_accounts (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  code               VARCHAR(32) NOT NULL,
  name               VARCHAR(180) NOT NULL,
  type               VARCHAR(48) NOT NULL,
  nature             VARCHAR(20) NOT NULL,
  balance            NUMERIC(18,2) NOT NULL DEFAULT 0,
  description        TEXT NULL,
  status             VARCHAR(20) NOT NULL DEFAULT 'Activa',
  external_id        VARCHAR(120) NULL,
  external_source    VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at         TIMESTAMPTZ NULL,
  CONSTRAINT fin_chart_accounts_org_code_uq UNIQUE (organization_id, code),
  CONSTRAINT fin_chart_accounts_type_check CHECK (
    type IN (
      'Activo circulante',
      'Activo no circulante',
      'Pasivo a corto plazo',
      'Pasivo a largo plazo',
      'Capital contable',
      'Ingresos',
      'Costos',
      'Gastos de operación',
      'Gastos financieros',
      'Otros ingresos'
    )
  ),
  CONSTRAINT fin_chart_accounts_nature_check CHECK (nature IN ('Deudora', 'Acreedora')),
  CONSTRAINT fin_chart_accounts_status_check CHECK (status IN ('Activa', 'Inactiva')),
  CONSTRAINT fin_chart_accounts_code_fmt_check CHECK (code ~ '^[1-8][0-9]{3}(-[0-9]{1,4})?$')
);

CREATE INDEX IF NOT EXISTS idx_fin_chart_accounts_type_status
  ON fin_chart_accounts (organization_id, type, status)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_fin_chart_accounts_external_uq
  ON fin_chart_accounts (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 2. Cuentas Bancarias y Cajas Operativas
CREATE TABLE IF NOT EXISTS fin_bank_accounts (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  code               VARCHAR(30) NULL,
  bank_name          VARCHAR(140) NOT NULL,
  account_number     VARCHAR(60) NOT NULL,
  clabe              VARCHAR(24) NOT NULL DEFAULT 'N/A',
  balance            NUMERIC(18,2) NOT NULL DEFAULT 0,
  currency           VARCHAR(8) NOT NULL DEFAULT 'MXN',
  type               VARCHAR(40) NOT NULL DEFAULT 'Cheques / Operativa',
  chart_account_id   UUID NULL REFERENCES fin_chart_accounts(id) ON DELETE SET NULL,
  chart_account_code VARCHAR(32) NULL,
  bank_pack_values   JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_default         BOOLEAN NOT NULL DEFAULT FALSE,
  active             BOOLEAN NOT NULL DEFAULT TRUE,
  external_id        VARCHAR(120) NULL,
  external_source    VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at         TIMESTAMPTZ NULL,
  CONSTRAINT fin_bank_accounts_type_check CHECK (
    type IN ('Cheques / Operativa', 'Concentradora', 'Caja chica')
  ),
  CONSTRAINT fin_bank_accounts_currency_check CHECK (
    currency IN ('MXN', 'USD', 'EUR', 'VES', 'COP', 'BRL')
  )
);

CREATE INDEX IF NOT EXISTS idx_fin_bank_accounts_active_currency
  ON fin_bank_accounts (organization_id, active, currency)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_fin_bank_accounts_external_uq
  ON fin_bank_accounts (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- Conectar crm_payroll_runs.bank_account_id hacia fin_bank_accounts de forma segura
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_crm_payroll_runs_bank_account'
  ) THEN
    ALTER TABLE crm_payroll_runs
      ADD CONSTRAINT fk_crm_payroll_runs_bank_account
      FOREIGN KEY (bank_account_id) REFERENCES fin_bank_accounts(id) ON DELETE SET NULL;
  END IF;
END $$;

-- 3. Cuentas por Cobrar (CxC)
CREATE TABLE IF NOT EXISTS fin_receivables (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio              VARCHAR(40) NOT NULL,
  invoice_id         UUID NULL REFERENCES sal_invoices(id) ON DELETE SET NULL,
  order_id           UUID NULL REFERENCES sal_orders(id) ON DELETE SET NULL,
  order_folio        VARCHAR(40) NULL,
  client_id          UUID NULL REFERENCES crm_clients(id) ON DELETE SET NULL,
  client_company     VARCHAR(180) NOT NULL,
  client_name        VARCHAR(180) NOT NULL,
  client_rfc         VARCHAR(24) NULL,
  issue_date         DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date           DATE NOT NULL,
  subtotal           NUMERIC(18,2) NOT NULL,
  tax                NUMERIC(18,2) NOT NULL DEFAULT 0,
  total              NUMERIC(18,2) NOT NULL,
  paid_amount        NUMERIC(18,2) NOT NULL DEFAULT 0,
  balance            NUMERIC(18,2) NOT NULL,
  status             VARCHAR(24) NOT NULL DEFAULT 'Pendiente',
  currency           VARCHAR(8) NOT NULL DEFAULT 'MXN',
  exchange_rate      NUMERIC(18,6) NOT NULL DEFAULT 1,
  payment_method     VARCHAR(80) NOT NULL DEFAULT 'Transferencia SPEI',
  payment_terms      VARCHAR(60) NULL,
  cfdi_use           VARCHAR(60) NULL,
  billing_percentage NUMERIC(7,2) NULL,
  items              JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes              TEXT NULL,
  external_id        VARCHAR(120) NULL,
  external_source    VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at         TIMESTAMPTZ NULL,
  CONSTRAINT fin_receivables_org_folio_uq UNIQUE (organization_id, folio),
  CONSTRAINT fin_receivables_status_check CHECK (
    status IN ('Pendiente', 'Parcial', 'Pagada', 'Vencida', 'Cancelada')
  ),
  CONSTRAINT fin_receivables_amounts_check CHECK (
    subtotal >= 0 AND tax >= 0 AND total >= 0 AND paid_amount >= 0 AND balance >= 0 AND exchange_rate > 0
  )
);

CREATE INDEX IF NOT EXISTS idx_fin_receivables_status_due
  ON fin_receivables (organization_id, status, due_date)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_fin_receivables_external_uq
  ON fin_receivables (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 4. Cuentas por Pagar (CxP)
CREATE TABLE IF NOT EXISTS fin_payables (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id      UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio                VARCHAR(40) NOT NULL,
  bill_id              UUID NULL REFERENCES pur_supplier_bills(id) ON DELETE SET NULL,
  purchase_order_id    UUID NULL REFERENCES pur_orders(id) ON DELETE SET NULL,
  purchase_order_folio VARCHAR(40) NULL,
  supplier_id          UUID NULL REFERENCES crm_suppliers(id) ON DELETE SET NULL,
  supplier_company     VARCHAR(180) NOT NULL,
  supplier_contact     VARCHAR(180) NOT NULL DEFAULT '',
  issue_date           DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date             DATE NOT NULL,
  subtotal             NUMERIC(18,2) NOT NULL,
  tax                  NUMERIC(18,2) NOT NULL DEFAULT 0,
  total                NUMERIC(18,2) NOT NULL,
  paid_amount          NUMERIC(18,2) NOT NULL DEFAULT 0,
  balance              NUMERIC(18,2) NOT NULL,
  status               VARCHAR(24) NOT NULL DEFAULT 'Pendiente',
  currency             VARCHAR(8) NOT NULL DEFAULT 'MXN',
  exchange_rate        NUMERIC(18,6) NOT NULL DEFAULT 1,
  payment_method       VARCHAR(80) NOT NULL DEFAULT 'Transferencia SPEI',
  notes                TEXT NULL,
  external_id          VARCHAR(120) NULL,
  external_source      VARCHAR(80) NULL,
  external_synced_at   TIMESTAMPTZ NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at           TIMESTAMPTZ NULL,
  CONSTRAINT fin_payables_org_folio_uq UNIQUE (organization_id, folio),
  CONSTRAINT fin_payables_status_check CHECK (
    status IN ('Pendiente', 'Parcial', 'Pagada', 'Vencida', 'Cancelada')
  ),
  CONSTRAINT fin_payables_amounts_check CHECK (
    subtotal >= 0 AND tax >= 0 AND total >= 0 AND paid_amount >= 0 AND balance >= 0 AND exchange_rate > 0
  )
);

CREATE INDEX IF NOT EXISTS idx_fin_payables_status_due
  ON fin_payables (organization_id, status, due_date)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_fin_payables_external_uq
  ON fin_payables (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 5. Packs de Formatos Bancarios EBP
CREATE TABLE IF NOT EXISTS fin_bank_format_packs (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id         UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  pack_code               VARCHAR(80) NOT NULL,
  version                 VARCHAR(32) NOT NULL DEFAULT '1.0.0',
  name                    VARCHAR(180) NOT NULL,
  bank_name               VARCHAR(120) NOT NULL,
  country                 VARCHAR(20) NOT NULL DEFAULT 'MX',
  operation_type          VARCHAR(24) NOT NULL DEFAULT 'both',
  channel                 VARCHAR(24) NOT NULL DEFAULT 'mixed',
  description             TEXT NOT NULL DEFAULT '',
  company_bank_schema     JSONB NOT NULL DEFAULT '[]'::jsonb,
  beneficiary_bank_schema JSONB NOT NULL DEFAULT '[]'::jsonb,
  embedded_catalogs       JSONB NOT NULL DEFAULT '{}'::jsonb,
  template_body           TEXT NOT NULL,
  encoding                VARCHAR(24) NOT NULL DEFAULT 'UTF-8',
  output_extension        VARCHAR(12) NOT NULL DEFAULT '.txt',
  line_ending             VARCHAR(8) NOT NULL DEFAULT 'CRLF',
  filename_pattern        VARCHAR(200) NOT NULL DEFAULT '{{batch.folio}}.txt',
  supported_currencies    JSONB NOT NULL DEFAULT '["MXN"]'::jsonb,
  license_tier            VARCHAR(20) NOT NULL DEFAULT 'included',
  promo_badge             VARCHAR(80) NULL,
  price_label             VARCHAR(80) NOT NULL DEFAULT 'Incluido',
  installed               BOOLEAN NOT NULL DEFAULT FALSE,
  license_active          BOOLEAN NOT NULL DEFAULT TRUE,
  changelog               TEXT NULL,
  is_custom_pack          BOOLEAN NOT NULL DEFAULT FALSE,
  external_id             VARCHAR(120) NULL,
  external_source         VARCHAR(80) NULL,
  external_synced_at      TIMESTAMPTZ NULL,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at              TIMESTAMPTZ NULL,
  CONSTRAINT fin_ebp_packs_org_code_uq UNIQUE (organization_id, pack_code),
  CONSTRAINT fin_ebp_packs_op_type_check CHECK (operation_type IN ('payroll', 'vendor_payment', 'both')),
  CONSTRAINT fin_ebp_packs_channel_check CHECK (channel IN ('same_bank', 'interbank_spei', 'mixed')),
  CONSTRAINT fin_ebp_packs_license_tier_check CHECK (license_tier IN ('included', 'promo', 'paid'))
);

CREATE INDEX IF NOT EXISTS idx_fin_ebp_packs_installed
  ON fin_bank_format_packs (organization_id, installed, operation_type)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_fin_ebp_packs_external_uq
  ON fin_bank_format_packs (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 6. Lotes de Pagos Bancarios EBP
CREATE TABLE IF NOT EXISTS fin_ebp_batches (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio              VARCHAR(40) NOT NULL,
  batch_type         VARCHAR(24) NOT NULL,
  aggregation_mode   VARCHAR(24) NULL,
  pack_id            UUID NULL REFERENCES fin_bank_format_packs(id) ON DELETE SET NULL,
  pack_code          VARCHAR(80) NULL,
  pack_name          VARCHAR(180) NOT NULL,
  pack_version       VARCHAR(32) NOT NULL DEFAULT '1.0.0',
  bank_account_id    UUID NOT NULL REFERENCES fin_bank_accounts(id) ON DELETE RESTRICT,
  bank_account_name  VARCHAR(180) NOT NULL,
  currency           VARCHAR(8) NOT NULL DEFAULT 'MXN',
  source_ref_id      VARCHAR(80) NULL,
  source_folio       VARCHAR(120) NOT NULL DEFAULT '',
  execution_date     DATE NOT NULL,
  operations_count   INT NOT NULL DEFAULT 0,
  total_amount       NUMERIC(18,2) NOT NULL DEFAULT 0,
  status             VARCHAR(32) NOT NULL DEFAULT 'Archivo generado',
  generated_filename VARCHAR(240) NOT NULL,
  generated_content  TEXT NOT NULL DEFAULT '',
  encoding           VARCHAR(24) NOT NULL DEFAULT 'UTF-8',
  lines              JSONB NOT NULL DEFAULT '[]'::jsonb,
  applied_at         TIMESTAMPTZ NULL,
  external_id        VARCHAR(120) NULL,
  external_source    VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at         TIMESTAMPTZ NULL,
  CONSTRAINT fin_ebp_batches_org_folio_uq UNIQUE (organization_id, folio),
  CONSTRAINT fin_ebp_batches_type_check CHECK (batch_type IN ('Nómina', 'Proveedores')),
  CONSTRAINT fin_ebp_batches_status_check CHECK (
    status IN ('Validado', 'Archivo generado', 'Aplicado en banco', 'Rechazado')
  ),
  CONSTRAINT fin_ebp_batches_totals_check CHECK (operations_count >= 0 AND total_amount >= 0)
);

CREATE INDEX IF NOT EXISTS idx_fin_ebp_batches_status_date
  ON fin_ebp_batches (organization_id, status, execution_date DESC)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_fin_ebp_batches_external_uq
  ON fin_ebp_batches (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 7. Bitácora de Transacciones de Tesorería (Cobros, Pagos y Movimientos Bancarios)
CREATE TABLE IF NOT EXISTS fin_payment_transactions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio              VARCHAR(40) NOT NULL,
  transaction_date   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  type               VARCHAR(40) NOT NULL,
  entity_name        VARCHAR(180) NOT NULL,
  reference          VARCHAR(300) NOT NULL,
  amount             NUMERIC(18,2) NOT NULL,
  currency           VARCHAR(8) NOT NULL DEFAULT 'MXN',
  method             VARCHAR(80) NOT NULL,
  bank_account_id    UUID NULL REFERENCES fin_bank_accounts(id) ON DELETE SET NULL,
  account_name       VARCHAR(180) NOT NULL,
  receivable_id      UUID NULL REFERENCES fin_receivables(id) ON DELETE SET NULL,
  payable_id         UUID NULL REFERENCES fin_payables(id) ON DELETE SET NULL,
  ebp_batch_id       UUID NULL REFERENCES fin_ebp_batches(id) ON DELETE SET NULL,
  notes              TEXT NULL,
  actor_name         VARCHAR(150) NOT NULL DEFAULT 'Sistema',
  external_id        VARCHAR(120) NULL,
  external_source    VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at         TIMESTAMPTZ NULL,
  CONSTRAINT fin_payment_txns_org_folio_uq UNIQUE (organization_id, folio),
  CONSTRAINT fin_payment_txns_type_check CHECK (
    type IN ('Cobro de cliente', 'Pago a proveedor', 'Gasto operativo', 'Transferencia', 'Ajuste')
  )
);

CREATE INDEX IF NOT EXISTS idx_fin_payment_txns_type_date
  ON fin_payment_transactions (organization_id, type, transaction_date DESC)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_fin_payment_txns_external_uq
  ON fin_payment_transactions (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 8. Triggers de Integridad Referencial Multi-Tenant
CREATE OR REPLACE FUNCTION fn_fin_validate_bank_account_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  IF NEW.chart_account_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM fin_chart_accounts WHERE id = NEW.chart_account_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la cuenta contable % no pertenece a la organización.', NEW.chart_account_id
        USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_fin_bank_account_tenant ON fin_bank_accounts;
CREATE TRIGGER trg_fin_bank_account_tenant
  BEFORE INSERT OR UPDATE OF organization_id, chart_account_id
  ON fin_bank_accounts
  FOR EACH ROW
  EXECUTE FUNCTION fn_fin_validate_bank_account_tenant();

CREATE OR REPLACE FUNCTION fn_fin_validate_receivable_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  IF NEW.client_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM crm_clients WHERE id = NEW.client_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el cliente % no pertenece a la organización.', NEW.client_id USING ERRCODE = '23503';
    END IF;
  END IF;
  IF NEW.order_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM sal_orders WHERE id = NEW.order_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el pedido % no pertenece a la organización.', NEW.order_id USING ERRCODE = '23503';
    END IF;
  END IF;
  IF NEW.invoice_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM sal_invoices WHERE id = NEW.invoice_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la factura % no pertenece a la organización.', NEW.invoice_id USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_fin_receivable_tenant ON fin_receivables;
CREATE TRIGGER trg_fin_receivable_tenant
  BEFORE INSERT OR UPDATE OF organization_id, client_id, order_id, invoice_id
  ON fin_receivables
  FOR EACH ROW
  EXECUTE FUNCTION fn_fin_validate_receivable_tenant();

CREATE OR REPLACE FUNCTION fn_fin_validate_payable_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  IF NEW.supplier_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM crm_suppliers WHERE id = NEW.supplier_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el proveedor % no pertenece a la organización.', NEW.supplier_id USING ERRCODE = '23503';
    END IF;
  END IF;
  IF NEW.purchase_order_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM pur_orders WHERE id = NEW.purchase_order_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la OC % no pertenece a la organización.', NEW.purchase_order_id USING ERRCODE = '23503';
    END IF;
  END IF;
  IF NEW.bill_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM pur_supplier_bills WHERE id = NEW.bill_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la factura proveedor % no pertenece a la organización.', NEW.bill_id USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_fin_payable_tenant ON fin_payables;
CREATE TRIGGER trg_fin_payable_tenant
  BEFORE INSERT OR UPDATE OF organization_id, supplier_id, purchase_order_id, bill_id
  ON fin_payables
  FOR EACH ROW
  EXECUTE FUNCTION fn_fin_validate_payable_tenant();

CREATE OR REPLACE FUNCTION fn_fin_validate_ebp_batch_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  SELECT organization_id INTO ref_org FROM fin_bank_accounts WHERE id = NEW.bank_account_id AND deleted_at IS NULL;
  IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Violación multi-tenant: la cuenta bancaria % no pertenece a la organización.', NEW.bank_account_id USING ERRCODE = '23503';
  END IF;
  IF NEW.pack_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM fin_bank_format_packs WHERE id = NEW.pack_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el pack EBP % no pertenece a la organización.', NEW.pack_id USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_fin_ebp_batch_tenant ON fin_ebp_batches;
CREATE TRIGGER trg_fin_ebp_batch_tenant
  BEFORE INSERT OR UPDATE OF organization_id, bank_account_id, pack_id
  ON fin_ebp_batches
  FOR EACH ROW
  EXECUTE FUNCTION fn_fin_validate_ebp_batch_tenant();

CREATE OR REPLACE FUNCTION fn_fin_validate_transaction_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  IF NEW.bank_account_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM fin_bank_accounts WHERE id = NEW.bank_account_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la cuenta bancaria % no pertenece a la organización.', NEW.bank_account_id USING ERRCODE = '23503';
    END IF;
  END IF;
  IF NEW.receivable_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM fin_receivables WHERE id = NEW.receivable_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la CxC % no pertenece a la organización.', NEW.receivable_id USING ERRCODE = '23503';
    END IF;
  END IF;
  IF NEW.payable_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM fin_payables WHERE id = NEW.payable_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la CxP % no pertenece a la organización.', NEW.payable_id USING ERRCODE = '23503';
    END IF;
  END IF;
  IF NEW.ebp_batch_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM fin_ebp_batches WHERE id = NEW.ebp_batch_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el lote EBP % no pertenece a la organización.', NEW.ebp_batch_id USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_fin_transaction_tenant ON fin_payment_transactions;
CREATE TRIGGER trg_fin_transaction_tenant
  BEFORE INSERT OR UPDATE OF organization_id, bank_account_id, receivable_id, payable_id, ebp_batch_id
  ON fin_payment_transactions
  FOR EACH ROW
  EXECUTE FUNCTION fn_fin_validate_transaction_tenant();

-- 9. Triggers updated_at Automáticos
DROP TRIGGER IF EXISTS trg_fin_chart_accounts_touch ON fin_chart_accounts;
CREATE TRIGGER trg_fin_chart_accounts_touch
  BEFORE UPDATE ON fin_chart_accounts
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_fin_bank_accounts_touch ON fin_bank_accounts;
CREATE TRIGGER trg_fin_bank_accounts_touch
  BEFORE UPDATE ON fin_bank_accounts
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_fin_receivables_touch ON fin_receivables;
CREATE TRIGGER trg_fin_receivables_touch
  BEFORE UPDATE ON fin_receivables
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_fin_payables_touch ON fin_payables;
CREATE TRIGGER trg_fin_payables_touch
  BEFORE UPDATE ON fin_payables
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_fin_ebp_packs_touch ON fin_bank_format_packs;
CREATE TRIGGER trg_fin_ebp_packs_touch
  BEFORE UPDATE ON fin_bank_format_packs
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_fin_ebp_batches_touch ON fin_ebp_batches;
CREATE TRIGGER trg_fin_ebp_batches_touch
  BEFORE UPDATE ON fin_ebp_batches
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_fin_payment_txns_touch ON fin_payment_transactions;
CREATE TRIGGER trg_fin_payment_txns_touch
  BEFORE UPDATE ON fin_payment_transactions
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

-- 10. Vista Ejecutiva de Finanzas y Tesorería
CREATE OR REPLACE VIEW vw_finance_summary AS
SELECT
  o.id AS organization_id,
  COALESCE((
    SELECT SUM(b.balance) FROM fin_bank_accounts b
    WHERE b.organization_id = o.id AND b.deleted_at IS NULL AND b.active = TRUE
  ), 0) AS total_cash_balance,
  COALESCE((
    SELECT SUM(r.balance) FROM fin_receivables r
    WHERE r.organization_id = o.id AND r.deleted_at IS NULL AND r.status <> 'Cancelada'
  ), 0) AS total_receivable_balance,
  COALESCE((
    SELECT SUM(r.balance) FROM fin_receivables r
    WHERE r.organization_id = o.id AND r.deleted_at IS NULL AND r.status = 'Vencida'
  ), 0) AS overdue_receivable_balance,
  COALESCE((
    SELECT SUM(p.balance) FROM fin_payables p
    WHERE p.organization_id = o.id AND p.deleted_at IS NULL AND p.status <> 'Cancelada'
  ), 0) AS total_payable_balance,
  COALESCE((
    SELECT SUM(p.balance) FROM fin_payables p
    WHERE p.organization_id = o.id AND p.deleted_at IS NULL AND p.status = 'Vencida'
  ), 0) AS overdue_payable_balance,
  COALESCE((
    SELECT SUM(eb.total_amount) FROM fin_ebp_batches eb
    WHERE eb.organization_id = o.id AND eb.deleted_at IS NULL AND eb.status = 'Aplicado en banco'
  ), 0) AS total_ebp_applied
FROM core_organizations o
WHERE o.deleted_at IS NULL;

-- 11. Semillas Idempotentes de Finanzas (Organización Demo)
DO $$
DECLARE
  org_id UUID := '00000000-0000-4000-8000-000000000001';
  acc_caja UUID := 'f1000001-0000-4000-8000-000000000001';
  acc_bbva UUID := 'f1000001-0000-4000-8000-000000000002';
  acc_banorte UUID := 'f1000001-0000-4000-8000-000000000003';
  bank_bbva UUID := 'f2000001-0000-4000-8000-000000000001';
  bank_banorte UUID := 'f2000001-0000-4000-8000-000000000002';
  bank_caja UUID := 'f2000001-0000-4000-8000-000000000003';
  pack_bbva UUID := 'f5000001-0000-4000-8000-000000000001';
  pack_banorte UUID := 'f5000001-0000-4000-8000-000000000002';
BEGIN
  IF EXISTS (SELECT 1 FROM core_organizations WHERE id = org_id AND deleted_at IS NULL) THEN
    INSERT INTO fin_chart_accounts (id, organization_id, code, name, type, nature, balance, description, status)
    VALUES
      (acc_caja, org_id, '1001-001', 'Caja general y fondos fijos', 'Activo circulante', 'Deudora', 19300, 'Efectivo disponible en caja chica para gastos menores de almacén.', 'Activa'),
      (acc_bbva, org_id, '1002-001', 'BBVA México · Cuenta operativa', 'Activo circulante', 'Deudora', 512400, 'Cuenta de cheques principal para dispersión de pagos y nómina.', 'Activa'),
      (acc_banorte, org_id, '1002-002', 'Banorte · Cuenta concentradora', 'Activo circulante', 'Deudora', 310800, 'Recepción de pagos SPEI y liquidaciones con tarjeta de clientes.', 'Activa'),
      ('f1000001-0000-4000-8000-000000000004', org_id, '1005-001', 'Clientes nacionales por cobrar', 'Activo circulante', 'Deudora', 131565, 'Cuentas por cobrar derivadas de facturas comerciales emitidas.', 'Activa'),
      ('f1000001-0000-4000-8000-000000000005', org_id, '1150-001', 'Inventario de mercancías en almacén', 'Activo circulante', 'Deudora', 325180, 'Valuación al costo de productos almacenados.', 'Activa'),
      ('f1000001-0000-4000-8000-000000000006', org_id, '2001-001', 'Proveedores nacionales por pagar', 'Pasivo a corto plazo', 'Acreedora', 246956, 'Obligaciones contraídas por adquisición de inventario e insumos.', 'Activa'),
      ('f1000001-0000-4000-8000-000000000007', org_id, '2005-001', 'Impuestos y retenciones por pagar', 'Pasivo a corto plazo', 'Acreedora', 38420, 'IVA trasladado cobrado y retenciones fiscales.', 'Activa'),
      ('f1000001-0000-4000-8000-000000000008', org_id, '3001-001', 'Capital social aportado', 'Capital contable', 'Acreedora', 1013869, 'Aportaciones de socios formalizadas en acta constitutiva.', 'Activa'),
      ('f1000001-0000-4000-8000-000000000009', org_id, '4001-001', 'Ingresos por venta de productos', 'Ingresos', 'Acreedora', 784500, 'Ventas brutas facturadas en catálogo.', 'Activa'),
      ('f1000001-0000-4000-8000-000000000010', org_id, '5001-001', 'Costo de ventas de mercancías', 'Costos', 'Deudora', 412000, 'Costo directo de adquisición de productos vendidos.', 'Activa'),
      ('f1000001-0000-4000-8000-000000000011', org_id, '6002-001', 'Sueldos, nómina y honorarios asimilados', 'Gastos de operación', 'Deudora', 115000, 'Retribución de equipo de operaciones, ventas y administración.', 'Activa'),
      ('f1000001-0000-4000-8000-000000000012', org_id, '7001-001', 'Comisiones bancarias e intereses financieros', 'Gastos financieros', 'Deudora', 9706, 'Comisiones SPEI e intereses bancarios.', 'Activa')
    ON CONFLICT (organization_id, code) DO NOTHING;

    INSERT INTO fin_bank_accounts (id, organization_id, code, bank_name, account_number, clabe, balance, currency, type, chart_account_id, chart_account_code, bank_pack_values, is_default, active)
    VALUES
      (
        bank_bbva, org_id, 'BNK-001', 'BBVA México', '**** 4920', '012180004920192848', 512400, 'MXN', 'Cheques / Operativa',
        acc_bbva, '1002-001', '{"pack_bbva_netcash_nomina":{"emisoraCode":"00048219","contractNumber":"98210455","serviceType":"NOM"}}'::jsonb,
        TRUE, TRUE
      ),
      (
        bank_banorte, org_id, 'BNK-002', 'Banorte', '**** 8812', '072180008812049181', 310800, 'MXN', 'Concentradora',
        acc_banorte, '1002-002', '{"pack_banorte_bem_pagos":{"companyId":"008812","originAccount11":"0881204918"}}'::jsonb,
        FALSE, TRUE
      ),
      (
        bank_caja, org_id, 'BNK-003', 'Caja Operativa Vallejo', 'Efectivo', 'N/A', 19300, 'MXN', 'Caja chica',
        acc_caja, '1001-001', '{}'::jsonb,
        FALSE, TRUE
      )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO fin_receivables (id, organization_id, folio, order_folio, client_company, client_name, client_rfc, issue_date, due_date, subtotal, tax, total, paid_amount, balance, status, currency, payment_method)
    VALUES
      ('f3000001-0000-4000-8000-000000000001', org_id, 'FAC-2026-001', 'PED-2026-001', 'Estudio Nómada', 'Sofía Ramírez', 'ENO190412TK8', '2026-11-01', '2026-11-16', 51870, 8299, 60169, 0, 60169, 'Pendiente', 'MXN', 'Transferencia SPEI'),
      ('f3000001-0000-4000-8000-000000000002', org_id, 'FAC-2026-002', 'PED-2026-002', 'Casa Oliva', 'Valentina Ruiz', 'COL180905M12', '2026-10-26', '2026-11-10', 48600, 7776, 56376, 25000, 31376, 'Parcial', 'MXN', 'Transferencia SPEI'),
      ('f3000001-0000-4000-8000-000000000003', org_id, 'FAC-2026-003', 'PED-2026-003', 'Lumen Studio', 'Mateo Cruz', 'LST210314R77', '2026-10-15', '2026-10-30', 34500, 5520, 40020, 0, 40020, 'Vencida', 'MXN', 'Transferencia SPEI')
    ON CONFLICT (organization_id, folio) DO NOTHING;

    INSERT INTO fin_payables (id, organization_id, folio, purchase_order_folio, supplier_company, supplier_contact, issue_date, due_date, subtotal, tax, total, paid_amount, balance, status, currency, payment_method)
    VALUES
      ('f4000001-0000-4000-8000-000000000001', org_id, 'CXP-2026-001', 'OC-2026-001', 'Atlas Comercial', 'contacto@atlascomercial.mx', '2026-10-28', '2026-11-12', 172800, 27648, 200448, 100000, 100448, 'Parcial', 'MXN', 'Transferencia SPEI'),
      ('f4000001-0000-4000-8000-000000000002', org_id, 'CXP-2026-002', 'OC-2026-002', 'Atlas Comercial', 'contacto@atlascomercial.mx', '2026-11-04', '2026-11-19', 113800, 18208, 132008, 0, 132008, 'Pendiente', 'MXN', 'Transferencia SPEI'),
      ('f4000001-0000-4000-8000-000000000003', org_id, 'CXP-2026-003', 'FAC-LOG-992', 'Logística del Valle', 'operaciones@logisticavalle.mx', '2026-10-20', '2026-11-04', 12500, 2000, 14500, 0, 14500, 'Vencida', 'MXN', 'Transferencia SPEI')
    ON CONFLICT (organization_id, folio) DO NOTHING;

    INSERT INTO fin_bank_format_packs (id, organization_id, pack_code, version, name, bank_name, country, operation_type, channel, description, template_body, encoding, output_extension, line_ending, filename_pattern, supported_currencies, license_tier, price_label, installed, license_active)
    VALUES
      (pack_bbva, org_id, 'BBVA-NETCASH-NOMINA-TXT', '2.4.0', 'BBVA Net Cash · Dispersión de Nómina', 'BBVA México', 'MX', 'payroll', 'same_bank', 'Layout oficial BBVA Net Cash para abono de nómina en cuentas propias.', '01{{padLeft(bankAccount.custom.emisoraCode,8,"0")}}{{padLeft(bankAccount.custom.contractNumber,10,"0")}}', 'ISO-8859-1', '.txt', 'CRLF', 'BBVA_NOM_{{dateFmt(batch.executionDate,"yyyyMMdd")}}.txt', '["MXN"]'::jsonb, 'included', 'Incluido', TRUE, TRUE),
      (pack_banorte, org_id, 'BANORTE-BEM-PAGOS-PROVEEDORES', '3.1.2', 'Banorte BEM · Pagos a Proveedores e Interbancarios', 'Banorte', 'MX', 'vendor_payment', 'mixed', 'Layout Banorte Empresa para dispersión a proveedores mismo banco y SPEI.', 'H01|{{padLeft(bankAccount.custom.companyId,8,"0")}}|{{dateFmt(batch.executionDate,"yyyyMMdd")}}', 'UTF-8', '.txt', 'CRLF', 'BANORTE_PROV_{{dateFmt(batch.executionDate,"yyyyMMdd")}}.txt', '["MXN","USD"]'::jsonb, 'included', 'Incluido', TRUE, TRUE)
    ON CONFLICT (organization_id, pack_code) DO NOTHING;

    INSERT INTO fin_ebp_batches (id, organization_id, folio, batch_type, pack_id, pack_code, pack_name, pack_version, bank_account_id, bank_account_name, currency, source_folio, execution_date, operations_count, total_amount, status, generated_filename, generated_content, encoding, applied_at)
    VALUES
      ('f6000001-0000-4000-8000-000000000001', org_id, 'EBP-2026-0001', 'Nómina', pack_bbva, 'BBVA-NETCASH-NOMINA-TXT', 'BBVA Net Cash · Dispersión de Nómina', '2.4.0', bank_bbva, 'BBVA México (**** 4920)', 'MXN', 'NOM-2026-Q21', '2026-11-15', 5, 98420, 'Aplicado en banco', 'BBVA_NOM_20261115_0001.txt', '01000482190098210455NOM202611150001', 'ISO-8859-1', '2026-11-15T10:15:00Z')
    ON CONFLICT (organization_id, folio) DO NOTHING;

    INSERT INTO fin_payment_transactions (id, organization_id, folio, transaction_date, type, entity_name, reference, amount, currency, method, bank_account_id, account_name, payable_id)
    VALUES
      ('f7000001-0000-4000-8000-000000000001', org_id, 'PAG-2026-001', '2026-11-06T12:00:00Z', 'Pago a proveedor', 'Atlas Comercial', 'SPEI-884920 · Anticipo OC-2026-001', 100000, 'MXN', 'Transferencia SPEI', bank_bbva, 'BBVA México', 'f4000001-0000-4000-8000-000000000001'),
      ('f7000001-0000-4000-8000-000000000002', org_id, 'PAG-2026-002', '2026-11-02T16:30:00Z', 'Cobro de cliente', 'Casa Oliva', 'SPEI-772104 · Anticipo FAC-2026-002', 25000, 'MXN', 'Transferencia SPEI', bank_bbva, 'BBVA México', NULL)
    ON CONFLICT (organization_id, folio) DO NOTHING;
  END IF;
END $$;
