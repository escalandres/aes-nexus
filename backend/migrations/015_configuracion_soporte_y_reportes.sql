-- ============================================================================
-- Migración 015: Configuración Global, Umbrales de Stock, Integraciones,
--                Soporte / Tickets y Vistas Analíticas para Reportes
-- Compatible con PostgreSQL 16+ (Neon PostgreSQL & Docker PostgreSQL)
-- ============================================================================

-- 1. Configuración Integral por Organización
CREATE TABLE IF NOT EXISTS cfg_workspace_settings (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  general_settings      JSONB NOT NULL DEFAULT '{}'::jsonb,
  organization_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  locale_settings       JSONB NOT NULL DEFAULT '{}'::jsonb,
  security_settings     JSONB NOT NULL DEFAULT '{}'::jsonb,
  appearance_settings   JSONB NOT NULL DEFAULT '{}'::jsonb,
  notification_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  plan_settings         JSONB NOT NULL DEFAULT '{}'::jsonb,
  margin_alert_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  default_new_user_role VARCHAR(80) NOT NULL DEFAULT 'Operaciones',
  external_id           VARCHAR(120) NULL,
  external_source       VARCHAR(80) NULL,
  external_synced_at    TIMESTAMPTZ NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at            TIMESTAMPTZ NULL,
  CONSTRAINT cfg_workspace_settings_org_uq UNIQUE (organization_id)
);

-- 2. Reglas de Umbrales de Stock por Categoría
CREATE TABLE IF NOT EXISTS cfg_category_stock_thresholds (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  category           VARCHAR(120) NOT NULL,
  min_stock          INTEGER NOT NULL DEFAULT 0,
  enabled            BOOLEAN NOT NULL DEFAULT TRUE,
  mode               VARCHAR(24) NOT NULL DEFAULT 'inherit_default',
  notes              TEXT NULL,
  is_custom          BOOLEAN NOT NULL DEFAULT FALSE,
  external_id        VARCHAR(120) NULL,
  external_source    VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at         TIMESTAMPTZ NULL,
  CONSTRAINT cfg_cat_thresholds_mode_check CHECK (mode IN ('inherit_default', 'override_sku')),
  CONSTRAINT cfg_cat_thresholds_min_check CHECK (min_stock >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cfg_cat_thresholds_org_cat_uq
  ON cfg_category_stock_thresholds (organization_id, LOWER(category))
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_cfg_cat_thresholds_external_uq
  ON cfg_category_stock_thresholds (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 3. Integraciones Comerciales / Conectores Salientes
CREATE TABLE IF NOT EXISTS cfg_commercial_integrations (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  marketplace_id     VARCHAR(80) NOT NULL,
  name               VARCHAR(160) NOT NULL,
  vendor             VARCHAR(160) NOT NULL,
  category           VARCHAR(60) NOT NULL,
  description        TEXT NOT NULL DEFAULT '',
  enabled            BOOLEAN NOT NULL DEFAULT TRUE,
  environment        VARCHAR(20) NOT NULL DEFAULT 'production',
  sync_interval      VARCHAR(16) NOT NULL DEFAULT '15m',
  endpoint_label     VARCHAR(120) NOT NULL DEFAULT 'Endpoint API',
  endpoint_url       TEXT NOT NULL,
  api_key_label      VARCHAR(120) NOT NULL DEFAULT 'API Key',
  api_key_encrypted  TEXT NOT NULL DEFAULT '',
  api_secret_label   VARCHAR(120) NOT NULL DEFAULT 'API Secret',
  api_secret_hash    TEXT NOT NULL DEFAULT '',
  secret_mask        VARCHAR(40) NOT NULL DEFAULT '••••••••',
  data_synced_label  VARCHAR(200) NOT NULL DEFAULT '',
  last_sync_at       TIMESTAMPTZ NULL,
  last_sync_status   VARCHAR(16) NOT NULL DEFAULT 'idle',
  recent_logs        JSONB NOT NULL DEFAULT '[]'::jsonb,
  external_id        VARCHAR(120) NULL,
  external_source    VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at         TIMESTAMPTZ NULL,
  CONSTRAINT cfg_comm_int_env_check CHECK (environment IN ('production', 'sandbox')),
  CONSTRAINT cfg_comm_int_interval_check CHECK (sync_interval IN ('5m', '15m', '30m', '1h', '6h', '24h', 'manual')),
  CONSTRAINT cfg_comm_int_status_check CHECK (last_sync_status IN ('idle', 'success', 'error'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cfg_comm_int_org_mkt_uq
  ON cfg_commercial_integrations (organization_id, marketplace_id)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_cfg_comm_int_external_uq
  ON cfg_commercial_integrations (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 4. Mesa de Soporte y Tickets
CREATE TABLE IF NOT EXISTS sup_tickets (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  code               VARCHAR(32) NOT NULL,
  subject            VARCHAR(220) NOT NULL,
  module_name        VARCHAR(120) NOT NULL,
  priority           VARCHAR(16) NOT NULL DEFAULT 'Media',
  status             VARCHAR(24) NOT NULL DEFAULT 'Abierto',
  requester_name     VARCHAR(160) NOT NULL,
  requester_user_id  UUID NULL REFERENCES core_users(id) ON DELETE SET NULL,
  description        TEXT NOT NULL,
  notes              JSONB NOT NULL DEFAULT '[]'::jsonb,
  external_id        VARCHAR(120) NULL,
  external_source    VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at         TIMESTAMPTZ NULL,
  CONSTRAINT sup_tickets_org_code_uq UNIQUE (organization_id, code),
  CONSTRAINT sup_tickets_priority_check CHECK (priority IN ('Baja', 'Media', 'Alta')),
  CONSTRAINT sup_tickets_status_check CHECK (status IN ('Abierto', 'En revisión', 'Resuelto'))
);

CREATE INDEX IF NOT EXISTS idx_sup_tickets_status_priority
  ON sup_tickets (organization_id, status, priority, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_sup_tickets_external_uq
  ON sup_tickets (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- Triggers updated_at
DROP TRIGGER IF EXISTS trg_cfg_workspace_settings_touch ON cfg_workspace_settings;
CREATE TRIGGER trg_cfg_workspace_settings_touch
  BEFORE UPDATE ON cfg_workspace_settings
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_cfg_cat_thresholds_touch ON cfg_category_stock_thresholds;
CREATE TRIGGER trg_cfg_cat_thresholds_touch
  BEFORE UPDATE ON cfg_category_stock_thresholds
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_cfg_comm_int_touch ON cfg_commercial_integrations;
CREATE TRIGGER trg_cfg_comm_int_touch
  BEFORE UPDATE ON cfg_commercial_integrations
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_sup_tickets_touch ON sup_tickets;
CREATE TRIGGER trg_sup_tickets_touch
  BEFORE UPDATE ON sup_tickets
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

-- 5. Vistas Analíticas Consolidadas para Reportes
CREATE OR REPLACE VIEW vw_income_statement_summary AS
SELECT
  o.id AS organization_id,
  COALESCE((SELECT SUM(i.subtotal) FROM sal_invoices i WHERE i.organization_id = o.id AND i.deleted_at IS NULL AND i.status <> 'Cancelada'), 0) AS invoiced_subtotal,
  COALESCE((SELECT SUM(r.subtotal) FROM sal_customer_returns r WHERE r.organization_id = o.id AND r.deleted_at IS NULL AND r.status = 'Nota de crédito emitida'), 0) AS returns_subtotal,
  COALESCE((SELECT SUM(e.amount) FROM exp_expenses e WHERE e.organization_id = o.id AND e.deleted_at IS NULL AND e.status <> 'Cancelado' AND e.expense_nature = 'Costo de venta'), 0) AS direct_cogs_expenses,
  COALESCE((SELECT SUM(e.amount) FROM exp_expenses e WHERE e.organization_id = o.id AND e.deleted_at IS NULL AND e.status <> 'Cancelado' AND e.expense_nature IN ('Administrativo', 'Operativo')), 0) AS operating_expenses,
  COALESCE((SELECT SUM(p.total_net) FROM crm_payroll_runs p WHERE p.organization_id = o.id AND p.deleted_at IS NULL AND p.status <> 'Borrador'), 0) AS payroll_net_total,
  COALESCE((SELECT SUM(e.amount) FROM exp_expenses e WHERE e.organization_id = o.id AND e.deleted_at IS NULL AND e.status <> 'Cancelado' AND e.expense_nature = 'Financiero'), 0) AS financial_expenses,
  COALESCE((SELECT SUM(e.amount) FROM exp_expenses e WHERE e.organization_id = o.id AND e.deleted_at IS NULL AND e.status <> 'Cancelado' AND e.expense_nature = 'Impuestos'), 0) AS tax_expenses
FROM core_organizations o
WHERE o.deleted_at IS NULL;

CREATE OR REPLACE VIEW vw_executive_kpis AS
SELECT
  o.id AS organization_id,
  COALESCE((SELECT SUM(b.balance) FROM fin_bank_accounts b WHERE b.organization_id = o.id AND b.deleted_at IS NULL AND b.active = TRUE), 0) AS cash_total,
  COALESCE((SELECT SUM(r.balance) FROM fin_receivables r WHERE r.organization_id = o.id AND r.deleted_at IS NULL AND r.status IN ('Pendiente', 'Parcial', 'Vencida')), 0) AS receivables_open_balance,
  COALESCE((SELECT SUM(p.balance) FROM fin_payables p WHERE p.organization_id = o.id AND p.deleted_at IS NULL AND p.status IN ('Pendiente', 'Parcial', 'Vencida')), 0) AS payables_open_balance,
  COALESCE((SELECT SUM(inv.stock_quantity * inv.unit_cost) FROM ops_inventory inv WHERE inv.organization_id = o.id AND inv.deleted_at IS NULL), 0) AS inventory_valuation,
  (SELECT COUNT(*) FROM crm_clients c WHERE c.organization_id = o.id AND c.deleted_at IS NULL AND c.status = 'Activo') AS active_clients_count,
  (SELECT COUNT(*) FROM crm_opportunities op WHERE op.organization_id = o.id AND op.deleted_at IS NULL AND op.stage NOT IN ('Ganada', 'Perdida')) AS open_opportunities_count
FROM core_organizations o
WHERE o.deleted_at IS NULL;

-- 6. Semillas idempotentes para Brújula Estudio (00000000-0000-4000-8000-000000000001)
INSERT INTO cfg_workspace_settings (
  organization_id,
  general_settings,
  organization_settings,
  locale_settings,
  security_settings,
  appearance_settings,
  notification_settings,
  plan_settings,
  margin_alert_settings,
  default_new_user_role
) VALUES (
  '00000000-0000-4000-8000-000000000001',
  '{"companyDisplayName":"Brújula Estudio S.A. de C.V.","supportEmail":"soporte@brujulaestudio.mx","fiscalYearStartMonth":"Enero","enforceStrictFolios":true}'::jsonb,
  '{"legalName":"Brújula Estudio S.A. de C.V.","taxId":"BES1904128A1","country":"México","currency":"MXN","timezone":"America/Mexico_City","fiscalRegime":"601 · General de Ley Personas Morales"}'::jsonb,
  '{"language":"es","countryCode":"MX","dateFormat":"DD/MM/YYYY","numberFormat":"1,234.56"}'::jsonb,
  '{"requireMfaForAdmins":false,"sessionTimeoutMinutes":480,"enforceIpAllowlist":false,"passwordMinLength":8}'::jsonb,
  '{"theme":"light","density":"comfortable","accentPreset":"cobalt"}'::jsonb,
  '{"lowStockAlerts":true,"budgetThresholdAlerts":true,"overdueInvoicesAlerts":true,"dailyDigestEmail":true}'::jsonb,
  '{"tier":"Enterprise","billingCycle":"annual","autoRenew":true,"paymentBrand":"VISA","paymentLast4":"4821","paymentExpiry":"09/2028","paymentHolder":"Andrea Morales Escala","billingEmail":"facturacion@brujulaestudio.mx","nextBillingIso":"2026-12-01T00:00:00.000Z","storageUsedGb":18.4,"addons":{"extraWarehouses":false,"speiH2H":true,"auditArchive":false}}'::jsonb,
  '{"minGrossMarginPct":25,"minOperatingMarginPct":10,"minNetMarginPct":5,"alertsEnabled":true}'::jsonb,
  'Operaciones'
)
ON CONFLICT (organization_id) DO NOTHING;

INSERT INTO cfg_category_stock_thresholds (
  id, organization_id, category, min_stock, enabled, mode, notes, is_custom
) VALUES
  ('c7a00001-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'Hardware', 5, TRUE, 'inherit_default', 'Servidores, terminales POS, lectores y hardware de red física.', FALSE),
  ('c7a00001-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Software y Licencias', 3, TRUE, 'inherit_default', 'Licencias empresariales y claves de activación disponibles.', FALSE),
  ('c7a00001-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'Mantenimiento', 2, TRUE, 'inherit_default', 'Refacciones, kits de soporte y pólizas operativas.', FALSE),
  ('c7a00001-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', 'Diseño y Desarrollo', 2, TRUE, 'inherit_default', 'Paquetes de implementación y activos reutilizables.', FALSE),
  ('c7a00001-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001', 'Consultoría', 1, FALSE, 'inherit_default', 'Servicios profesionales sin inventario físico directo.', FALSE),
  ('c7a00001-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000001', 'Capacitación', 1, FALSE, 'inherit_default', 'Talleres y material formativo para equipos.', FALSE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO sup_tickets (
  id, organization_id, code, subject, module_name, priority, status, requester_name, description, notes
) VALUES
  ('59a00001-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'SOP-2026-104',
   'Validación de cuenta CLABE secundaria para proveedor NorteLogística', 'Finanzas · Pagos Bancarios (EBP)',
   'Media', 'En revisión', 'Ana Sofí Morales',
   'Al consolidar dos facturas en USD para el proveedor NorteLogística necesitamos confirmar si su segunda cuenta Banamex tiene habilitado el layout internacional.',
   '[{"id":"tkt-note-1","author":"Mesa de Soporte ERP","date":"2026-11-22T14:40:00.000Z","message":"Se verificó que la cuenta predeterminada estaba en MXN; se recomendó marcar la cuenta USD como activa para facturas en dólares."}]'::jsonb),
  ('59a00001-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'SOP-2026-103',
   'Ajuste de umbral crítico al 95% en Gastos operativos', 'Gastos · Presupuestos y alertas',
   'Alta', 'Abierto', 'Carlos Méndez',
   'Requerimos habilitar notificación inmediata para el departamento Comercial cuando Logística y fletes alcance el 95% del tope mensual.',
   '[]'::jsonb),
  ('59a00001-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'SOP-2026-098',
   'Acceso de solo lectura a Estado de Resultados para Dirección Regional', 'Configuración · Roles y permisos',
   'Baja', 'Resuelto', 'Dirección General',
   'Se solicitó crear perfil de consulta para ver el P&L y Punto de Equilibrio sin permisos de edición sobre pólizas.',
   '[{"id":"tkt-note-2","author":"Administrador ERP","date":"2026-11-19T11:20:00.000Z","message":"Rol configurado con nivel Ver en Reportes > Estado de Resultados y Resumen ejecutivo."}]'::jsonb)
ON CONFLICT (organization_id, code) DO NOTHING;

INSERT INTO sys_folio_sequences (organization_id, prefix, fiscal_year, current_value)
VALUES ('00000000-0000-4000-8000-000000000001', 'SOP', 2026, 104)
ON CONFLICT (organization_id, prefix, fiscal_year) DO UPDATE
SET current_value = GREATEST(sys_folio_sequences.current_value, 104);

INSERT INTO sys_schema_migrations (filename)
VALUES ('015_configuracion_soporte_y_reportes.sql')
ON CONFLICT (filename) DO NOTHING;
