-- ============================================================================
-- Migración 005: Almacenes, Inventario, Kardex y Compras
-- Módulos: /api/v1/inventario, /api/v1/compras
-- ============================================================================

CREATE TABLE IF NOT EXISTS ops_warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  code VARCHAR(30) NOT NULL,
  name VARCHAR(140) NOT NULL,
  location_id UUID NULL REFERENCES admin_locations(id) ON DELETE SET NULL,
  manager VARCHAR(150) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Activo' CHECK (status IN ('Activo', 'Inactivo')),
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, code)
);

CREATE INDEX IF NOT EXISTS idx_ops_warehouses_org_updated
  ON ops_warehouses (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ops_warehouses_org_ext
  ON ops_warehouses (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS ops_inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES sal_catalog_items(id) ON DELETE RESTRICT,
  sku VARCHAR(64) NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES ops_warehouses(id) ON DELETE RESTRICT,
  stock_quantity NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  reserved_quantity NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  min_stock NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  threshold_source VARCHAR(20) NOT NULL DEFAULT 'sku' CHECK (threshold_source IN ('sku', 'category')),
  unit_cost NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ops_inventory_prod_wh
  ON ops_inventory (organization_id, product_id, warehouse_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ops_inventory_org_sku
  ON ops_inventory (organization_id, sku)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ops_inventory_low_stock
  ON ops_inventory (organization_id, warehouse_id)
  WHERE deleted_at IS NULL AND (stock_quantity - reserved_quantity) <= min_stock;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ops_inventory_org_ext
  ON ops_inventory (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS ops_stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio VARCHAR(30) NOT NULL,
  product_id UUID NOT NULL REFERENCES sal_catalog_items(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES ops_warehouses(id) ON DELETE RESTRICT,
  movement_type VARCHAR(24) NOT NULL,
  quantity NUMERIC(18,4) NOT NULL,
  reference_doc VARCHAR(80) NULL,
  notes TEXT NULL,
  actor_name VARCHAR(150) NOT NULL,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, folio)
);

CREATE INDEX IF NOT EXISTS idx_ops_stock_movements_kardex
  ON ops_stock_movements (organization_id, product_id, warehouse_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ops_stock_movements_org_ext
  ON ops_stock_movements (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS pur_requisitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio VARCHAR(30) NOT NULL,
  requester_name VARCHAR(150) NOT NULL,
  department_id UUID NULL REFERENCES admin_departments(id) ON DELETE SET NULL,
  priority VARCHAR(20) NOT NULL DEFAULT 'Media',
  status VARCHAR(24) NOT NULL DEFAULT 'Pendiente',
  needed_by DATE NULL,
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

CREATE UNIQUE INDEX IF NOT EXISTS uq_pur_requisitions_org_ext
  ON pur_requisitions (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS pur_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio VARCHAR(30) NOT NULL,
  requisition_id UUID NULL REFERENCES pur_requisitions(id) ON DELETE SET NULL,
  supplier_id UUID NULL REFERENCES crm_suppliers(id) ON DELETE SET NULL,
  supplier_name VARCHAR(180) NOT NULL,
  warehouse_id UUID NULL REFERENCES ops_warehouses(id) ON DELETE SET NULL,
  order_date DATE NOT NULL,
  expected_date DATE NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'Emitida',
  currency VARCHAR(8) NOT NULL DEFAULT 'MXN',
  exchange_rate NUMERIC(18,6) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0),
  subtotal NUMERIC(18,2) NOT NULL CHECK (subtotal >= 0),
  tax_amount NUMERIC(18,2) NOT NULL CHECK (tax_amount >= 0),
  total NUMERIC(18,2) NOT NULL CHECK (total >= 0),
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, folio)
);

CREATE INDEX IF NOT EXISTS idx_pur_orders_org_updated
  ON pur_orders (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_pur_orders_org_supplier_status
  ON pur_orders (organization_id, supplier_id, status, order_date DESC)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_pur_orders_org_ext
  ON pur_orders (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS pur_receptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio VARCHAR(30) NOT NULL,
  purchase_order_id UUID NOT NULL REFERENCES pur_orders(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES ops_warehouses(id) ON DELETE RESTRICT,
  received_by VARCHAR(150) NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NULL,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, folio)
);

CREATE INDEX IF NOT EXISTS idx_pur_receptions_order
  ON pur_receptions (organization_id, purchase_order_id, received_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pur_receptions_org_ext
  ON pur_receptions (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS pur_supplier_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio VARCHAR(30) NOT NULL,
  purchase_order_id UUID NULL REFERENCES pur_orders(id) ON DELETE SET NULL,
  supplier_id UUID NULL REFERENCES crm_suppliers(id) ON DELETE SET NULL,
  supplier_name VARCHAR(180) NOT NULL,
  reason VARCHAR(80) NOT NULL,
  resolution VARCHAR(60) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'Solicitada',
  currency VARCHAR(8) NOT NULL DEFAULT 'MXN',
  total_credit NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (total_credit >= 0),
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  workflow_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, folio)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pur_supplier_returns_org_ext
  ON pur_supplier_returns (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;
