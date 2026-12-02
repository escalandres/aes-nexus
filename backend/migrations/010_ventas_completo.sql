-- ============================================================================
-- Migración 010: Módulo de Ventas Completo
-- Cubre: Catálogo (sal_catalog_items), Cotizaciones (sal_quotes),
--        Pedidos (sal_orders), Facturas (sal_invoices),
--        Devoluciones de Clientes (sal_customer_returns),
--        Integridad Referencial Multi-Tenant, Índices y Resumen Operativo
-- Compatible con PostgreSQL 16+ (Neon PostgreSQL & Docker PostgreSQL)
-- ============================================================================

-- 1. Ajustes de dominio en Cotizaciones y Pedidos (compatibilidad con Vencida / Enviado)
ALTER TABLE sal_quotes
  DROP CONSTRAINT IF EXISTS sal_quotes_status_check;

ALTER TABLE sal_quotes
  ADD CONSTRAINT sal_quotes_status_check
  CHECK (status IN ('Borrador', 'Enviada', 'Aprobada', 'Rechazada', 'Convertida', 'Vencida'));

ALTER TABLE sal_orders
  DROP CONSTRAINT IF EXISTS sal_orders_status_check;

ALTER TABLE sal_orders
  ADD CONSTRAINT sal_orders_status_check
  CHECK (status IN ('Pendiente', 'Confirmado', 'En preparación', 'Enviado', 'Entregado', 'Cancelado'));

-- 2. Tabla de Facturas de Venta (sal_invoices)
CREATE TABLE IF NOT EXISTS sal_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio VARCHAR(30) NOT NULL,
  order_id UUID NULL REFERENCES sal_orders(id) ON DELETE SET NULL,
  order_folio VARCHAR(30) NULL,
  client_id UUID NULL REFERENCES crm_clients(id) ON DELETE SET NULL,
  client_name VARCHAR(180) NOT NULL,
  issue_date DATE NOT NULL,
  due_date DATE NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'Emitida'
    CHECK (status IN ('Borrador', 'Emitida', 'Pendiente', 'Parcial', 'Pagada', 'Vencida', 'Cancelada')),
  billing_mode VARCHAR(24) NOT NULL DEFAULT 'Fiscal'
    CHECK (billing_mode IN ('Fiscal', 'Interna', 'Remisión', 'Anticipo')),
  cfdi_uuid VARCHAR(36) NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'MXN',
  exchange_rate NUMERIC(18,6) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0),
  subtotal NUMERIC(18,2) NOT NULL CHECK (subtotal >= 0),
  tax_amount NUMERIC(18,2) NOT NULL CHECK (tax_amount >= 0),
  total NUMERIC(18,2) NOT NULL CHECK (total >= 0),
  paid_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  payment_method VARCHAR(60) NOT NULL DEFAULT 'Transferencia SPEI',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NULL,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, folio)
);

ALTER TABLE sal_invoices ADD COLUMN IF NOT EXISTS order_folio VARCHAR(30) NULL;
ALTER TABLE sal_invoices ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(18,2) NOT NULL DEFAULT 0;
ALTER TABLE sal_invoices ADD COLUMN IF NOT EXISTS payment_method VARCHAR(60) NOT NULL DEFAULT 'Transferencia SPEI';
ALTER TABLE sal_invoices ADD COLUMN IF NOT EXISTS notes TEXT NULL;

ALTER TABLE sal_invoices DROP CONSTRAINT IF EXISTS sal_invoices_status_check;
ALTER TABLE sal_invoices
  ADD CONSTRAINT sal_invoices_status_check
  CHECK (status IN ('Borrador', 'Emitida', 'Pendiente', 'Parcial', 'Pagada', 'Vencida', 'Cancelada'));

ALTER TABLE sal_invoices DROP CONSTRAINT IF EXISTS sal_invoices_billing_mode_check;
ALTER TABLE sal_invoices
  ADD CONSTRAINT sal_invoices_billing_mode_check
  CHECK (billing_mode IN ('Fiscal', 'Interna', 'Remisión', 'Anticipo'));

-- 3. Tabla de Devoluciones de Clientes (sal_customer_returns)
CREATE TABLE IF NOT EXISTS sal_customer_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio VARCHAR(30) NOT NULL,
  return_date DATE NOT NULL DEFAULT CURRENT_DATE,
  order_id UUID NULL REFERENCES sal_orders(id) ON DELETE SET NULL,
  order_folio VARCHAR(30) NULL,
  invoice_id UUID NULL REFERENCES sal_invoices(id) ON DELETE SET NULL,
  invoice_folio VARCHAR(30) NULL,
  client_id UUID NULL REFERENCES crm_clients(id) ON DELETE SET NULL,
  client_name VARCHAR(180) NOT NULL,
  warehouse_id UUID NULL REFERENCES ops_warehouses(id) ON DELETE SET NULL,
  warehouse_name VARCHAR(180) NULL,
  reason VARCHAR(80) NOT NULL,
  resolution VARCHAR(60) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'Solicitada'
    CHECK (status IN ('Solicitada', 'En tránsito a almacén', 'Recibida en almacén', 'Nota de crédito emitida', 'Rechazada')),
  currency VARCHAR(8) NOT NULL DEFAULT 'MXN',
  subtotal NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  total_refund NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (total_refund >= 0),
  credit_note_folio VARCHAR(40) NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  workflow_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  approval_status VARCHAR(24) NOT NULL DEFAULT 'not_required'
    CHECK (approval_status IN ('not_required', 'pending', 'approved', 'rejected')),
  pending_target_status VARCHAR(40) NULL,
  inventory_applied BOOLEAN NOT NULL DEFAULT FALSE,
  finance_applied BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NULL,
  created_by VARCHAR(150) NOT NULL DEFAULT 'Sistema',
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, folio)
);

ALTER TABLE sal_customer_returns ADD COLUMN IF NOT EXISTS return_date DATE NOT NULL DEFAULT CURRENT_DATE;
ALTER TABLE sal_customer_returns ADD COLUMN IF NOT EXISTS order_folio VARCHAR(30) NULL;
ALTER TABLE sal_customer_returns ADD COLUMN IF NOT EXISTS invoice_folio VARCHAR(30) NULL;
ALTER TABLE sal_customer_returns ADD COLUMN IF NOT EXISTS warehouse_id UUID NULL REFERENCES ops_warehouses(id) ON DELETE SET NULL;
ALTER TABLE sal_customer_returns ADD COLUMN IF NOT EXISTS warehouse_name VARCHAR(180) NULL;
ALTER TABLE sal_customer_returns ADD COLUMN IF NOT EXISTS subtotal NUMERIC(18,2) NOT NULL DEFAULT 0;
ALTER TABLE sal_customer_returns ADD COLUMN IF NOT EXISTS tax_total NUMERIC(18,2) NOT NULL DEFAULT 0;
ALTER TABLE sal_customer_returns ADD COLUMN IF NOT EXISTS credit_note_folio VARCHAR(40) NULL;
ALTER TABLE sal_customer_returns ADD COLUMN IF NOT EXISTS approval_status VARCHAR(24) NOT NULL DEFAULT 'not_required';
ALTER TABLE sal_customer_returns ADD COLUMN IF NOT EXISTS pending_target_status VARCHAR(40) NULL;
ALTER TABLE sal_customer_returns ADD COLUMN IF NOT EXISTS inventory_applied BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE sal_customer_returns ADD COLUMN IF NOT EXISTS finance_applied BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE sal_customer_returns ADD COLUMN IF NOT EXISTS notes TEXT NULL;
ALTER TABLE sal_customer_returns ADD COLUMN IF NOT EXISTS created_by VARCHAR(150) NOT NULL DEFAULT 'Sistema';

ALTER TABLE sal_customer_returns DROP CONSTRAINT IF EXISTS sal_customer_returns_status_check;
ALTER TABLE sal_customer_returns
  ADD CONSTRAINT sal_customer_returns_status_check
  CHECK (status IN ('Solicitada', 'En tránsito a almacén', 'Recibida en almacén', 'Nota de crédito emitida', 'Rechazada'));

ALTER TABLE sal_customer_returns DROP CONSTRAINT IF EXISTS sal_customer_returns_approval_status_check;
ALTER TABLE sal_customer_returns
  ADD CONSTRAINT sal_customer_returns_approval_status_check
  CHECK (approval_status IN ('not_required', 'pending', 'approved', 'rejected'));

-- 4. Integridad Referencial Multi-Tenant para Ventas (Triggers BEFORE INSERT/UPDATE)
CREATE OR REPLACE FUNCTION fn_sal_validate_quote_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  IF NEW.client_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM crm_clients WHERE id = NEW.client_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el cliente % no pertenece a la organización.', NEW.client_id
        USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sal_quote_tenant ON sal_quotes;
CREATE TRIGGER trg_sal_quote_tenant
  BEFORE INSERT OR UPDATE OF organization_id, client_id
  ON sal_quotes
  FOR EACH ROW
  EXECUTE FUNCTION fn_sal_validate_quote_tenant();

CREATE OR REPLACE FUNCTION fn_sal_validate_order_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  IF NEW.quote_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM sal_quotes WHERE id = NEW.quote_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la cotización % no pertenece a la organización.', NEW.quote_id
        USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.client_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM crm_clients WHERE id = NEW.client_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el cliente % no pertenece a la organización.', NEW.client_id
        USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sal_order_tenant ON sal_orders;
CREATE TRIGGER trg_sal_order_tenant
  BEFORE INSERT OR UPDATE OF organization_id, quote_id, client_id
  ON sal_orders
  FOR EACH ROW
  EXECUTE FUNCTION fn_sal_validate_order_tenant();

CREATE OR REPLACE FUNCTION fn_sal_validate_invoice_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  IF NEW.order_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM sal_orders WHERE id = NEW.order_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el pedido % no pertenece a la organización.', NEW.order_id
        USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.client_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM crm_clients WHERE id = NEW.client_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el cliente % no pertenece a la organización.', NEW.client_id
        USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sal_invoice_tenant ON sal_invoices;
CREATE TRIGGER trg_sal_invoice_tenant
  BEFORE INSERT OR UPDATE OF organization_id, order_id, client_id
  ON sal_invoices
  FOR EACH ROW
  EXECUTE FUNCTION fn_sal_validate_invoice_tenant();

CREATE OR REPLACE FUNCTION fn_sal_validate_customer_return_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  IF NEW.order_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM sal_orders WHERE id = NEW.order_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el pedido % no pertenece a la organización.', NEW.order_id
        USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.invoice_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM sal_invoices WHERE id = NEW.invoice_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la factura % no pertenece a la organización.', NEW.invoice_id
        USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.client_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM crm_clients WHERE id = NEW.client_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el cliente % no pertenece a la organización.', NEW.client_id
        USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.warehouse_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM ops_warehouses WHERE id = NEW.warehouse_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el almacén % no pertenece a la organización.', NEW.warehouse_id
        USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sal_customer_return_tenant ON sal_customer_returns;
CREATE TRIGGER trg_sal_customer_return_tenant
  BEFORE INSERT OR UPDATE OF organization_id, order_id, invoice_id, client_id, warehouse_id
  ON sal_customer_returns
  FOR EACH ROW
  EXECUTE FUNCTION fn_sal_validate_customer_return_tenant();

-- 5. Índices eficientes para consultas de Ventas
CREATE INDEX IF NOT EXISTS idx_sal_quotes_org_status_valid
  ON sal_quotes (organization_id, status, valid_until ASC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sal_orders_org_status_date
  ON sal_orders (organization_id, status, order_date DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sal_orders_org_quote
  ON sal_orders (organization_id, quote_id)
  WHERE quote_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sal_invoices_org_updated
  ON sal_invoices (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sal_invoices_org_status_due
  ON sal_invoices (organization_id, status, due_date ASC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sal_invoices_org_client_date
  ON sal_invoices (organization_id, client_id, issue_date DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sal_invoices_org_order
  ON sal_invoices (organization_id, order_id)
  WHERE order_id IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_sal_invoices_org_cfdi
  ON sal_invoices (organization_id, cfdi_uuid)
  WHERE cfdi_uuid IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_sal_invoices_org_ext
  ON sal_invoices (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sal_customer_returns_org_updated
  ON sal_customer_returns (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sal_customer_returns_org_status_date
  ON sal_customer_returns (organization_id, status, return_date DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sal_customer_returns_org_client
  ON sal_customer_returns (organization_id, client_id)
  WHERE client_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sal_customer_returns_org_invoice
  ON sal_customer_returns (organization_id, invoice_id)
  WHERE invoice_id IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_sal_customer_returns_org_ext
  ON sal_customer_returns (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 6. Triggers updated_at y Vista Analítica Resumen de Ventas
DROP TRIGGER IF EXISTS trg_touch_sal_invoices ON sal_invoices;
CREATE TRIGGER trg_touch_sal_invoices
  BEFORE UPDATE ON sal_invoices
  FOR EACH ROW
  EXECUTE FUNCTION fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_touch_sal_customer_returns ON sal_customer_returns;
CREATE TRIGGER trg_touch_sal_customer_returns
  BEFORE UPDATE ON sal_customer_returns
  FOR EACH ROW
  EXECUTE FUNCTION fn_touch_updated_at();

CREATE OR REPLACE VIEW vw_sales_summary AS
SELECT
  org.id AS organization_id,
  (SELECT COUNT(*)::int FROM sal_catalog_items c WHERE c.organization_id = org.id AND c.deleted_at IS NULL AND c.status = 'Activo') AS active_catalog_items,
  (SELECT COUNT(*)::int FROM sal_quotes q WHERE q.organization_id = org.id AND q.deleted_at IS NULL) AS quotes_count,
  (SELECT COALESCE(SUM(q.total), 0)::numeric(18,2) FROM sal_quotes q WHERE q.organization_id = org.id AND q.deleted_at IS NULL AND q.status IN ('Borrador', 'Enviada', 'Aprobada')) AS open_quotes_amount,
  (SELECT COUNT(*)::int FROM sal_orders o WHERE o.organization_id = org.id AND o.deleted_at IS NULL AND o.status <> 'Cancelado') AS active_orders_count,
  (SELECT COALESCE(SUM(o.total), 0)::numeric(18,2) FROM sal_orders o WHERE o.organization_id = org.id AND o.deleted_at IS NULL AND o.status <> 'Cancelado') AS active_orders_amount,
  (SELECT COUNT(*)::int FROM sal_invoices i WHERE i.organization_id = org.id AND i.deleted_at IS NULL AND i.status <> 'Cancelada') AS invoices_count,
  (SELECT COALESCE(SUM(i.total), 0)::numeric(18,2) FROM sal_invoices i WHERE i.organization_id = org.id AND i.deleted_at IS NULL AND i.status <> 'Cancelada') AS total_invoiced_amount,
  (SELECT COALESCE(SUM(GREATEST(i.total - i.paid_amount, 0)), 0)::numeric(18,2) FROM sal_invoices i WHERE i.organization_id = org.id AND i.deleted_at IS NULL AND i.status IN ('Emitida', 'Pendiente', 'Parcial', 'Vencida')) AS pending_receivable_amount,
  (SELECT COUNT(*)::int FROM sal_customer_returns r WHERE r.organization_id = org.id AND r.deleted_at IS NULL AND r.status NOT IN ('Nota de crédito emitida', 'Rechazada')) AS open_returns_count,
  (SELECT COALESCE(SUM(r.total_refund), 0)::numeric(18,2) FROM sal_customer_returns r WHERE r.organization_id = org.id AND r.deleted_at IS NULL AND r.status <> 'Rechazada') AS total_returns_amount
FROM core_organizations org;

-- 7. Semilla idempotente básica de Catálogo y Pedido/Factura de ejemplo para la organización base
INSERT INTO sal_catalog_items (
  id, organization_id, sku, name, item_type, category, unit, unit_price, cost_price,
  tax_rate, currency, billing_model, status, track_inventory, description,
  external_id, external_source, external_synced_at
)
VALUES (
  '16a00001-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'HW-POS-100',
  'Terminal Punto de Venta Pro X1',
  'Producto',
  'Hardware',
  'Pieza',
  12500.0000,
  8200.0000,
  16.0000,
  'MXN',
  'Único',
  'Activo',
  TRUE,
  'Terminal táctil industrial con impresora térmica integrada.',
  'shp_prod_4410',
  'shopify',
  NOW()
)
ON CONFLICT (organization_id, sku) DO NOTHING;

INSERT INTO sal_orders (
  id, organization_id, folio, client_id, client_name, order_date, delivery_date,
  status, currency, exchange_rate, subtotal, tax_amount, total, items, notes
)
VALUES (
  'd2a00001-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'PED-2026-001',
  'c1a00001-0000-4000-8000-000000000001',
  'Grupo Industrial Regio S.A. de C.V.',
  '2026-11-03',
  '2026-11-10',
  'Entregado',
  'MXN',
  1,
  37500.00,
  6000.00,
  43500.00,
  '[{"productId":"16a00001-0000-4000-8000-000000000001","sku":"HW-POS-100","name":"Terminal Punto de Venta Pro X1","quantity":3,"unitPrice":12500,"discountPct":0,"taxRate":16,"lineSubtotal":37500,"lineTax":6000,"lineTotal":43500}]'::jsonb,
  'Pedido inicial entregado en planta Monterrey.'
)
ON CONFLICT (organization_id, folio) DO NOTHING;

INSERT INTO sal_invoices (
  id, organization_id, folio, order_id, order_folio, client_id, client_name,
  issue_date, due_date, status, billing_mode, currency, exchange_rate,
  subtotal, tax_amount, total, paid_amount, payment_method, items, notes
)
VALUES (
  'f2a00001-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'FAC-2026-001',
  'd2a00001-0000-4000-8000-000000000001',
  'PED-2026-001',
  'c1a00001-0000-4000-8000-000000000001',
  'Grupo Industrial Regio S.A. de C.V.',
  '2026-11-03',
  '2026-12-03',
  'Emitida',
  'Fiscal',
  'MXN',
  1,
  37500.00,
  6000.00,
  43500.00,
  0.00,
  'Transferencia SPEI',
  '[{"productId":"16a00001-0000-4000-8000-000000000001","sku":"HW-POS-100","name":"Terminal Punto de Venta Pro X1","quantity":3,"unitPrice":12500,"discountPct":0,"taxRate":16,"lineSubtotal":37500,"lineTax":6000,"lineTotal":43500}]'::jsonb,
  'Factura emitida contra pedido PED-2026-001.'
)
ON CONFLICT (organization_id, folio) DO NOTHING;
