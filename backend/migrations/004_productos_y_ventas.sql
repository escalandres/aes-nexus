-- ============================================================================
-- Migración 004: Productos / Catálogo y Ventas (Cotizaciones y Pedidos)
-- Módulos: /api/v1/productos, /api/v1/sales/catalog, /sales/quotes, /sales/orders
-- ============================================================================

CREATE TABLE IF NOT EXISTS sal_catalog_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  sku VARCHAR(64) NOT NULL,
  name VARCHAR(200) NOT NULL,
  item_type VARCHAR(20) NOT NULL CHECK (item_type IN ('Producto', 'Servicio')),
  category VARCHAR(80) NOT NULL,
  unit VARCHAR(32) NOT NULL DEFAULT 'Pieza',
  unit_price NUMERIC(18,4) NOT NULL CHECK (unit_price >= 0),
  cost_price NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  tax_rate NUMERIC(7,4) NOT NULL DEFAULT 16 CHECK (tax_rate >= 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'MXN',
  billing_model VARCHAR(24) NOT NULL DEFAULT 'Único' CHECK (billing_model IN ('Único', 'Recurrente')),
  status VARCHAR(20) NOT NULL DEFAULT 'Activo' CHECK (status IN ('Activo', 'Inactivo')),
  track_inventory BOOLEAN NOT NULL DEFAULT TRUE,
  description TEXT NULL,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, sku)
);

CREATE INDEX IF NOT EXISTS idx_sal_catalog_items_org_updated
  ON sal_catalog_items (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sal_catalog_items_org_category
  ON sal_catalog_items (organization_id, category, status)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_sal_catalog_items_org_ext
  ON sal_catalog_items (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS sal_quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio VARCHAR(30) NOT NULL,
  client_id UUID NULL REFERENCES crm_clients(id) ON DELETE SET NULL,
  client_name VARCHAR(180) NOT NULL,
  issue_date DATE NOT NULL,
  valid_until DATE NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'Borrador'
    CHECK (status IN ('Borrador', 'Enviada', 'Aprobada', 'Rechazada', 'Convertida')),
  currency VARCHAR(8) NOT NULL DEFAULT 'MXN',
  exchange_rate NUMERIC(18,6) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0),
  subtotal NUMERIC(18,2) NOT NULL CHECK (subtotal >= 0),
  tax_amount NUMERIC(18,2) NOT NULL CHECK (tax_amount >= 0),
  total NUMERIC(18,2) NOT NULL CHECK (total >= 0),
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

CREATE INDEX IF NOT EXISTS idx_sal_quotes_org_updated
  ON sal_quotes (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sal_quotes_org_client
  ON sal_quotes (organization_id, client_id, status)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_sal_quotes_org_ext
  ON sal_quotes (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS sal_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio VARCHAR(30) NOT NULL,
  quote_id UUID NULL REFERENCES sal_quotes(id) ON DELETE SET NULL,
  client_id UUID NULL REFERENCES crm_clients(id) ON DELETE SET NULL,
  client_name VARCHAR(180) NOT NULL,
  order_date DATE NOT NULL,
  delivery_date DATE NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'Confirmado'
    CHECK (status IN ('Pendiente', 'Confirmado', 'En preparación', 'Entregado', 'Cancelado')),
  currency VARCHAR(8) NOT NULL DEFAULT 'MXN',
  exchange_rate NUMERIC(18,6) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0),
  subtotal NUMERIC(18,2) NOT NULL CHECK (subtotal >= 0),
  tax_amount NUMERIC(18,2) NOT NULL CHECK (tax_amount >= 0),
  total NUMERIC(18,2) NOT NULL CHECK (total >= 0),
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

CREATE INDEX IF NOT EXISTS idx_sal_orders_org_updated
  ON sal_orders (organization_id, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sal_orders_org_client_date
  ON sal_orders (organization_id, client_id, order_date DESC)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_sal_orders_org_ext
  ON sal_orders (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;
