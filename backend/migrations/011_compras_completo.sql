-- ============================================================================
-- Migración 011: Módulo de Compras Completo
-- Cubre: Requisiciones (pur_requisitions), Órdenes de Compra (pur_orders),
--        Recepciones (pur_receptions), Facturas de Proveedor (pur_supplier_bills),
--        Devoluciones a Proveedor (pur_supplier_returns),
--        Integridad Referencial Multi-Tenant, Índices y Resumen Analítico
-- Compatible con PostgreSQL 16+ (Neon PostgreSQL & Docker PostgreSQL)
-- ============================================================================

-- 1. Enriquecimiento de pur_requisitions
ALTER TABLE pur_requisitions ADD COLUMN IF NOT EXISTS request_date DATE NOT NULL DEFAULT CURRENT_DATE;
ALTER TABLE pur_requisitions ADD COLUMN IF NOT EXISTS department_name VARCHAR(140) NULL;
ALTER TABLE pur_requisitions ADD COLUMN IF NOT EXISTS warehouse_id UUID NULL REFERENCES ops_warehouses(id) ON DELETE SET NULL;
ALTER TABLE pur_requisitions ADD COLUMN IF NOT EXISTS warehouse_name VARCHAR(180) NULL;
ALTER TABLE pur_requisitions ADD COLUMN IF NOT EXISTS estimated_total NUMERIC(18,2) NOT NULL DEFAULT 0;
ALTER TABLE pur_requisitions ADD COLUMN IF NOT EXISTS currency VARCHAR(8) NOT NULL DEFAULT 'MXN';
ALTER TABLE pur_requisitions ADD COLUMN IF NOT EXISTS linked_po_folio VARCHAR(30) NULL;
ALTER TABLE pur_requisitions ADD COLUMN IF NOT EXISTS approved_by VARCHAR(150) NULL;
ALTER TABLE pur_requisitions ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ NULL;

ALTER TABLE pur_requisitions DROP CONSTRAINT IF EXISTS pur_requisitions_priority_check;
ALTER TABLE pur_requisitions
  ADD CONSTRAINT pur_requisitions_priority_check
  CHECK (priority IN ('Baja', 'Normal', 'Media', 'Alta', 'Urgente'));

ALTER TABLE pur_requisitions DROP CONSTRAINT IF EXISTS pur_requisitions_status_check;
ALTER TABLE pur_requisitions
  ADD CONSTRAINT pur_requisitions_status_check
  CHECK (status IN ('Pendiente', 'Aprobada', 'Convertida a OC', 'Rechazada'));

-- 2. Enriquecimiento de pur_orders
ALTER TABLE pur_orders ADD COLUMN IF NOT EXISTS warehouse_name VARCHAR(180) NULL;
ALTER TABLE pur_orders ADD COLUMN IF NOT EXISTS notes TEXT NULL;

ALTER TABLE pur_orders DROP CONSTRAINT IF EXISTS pur_orders_status_check;
ALTER TABLE pur_orders
  ADD CONSTRAINT pur_orders_status_check
  CHECK (status IN ('Borrador', 'Emitida', 'Aprobada', 'Parcial', 'Recibida', 'Cancelada'));

-- 3. Enriquecimiento de pur_receptions
ALTER TABLE pur_receptions ADD COLUMN IF NOT EXISTS purchase_order_folio VARCHAR(30) NULL;
ALTER TABLE pur_receptions ADD COLUMN IF NOT EXISTS supplier_id UUID NULL REFERENCES crm_suppliers(id) ON DELETE SET NULL;
ALTER TABLE pur_receptions ADD COLUMN IF NOT EXISTS supplier_name VARCHAR(180) NULL;
ALTER TABLE pur_receptions ADD COLUMN IF NOT EXISTS warehouse_name VARCHAR(180) NULL;
ALTER TABLE pur_receptions ADD COLUMN IF NOT EXISTS status VARCHAR(24) NOT NULL DEFAULT 'Completada';
ALTER TABLE pur_receptions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE pur_receptions ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

ALTER TABLE pur_receptions DROP CONSTRAINT IF EXISTS pur_receptions_status_check;
ALTER TABLE pur_receptions
  ADD CONSTRAINT pur_receptions_status_check
  CHECK (status IN ('Parcial', 'Completada', 'Cancelada'));

-- 4. Tabla de Facturas de Proveedor (pur_supplier_bills)
CREATE TABLE IF NOT EXISTS pur_supplier_bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio VARCHAR(40) NOT NULL,
  supplier_invoice_ref VARCHAR(80) NULL,
  purchase_order_id UUID NULL REFERENCES pur_orders(id) ON DELETE SET NULL,
  purchase_order_folio VARCHAR(30) NULL,
  supplier_id UUID NULL REFERENCES crm_suppliers(id) ON DELETE SET NULL,
  supplier_name VARCHAR(180) NOT NULL,
  issue_date DATE NOT NULL,
  due_date DATE NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'Pendiente'
    CHECK (status IN ('Pendiente', 'Parcial', 'Pagada', 'Vencida', 'Cancelada')),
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

-- 5. Enriquecimiento de pur_supplier_returns
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS return_date DATE NOT NULL DEFAULT CURRENT_DATE;
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS purchase_order_folio VARCHAR(30) NULL;
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS bill_id UUID NULL REFERENCES pur_supplier_bills(id) ON DELETE SET NULL;
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS bill_folio VARCHAR(40) NULL;
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS warehouse_id UUID NULL REFERENCES ops_warehouses(id) ON DELETE SET NULL;
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS warehouse_name VARCHAR(180) NULL;
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS subtotal NUMERIC(18,2) NOT NULL DEFAULT 0;
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS tax_total NUMERIC(18,2) NOT NULL DEFAULT 0;
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS credit_note_folio VARCHAR(40) NULL;
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS rma_supplier_code VARCHAR(60) NULL;
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS approval_status VARCHAR(24) NOT NULL DEFAULT 'not_required';
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS pending_target_status VARCHAR(40) NULL;
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS inventory_applied BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS finance_applied BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS notes TEXT NULL;
ALTER TABLE pur_supplier_returns ADD COLUMN IF NOT EXISTS created_by VARCHAR(150) NOT NULL DEFAULT 'Sistema';

ALTER TABLE pur_supplier_returns DROP CONSTRAINT IF EXISTS pur_supplier_returns_status_check;
ALTER TABLE pur_supplier_returns
  ADD CONSTRAINT pur_supplier_returns_status_check
  CHECK (status IN ('Borrador', 'Solicitada', 'Autorizada por proveedor', 'Enviada a proveedor', 'Acreditada / compensada', 'Cancelada'));

ALTER TABLE pur_supplier_returns DROP CONSTRAINT IF EXISTS pur_supplier_returns_approval_status_check;
ALTER TABLE pur_supplier_returns
  ADD CONSTRAINT pur_supplier_returns_approval_status_check
  CHECK (approval_status IN ('not_required', 'pending', 'approved', 'rejected'));

-- 6. Integridad Referencial Multi-Tenant (Triggers BEFORE INSERT/UPDATE)
CREATE OR REPLACE FUNCTION fn_pur_validate_requisition_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  IF NEW.department_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM admin_departments WHERE id = NEW.department_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el departamento % no pertenece a la organización.', NEW.department_id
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

DROP TRIGGER IF EXISTS trg_pur_requisition_tenant ON pur_requisitions;
CREATE TRIGGER trg_pur_requisition_tenant
  BEFORE INSERT OR UPDATE OF organization_id, department_id, warehouse_id
  ON pur_requisitions
  FOR EACH ROW
  EXECUTE FUNCTION fn_pur_validate_requisition_tenant();

CREATE OR REPLACE FUNCTION fn_pur_validate_order_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  IF NEW.requisition_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM pur_requisitions WHERE id = NEW.requisition_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la requisición % no pertenece a la organización.', NEW.requisition_id
        USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.supplier_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM crm_suppliers WHERE id = NEW.supplier_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el proveedor % no pertenece a la organización.', NEW.supplier_id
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

DROP TRIGGER IF EXISTS trg_pur_order_tenant ON pur_orders;
CREATE TRIGGER trg_pur_order_tenant
  BEFORE INSERT OR UPDATE OF organization_id, requisition_id, supplier_id, warehouse_id
  ON pur_orders
  FOR EACH ROW
  EXECUTE FUNCTION fn_pur_validate_order_tenant();

CREATE OR REPLACE FUNCTION fn_pur_validate_reception_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  SELECT organization_id INTO ref_org FROM pur_orders WHERE id = NEW.purchase_order_id AND deleted_at IS NULL;
  IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Violación multi-tenant: la orden de compra % no pertenece a la organización.', NEW.purchase_order_id
      USING ERRCODE = '23503';
  END IF;

  SELECT organization_id INTO ref_org FROM ops_warehouses WHERE id = NEW.warehouse_id AND deleted_at IS NULL;
  IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Violación multi-tenant: el almacén % no pertenece a la organización.', NEW.warehouse_id
      USING ERRCODE = '23503';
  END IF;

  IF NEW.supplier_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM crm_suppliers WHERE id = NEW.supplier_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el proveedor % no pertenece a la organización.', NEW.supplier_id
        USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_pur_reception_tenant ON pur_receptions;
CREATE TRIGGER trg_pur_reception_tenant
  BEFORE INSERT OR UPDATE OF organization_id, purchase_order_id, warehouse_id, supplier_id
  ON pur_receptions
  FOR EACH ROW
  EXECUTE FUNCTION fn_pur_validate_reception_tenant();

CREATE OR REPLACE FUNCTION fn_pur_validate_supplier_bill_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  IF NEW.purchase_order_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM pur_orders WHERE id = NEW.purchase_order_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la orden de compra % no pertenece a la organización.', NEW.purchase_order_id
        USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.supplier_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM crm_suppliers WHERE id = NEW.supplier_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el proveedor % no pertenece a la organización.', NEW.supplier_id
        USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_pur_supplier_bill_tenant ON pur_supplier_bills;
CREATE TRIGGER trg_pur_supplier_bill_tenant
  BEFORE INSERT OR UPDATE OF organization_id, purchase_order_id, supplier_id
  ON pur_supplier_bills
  FOR EACH ROW
  EXECUTE FUNCTION fn_pur_validate_supplier_bill_tenant();

CREATE OR REPLACE FUNCTION fn_pur_validate_supplier_return_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  IF NEW.purchase_order_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM pur_orders WHERE id = NEW.purchase_order_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la orden de compra % no pertenece a la organización.', NEW.purchase_order_id
        USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.bill_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM pur_supplier_bills WHERE id = NEW.bill_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la factura de proveedor % no pertenece a la organización.', NEW.bill_id
        USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.supplier_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM crm_suppliers WHERE id = NEW.supplier_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el proveedor % no pertenece a la organización.', NEW.supplier_id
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

DROP TRIGGER IF EXISTS trg_pur_supplier_return_tenant ON pur_supplier_returns;
CREATE TRIGGER trg_pur_supplier_return_tenant
  BEFORE INSERT OR UPDATE OF organization_id, purchase_order_id, bill_id, supplier_id, warehouse_id
  ON pur_supplier_returns
  FOR EACH ROW
  EXECUTE FUNCTION fn_pur_validate_supplier_return_tenant();

-- 7. Índices de alto rendimiento para Compras
CREATE INDEX IF NOT EXISTS idx_pur_requisitions_org_status_date
  ON pur_requisitions (organization_id, status, request_date DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_pur_orders_org_status_date
  ON pur_orders (organization_id, status, order_date DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_pur_receptions_org_updated
  ON pur_receptions (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_pur_supplier_bills_org_updated
  ON pur_supplier_bills (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_pur_supplier_bills_org_status_due
  ON pur_supplier_bills (organization_id, status, due_date ASC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_pur_supplier_bills_org_supplier
  ON pur_supplier_bills (organization_id, supplier_id, issue_date DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_pur_supplier_bills_org_po
  ON pur_supplier_bills (organization_id, purchase_order_id)
  WHERE purchase_order_id IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_pur_supplier_bills_org_ext
  ON pur_supplier_bills (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_pur_supplier_returns_org_updated
  ON pur_supplier_returns (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_pur_supplier_returns_org_status_date
  ON pur_supplier_returns (organization_id, status, return_date DESC)
  WHERE deleted_at IS NULL;

-- 8. Triggers updated_at y Vista Resumen de Compras
DROP TRIGGER IF EXISTS trg_touch_pur_receptions ON pur_receptions;
CREATE TRIGGER trg_touch_pur_receptions
  BEFORE UPDATE ON pur_receptions
  FOR EACH ROW
  EXECUTE FUNCTION fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_touch_pur_supplier_bills ON pur_supplier_bills;
CREATE TRIGGER trg_touch_pur_supplier_bills
  BEFORE UPDATE ON pur_supplier_bills
  FOR EACH ROW
  EXECUTE FUNCTION fn_touch_updated_at();

CREATE OR REPLACE VIEW vw_purchases_summary AS
SELECT
  org.id AS organization_id,
  (SELECT COUNT(*)::int FROM pur_requisitions r WHERE r.organization_id = org.id AND r.deleted_at IS NULL) AS requisitions_count,
  (SELECT COUNT(*)::int FROM pur_requisitions r WHERE r.organization_id = org.id AND r.deleted_at IS NULL AND r.status = 'Pendiente') AS pending_requisitions_count,
  (SELECT COUNT(*)::int FROM pur_orders o WHERE o.organization_id = org.id AND o.deleted_at IS NULL AND o.status <> 'Cancelada') AS purchase_orders_count,
  (SELECT COALESCE(SUM(o.total), 0)::numeric(18,2) FROM pur_orders o WHERE o.organization_id = org.id AND o.deleted_at IS NULL AND o.status <> 'Cancelada') AS purchase_orders_amount,
  (SELECT COUNT(*)::int FROM pur_receptions rec WHERE rec.organization_id = org.id AND rec.deleted_at IS NULL AND rec.status <> 'Cancelada') AS receptions_count,
  (SELECT COUNT(*)::int FROM pur_supplier_bills b WHERE b.organization_id = org.id AND b.deleted_at IS NULL AND b.status <> 'Cancelada') AS bills_count,
  (SELECT COALESCE(SUM(GREATEST(b.total - b.paid_amount, 0)), 0)::numeric(18,2) FROM pur_supplier_bills b WHERE b.organization_id = org.id AND b.deleted_at IS NULL AND b.status IN ('Pendiente', 'Parcial', 'Vencida')) AS pending_payable_amount,
  (SELECT COUNT(*)::int FROM pur_supplier_returns sr WHERE sr.organization_id = org.id AND sr.deleted_at IS NULL AND sr.status NOT IN ('Acreditada / compensada', 'Cancelada')) AS open_supplier_returns_count
FROM core_organizations org;

-- 9. Semillas idempotentes base de Compras para la organización inicial
INSERT INTO pur_requisitions (
  id, organization_id, folio, request_date, requester_name, warehouse_id, warehouse_name,
  priority, status, needed_by, estimated_total, currency, linked_po_folio,
  items, notes
)
VALUES (
  '17a00001-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'REQ-2026-001',
  '2026-11-01',
  'Andrea Morales Escala',
  '1da00001-0000-4000-8000-000000000001',
  'Almacén Central Monterrey',
  'Alta',
  'Convertida a OC',
  '2026-11-10',
  41000.00,
  'MXN',
  'OC-2026-001',
  '[{"productId":"16a00001-0000-4000-8000-000000000001","sku":"HW-POS-100","name":"Terminal Punto de Venta Pro X1","quantity":5,"unitPrice":8200,"discountPct":0,"taxRate":16,"lineSubtotal":41000,"lineTax":6560,"lineTotal":47560}]'::jsonb,
  'Reposición inicial de hardware POS para almacén central.'
)
ON CONFLICT (organization_id, folio) DO NOTHING;

INSERT INTO pur_orders (
  id, organization_id, folio, requisition_id, supplier_id, supplier_name,
  warehouse_id, warehouse_name, order_date, expected_date, status, currency,
  exchange_rate, subtotal, tax_amount, total, items, notes
)
VALUES (
  '15a00001-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'OC-2026-001',
  '17a00001-0000-4000-8000-000000000001',
  '1ca00001-0000-4000-8000-000000000001',
  'Logística y Suministros del Norte S.A.',
  '1da00001-0000-4000-8000-000000000001',
  'Almacén Central Monterrey',
  '2026-11-02',
  '2026-11-08',
  'Recibida',
  'MXN',
  1,
  41000.00,
  6560.00,
  47560.00,
  '[{"productId":"16a00001-0000-4000-8000-000000000001","sku":"HW-POS-100","name":"Terminal Punto de Venta Pro X1","quantity":5,"unitPrice":8200,"discountPct":0,"taxRate":16,"lineSubtotal":41000,"lineTax":6560,"lineTotal":47560}]'::jsonb,
  'Orden de compra recibida completamente en almacén central.'
)
ON CONFLICT (organization_id, folio) DO NOTHING;

INSERT INTO pur_receptions (
  id, organization_id, folio, purchase_order_id, purchase_order_folio,
  supplier_id, supplier_name, warehouse_id, warehouse_name,
  received_by, received_at, status, lines, notes
)
VALUES (
  '18200001-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'REC-2026-001',
  '15a00001-0000-4000-8000-000000000001',
  'OC-2026-001',
  '1ca00001-0000-4000-8000-000000000001',
  'Logística y Suministros del Norte S.A.',
  '1da00001-0000-4000-8000-000000000001',
  'Almacén Central Monterrey',
  'Andrea Morales Escala',
  '2026-11-08T16:00:00Z',
  'Completada',
  '[{"productId":"16a00001-0000-4000-8000-000000000001","sku":"HW-POS-100","name":"Terminal Punto de Venta Pro X1","orderedQty":5,"receivedQty":5,"unitCost":8200}]'::jsonb,
  'Recepción completa verificada sin incidencias.'
)
ON CONFLICT (organization_id, folio) DO NOTHING;

INSERT INTO pur_supplier_bills (
  id, organization_id, folio, supplier_invoice_ref, purchase_order_id, purchase_order_folio,
  supplier_id, supplier_name, issue_date, due_date, status, currency, exchange_rate,
  subtotal, tax_amount, total, paid_amount, payment_method, items, notes
)
VALUES (
  'fb200001-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'FP-2026-001',
  'FAC-PRV-9910',
  '15a00001-0000-4000-8000-000000000001',
  'OC-2026-001',
  '1ca00001-0000-4000-8000-000000000001',
  'Logística y Suministros del Norte S.A.',
  '2026-11-08',
  '2026-12-08',
  'Pendiente',
  'MXN',
  1,
  41000.00,
  6560.00,
  47560.00,
  0.00,
  'Transferencia SPEI',
  '[{"productId":"16a00001-0000-4000-8000-000000000001","sku":"HW-POS-100","name":"Terminal Punto de Venta Pro X1","quantity":5,"unitPrice":8200,"discountPct":0,"taxRate":16,"lineSubtotal":41000,"lineTax":6560,"lineTotal":47560}]'::jsonb,
  'Factura de proveedor asociada a OC-2026-001.'
)
ON CONFLICT (organization_id, folio) DO NOTHING;
