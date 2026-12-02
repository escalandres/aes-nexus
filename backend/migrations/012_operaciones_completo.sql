-- ============================================================================
-- Migración 012: Módulo de Operaciones Completo
-- Cubre: Almacenes (ops_warehouses), Inventario (ops_inventory),
--        Kardex de Movimientos (ops_stock_movements), Traslados (ops_transfers),
--        Entregas y Despachos (ops_shipments), Integridad Referencial Multi-Tenant,
--        Índices y Vistas Operativas
-- Compatible con PostgreSQL 16+ (Neon PostgreSQL & Docker PostgreSQL)
-- ============================================================================

-- 1. Enriquecimiento de ops_warehouses
ALTER TABLE ops_warehouses ADD COLUMN IF NOT EXISTS location_type VARCHAR(60) NULL;
ALTER TABLE ops_warehouses ADD COLUMN IF NOT EXISTS city VARCHAR(100) NULL;
ALTER TABLE ops_warehouses ADD COLUMN IF NOT EXISTS state VARCHAR(100) NULL;
ALTER TABLE ops_warehouses ADD COLUMN IF NOT EXISTS address TEXT NULL;
ALTER TABLE ops_warehouses ADD COLUMN IF NOT EXISTS capacity_percentage INT NOT NULL DEFAULT 50;
ALTER TABLE ops_warehouses ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ops_warehouses ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE ops_warehouses DROP CONSTRAINT IF EXISTS ops_warehouses_capacity_check;
ALTER TABLE ops_warehouses
  ADD CONSTRAINT ops_warehouses_capacity_check
  CHECK (capacity_percentage >= 0 AND capacity_percentage <= 100);

-- 2. Enriquecimiento de ops_inventory
ALTER TABLE ops_inventory ADD COLUMN IF NOT EXISTS product_name VARCHAR(200) NULL;
ALTER TABLE ops_inventory ADD COLUMN IF NOT EXISTS category VARCHAR(100) NULL;
ALTER TABLE ops_inventory ADD COLUMN IF NOT EXISTS warehouse_name VARCHAR(180) NULL;
ALTER TABLE ops_inventory ADD COLUMN IF NOT EXISTS in_transit_quantity NUMERIC(18,4) NOT NULL DEFAULT 0;
ALTER TABLE ops_inventory ADD COLUMN IF NOT EXISTS unit_of_measure VARCHAR(32) NOT NULL DEFAULT 'Pza';
ALTER TABLE ops_inventory ADD COLUMN IF NOT EXISTS location_bin VARCHAR(80) NULL;

ALTER TABLE ops_inventory DROP CONSTRAINT IF EXISTS ops_inventory_in_transit_check;
ALTER TABLE ops_inventory
  ADD CONSTRAINT ops_inventory_in_transit_check
  CHECK (in_transit_quantity >= 0);

-- 3. Enriquecimiento de ops_stock_movements (Kardex)
ALTER TABLE ops_stock_movements ADD COLUMN IF NOT EXISTS movement_date TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE ops_stock_movements ADD COLUMN IF NOT EXISTS sku VARCHAR(64) NULL;
ALTER TABLE ops_stock_movements ADD COLUMN IF NOT EXISTS product_name VARCHAR(200) NULL;
ALTER TABLE ops_stock_movements ADD COLUMN IF NOT EXISTS source_warehouse_name VARCHAR(180) NULL;
ALTER TABLE ops_stock_movements ADD COLUMN IF NOT EXISTS target_warehouse_id UUID NULL REFERENCES ops_warehouses(id) ON DELETE SET NULL;
ALTER TABLE ops_stock_movements ADD COLUMN IF NOT EXISTS target_warehouse_name VARCHAR(180) NULL;
ALTER TABLE ops_stock_movements ADD COLUMN IF NOT EXISTS reason TEXT NULL;

ALTER TABLE ops_stock_movements DROP CONSTRAINT IF EXISTS ops_stock_movements_type_check;
ALTER TABLE ops_stock_movements
  ADD CONSTRAINT ops_stock_movements_type_check
  CHECK (movement_type IN ('Entrada', 'Salida', 'Transferencia', 'Ajuste'));

-- 4. Enriquecimiento de ops_transfers (Traslados entre almacenes)
CREATE TABLE IF NOT EXISTS ops_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio VARCHAR(30) NOT NULL,
  from_warehouse_id UUID NOT NULL REFERENCES ops_warehouses(id),
  to_warehouse_id UUID NOT NULL REFERENCES ops_warehouses(id),
  status VARCHAR(24) NOT NULL DEFAULT 'Solicitado',
  transfer_mode VARCHAR(24) NOT NULL DEFAULT 'Estándar',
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

ALTER TABLE ops_transfers ADD COLUMN IF NOT EXISTS transfer_date DATE NOT NULL DEFAULT CURRENT_DATE;
ALTER TABLE ops_transfers ADD COLUMN IF NOT EXISTS expected_arrival DATE NULL;
ALTER TABLE ops_transfers ADD COLUMN IF NOT EXISTS completed_date DATE NULL;
ALTER TABLE ops_transfers ADD COLUMN IF NOT EXISTS source_warehouse_name VARCHAR(180) NULL;
ALTER TABLE ops_transfers ADD COLUMN IF NOT EXISTS target_warehouse_name VARCHAR(180) NULL;
ALTER TABLE ops_transfers ADD COLUMN IF NOT EXISTS carrier_or_method VARCHAR(120) NOT NULL DEFAULT 'Mensajería interna';
ALTER TABLE ops_transfers ADD COLUMN IF NOT EXISTS responsible_user VARCHAR(150) NOT NULL DEFAULT 'Sistema';
ALTER TABLE ops_transfers ADD COLUMN IF NOT EXISTS total_units NUMERIC(18,4) NOT NULL DEFAULT 0;
ALTER TABLE ops_transfers ADD COLUMN IF NOT EXISTS total_value NUMERIC(18,2) NOT NULL DEFAULT 0;

ALTER TABLE ops_transfers DROP CONSTRAINT IF EXISTS ops_transfers_status_check;
ALTER TABLE ops_transfers
  ADD CONSTRAINT ops_transfers_status_check
  CHECK (status IN ('Solicitado', 'En tránsito', 'Completado', 'Completada', 'Cancelado', 'Cancelada'));

ALTER TABLE ops_transfers DROP CONSTRAINT IF EXISTS ops_transfers_different_warehouses_check;
ALTER TABLE ops_transfers
  ADD CONSTRAINT ops_transfers_different_warehouses_check
  CHECK (from_warehouse_id <> to_warehouse_id);

-- 5. Enriquecimiento de ops_shipments (Entregas y despachos)
CREATE TABLE IF NOT EXISTS ops_shipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  folio VARCHAR(30) NOT NULL,
  order_id UUID NULL REFERENCES sal_orders(id) ON DELETE SET NULL,
  warehouse_id UUID NULL REFERENCES ops_warehouses(id) ON DELETE SET NULL,
  carrier VARCHAR(120) NOT NULL,
  tracking_number VARCHAR(120) NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'Preparando',
  shipped_at TIMESTAMPTZ NULL,
  delivered_at TIMESTAMPTZ NULL,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, folio)
);

ALTER TABLE ops_shipments ADD COLUMN IF NOT EXISTS order_folio VARCHAR(30) NULL;
ALTER TABLE ops_shipments ADD COLUMN IF NOT EXISTS client_id UUID NULL REFERENCES crm_clients(id) ON DELETE SET NULL;
ALTER TABLE ops_shipments ADD COLUMN IF NOT EXISTS client_company VARCHAR(180) NULL;
ALTER TABLE ops_shipments ADD COLUMN IF NOT EXISTS client_name VARCHAR(180) NULL;
ALTER TABLE ops_shipments ADD COLUMN IF NOT EXISTS warehouse_name VARCHAR(180) NULL;
ALTER TABLE ops_shipments ADD COLUMN IF NOT EXISTS shipping_date DATE NOT NULL DEFAULT CURRENT_DATE;
ALTER TABLE ops_shipments ADD COLUMN IF NOT EXISTS estimated_delivery DATE NULL;
ALTER TABLE ops_shipments ADD COLUMN IF NOT EXISTS actual_delivery_date DATE NULL;
ALTER TABLE ops_shipments ADD COLUMN IF NOT EXISTS address TEXT NULL;
ALTER TABLE ops_shipments ADD COLUMN IF NOT EXISTS packages INT NOT NULL DEFAULT 1;
ALTER TABLE ops_shipments ADD COLUMN IF NOT EXISTS notes TEXT NULL;

ALTER TABLE ops_shipments DROP CONSTRAINT IF EXISTS ops_shipments_status_check;
ALTER TABLE ops_shipments
  ADD CONSTRAINT ops_shipments_status_check
  CHECK (status IN ('Preparando', 'En ruta', 'Entregado', 'Devuelto'));

ALTER TABLE ops_shipments DROP CONSTRAINT IF EXISTS ops_shipments_packages_check;
ALTER TABLE ops_shipments
  ADD CONSTRAINT ops_shipments_packages_check
  CHECK (packages >= 1);

-- 6. Integridad Referencial Multi-Tenant (Triggers BEFORE INSERT/UPDATE)
CREATE OR REPLACE FUNCTION fn_ops_validate_warehouse_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  IF NEW.location_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM admin_locations WHERE id = NEW.location_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la ubicación % no pertenece a la organización.', NEW.location_id
        USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ops_warehouse_tenant ON ops_warehouses;
CREATE TRIGGER trg_ops_warehouse_tenant
  BEFORE INSERT OR UPDATE OF organization_id, location_id
  ON ops_warehouses
  FOR EACH ROW
  EXECUTE FUNCTION fn_ops_validate_warehouse_tenant();

CREATE OR REPLACE FUNCTION fn_ops_validate_inventory_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  SELECT organization_id INTO ref_org FROM sal_catalog_items WHERE id = NEW.product_id AND deleted_at IS NULL;
  IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Violación multi-tenant: el producto % no pertenece a la organización.', NEW.product_id
      USING ERRCODE = '23503';
  END IF;

  SELECT organization_id INTO ref_org FROM ops_warehouses WHERE id = NEW.warehouse_id AND deleted_at IS NULL;
  IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Violación multi-tenant: el almacén % no pertenece a la organización.', NEW.warehouse_id
      USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ops_inventory_tenant ON ops_inventory;
CREATE TRIGGER trg_ops_inventory_tenant
  BEFORE INSERT OR UPDATE OF organization_id, product_id, warehouse_id
  ON ops_inventory
  FOR EACH ROW
  EXECUTE FUNCTION fn_ops_validate_inventory_tenant();

CREATE OR REPLACE FUNCTION fn_ops_validate_stock_movement_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  SELECT organization_id INTO ref_org FROM sal_catalog_items WHERE id = NEW.product_id AND deleted_at IS NULL;
  IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Violación multi-tenant: el producto % no pertenece a la organización.', NEW.product_id
      USING ERRCODE = '23503';
  END IF;

  SELECT organization_id INTO ref_org FROM ops_warehouses WHERE id = NEW.warehouse_id AND deleted_at IS NULL;
  IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Violación multi-tenant: el almacén origen % no pertenece a la organización.', NEW.warehouse_id
      USING ERRCODE = '23503';
  END IF;

  IF NEW.target_warehouse_id IS NOT NULL THEN
    SELECT organization_id INTO ref_org FROM ops_warehouses WHERE id = NEW.target_warehouse_id AND deleted_at IS NULL;
    IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el almacén destino % no pertenece a la organización.', NEW.target_warehouse_id
        USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ops_stock_movement_tenant ON ops_stock_movements;
CREATE TRIGGER trg_ops_stock_movement_tenant
  BEFORE INSERT OR UPDATE OF organization_id, product_id, warehouse_id, target_warehouse_id
  ON ops_stock_movements
  FOR EACH ROW
  EXECUTE FUNCTION fn_ops_validate_stock_movement_tenant();

CREATE OR REPLACE FUNCTION fn_ops_validate_transfer_tenant()
RETURNS TRIGGER AS $$
DECLARE
  ref_org UUID;
BEGIN
  SELECT organization_id INTO ref_org FROM ops_warehouses WHERE id = NEW.from_warehouse_id AND deleted_at IS NULL;
  IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Violación multi-tenant: el almacén origen % no pertenece a la organización.', NEW.from_warehouse_id
      USING ERRCODE = '23503';
  END IF;

  SELECT organization_id INTO ref_org FROM ops_warehouses WHERE id = NEW.to_warehouse_id AND deleted_at IS NULL;
  IF ref_org IS NULL OR ref_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Violación multi-tenant: el almacén destino % no pertenece a la organización.', NEW.to_warehouse_id
      USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ops_transfer_tenant ON ops_transfers;
CREATE TRIGGER trg_ops_transfer_tenant
  BEFORE INSERT OR UPDATE OF organization_id, from_warehouse_id, to_warehouse_id
  ON ops_transfers
  FOR EACH ROW
  EXECUTE FUNCTION fn_ops_validate_transfer_tenant();

CREATE OR REPLACE FUNCTION fn_ops_validate_shipment_tenant()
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

DROP TRIGGER IF EXISTS trg_ops_shipment_tenant ON ops_shipments;
CREATE TRIGGER trg_ops_shipment_tenant
  BEFORE INSERT OR UPDATE OF organization_id, order_id, client_id, warehouse_id
  ON ops_shipments
  FOR EACH ROW
  EXECUTE FUNCTION fn_ops_validate_shipment_tenant();

-- 7. Índices Operativos de Alto Rendimiento
CREATE INDEX IF NOT EXISTS idx_ops_stock_movements_org_date
  ON ops_stock_movements (organization_id, movement_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ops_transfers_org_status_date
  ON ops_transfers (organization_id, status, transfer_date DESC)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ops_transfers_org_ext
  ON ops_transfers (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ops_shipments_org_status_date
  ON ops_shipments (organization_id, status, shipping_date DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ops_shipments_org_order
  ON ops_shipments (organization_id, order_id)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ops_shipments_org_ext
  ON ops_shipments (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 8. Triggers updated_at para tablas de Operaciones
DROP TRIGGER IF EXISTS trg_touch_ops_transfers ON ops_transfers;
CREATE TRIGGER trg_touch_ops_transfers
  BEFORE UPDATE ON ops_transfers
  FOR EACH ROW
  EXECUTE FUNCTION fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_touch_ops_shipments ON ops_shipments;
CREATE TRIGGER trg_touch_ops_shipments
  BEFORE UPDATE ON ops_shipments
  FOR EACH ROW
  EXECUTE FUNCTION fn_touch_updated_at();

-- 9. Vista Operativa de Resumen por Almacén y Organización
CREATE OR REPLACE VIEW vw_operations_summary AS
SELECT
  o.id AS organization_id,
  (SELECT COUNT(*) FROM ops_warehouses w WHERE w.organization_id = o.id AND w.deleted_at IS NULL AND w.active = TRUE) AS active_warehouses_count,
  (SELECT COUNT(*) FROM ops_inventory i WHERE i.organization_id = o.id AND i.deleted_at IS NULL) AS inventory_sku_locations,
  COALESCE((SELECT SUM(i.stock_quantity) FROM ops_inventory i WHERE i.organization_id = o.id AND i.deleted_at IS NULL), 0) AS total_stock_units,
  COALESCE((SELECT SUM(i.reserved_quantity) FROM ops_inventory i WHERE i.organization_id = o.id AND i.deleted_at IS NULL), 0) AS total_reserved_units,
  COALESCE((SELECT SUM(i.in_transit_quantity) FROM ops_inventory i WHERE i.organization_id = o.id AND i.deleted_at IS NULL), 0) AS total_in_transit_units,
  COALESCE((SELECT SUM(i.stock_quantity * i.unit_cost) FROM ops_inventory i WHERE i.organization_id = o.id AND i.deleted_at IS NULL), 0) AS total_inventory_valuation,
  (SELECT COUNT(*) FROM ops_inventory i WHERE i.organization_id = o.id AND i.deleted_at IS NULL AND (i.stock_quantity - i.reserved_quantity) <= i.min_stock) AS low_stock_alerts_count,
  (SELECT COUNT(*) FROM ops_transfers t WHERE t.organization_id = o.id AND t.deleted_at IS NULL AND t.status = 'En tránsito') AS transfers_in_transit_count,
  (SELECT COUNT(*) FROM ops_shipments s WHERE s.organization_id = o.id AND s.deleted_at IS NULL AND s.status IN ('Preparando', 'En ruta')) AS active_shipments_count
FROM core_organizations o;

-- 10. Semillas Idempotentes Base de Operaciones (DEFAULT_ORG_ID)
UPDATE ops_warehouses
SET
  city = COALESCE(city, 'Monterrey'),
  state = COALESCE(state, 'Nuevo León'),
  address = COALESCE(address, 'Av. Ignacio Morones Prieto 2110, Centro'),
  capacity_percentage = 64,
  is_default = TRUE,
  active = TRUE,
  location_type = COALESCE(location_type, 'Almacén / Bodega')
WHERE id = '1da00001-0000-4000-8000-000000000001'
  AND organization_id = '00000000-0000-4000-8000-000000000001';

INSERT INTO ops_warehouses (
  id, organization_id, code, name, location_id, location_type, city, state, address, capacity_percentage, is_default, active, manager, status
)
VALUES (
  '1da00001-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000001',
  'ALM-CDMX',
  'Almacén Central Vallejo',
  NULL,
  'Almacén / Bodega',
  'Ciudad de México',
  'CDMX',
  'Calz. Vallejo 1020, Bodega 4, Azcapotzalco',
  72,
  FALSE,
  TRUE,
  'Andrea Morales Escala',
  'Activo'
)
ON CONFLICT (organization_id, code) DO NOTHING;

INSERT INTO ops_transfers (
  id, organization_id, folio, transfer_date, expected_arrival, completed_date,
  from_warehouse_id, source_warehouse_name, to_warehouse_id, target_warehouse_name,
  status, transfer_mode, carrier_or_method, responsible_user, total_units, total_value, items, notes
)
VALUES (
  '1ba00001-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'TRF-2026-001',
  '2026-11-04',
  '2026-11-05',
  '2026-11-05',
  '1da00001-0000-4000-8000-000000000001',
  'Almacén Central Monterrey',
  '1da00001-0000-4000-8000-000000000002',
  'Almacén Central Vallejo',
  'Completado',
  'Inmediato',
  'Mensajería interna',
  'Andrea Morales Escala',
  2,
  16400.00,
  '[{"productId":"16a00001-0000-4000-8000-000000000001","sku":"HW-POS-100","name":"Terminal Punto de Venta Pro X1","unitOfMeasure":"Pieza","quantity":2,"unitCost":8200,"sourceBin":"Rack A-01","targetBin":"Recepción CDMX"}]'::jsonb,
  'Rebalanceo inicial de hardware POS entre Monterrey y CDMX.'
)
ON CONFLICT (organization_id, folio) DO NOTHING;

INSERT INTO ops_shipments (
  id, organization_id, folio, order_id, order_folio, client_id, client_company, client_name,
  warehouse_id, warehouse_name, carrier, tracking_number, status,
  shipping_date, estimated_delivery, address, packages, notes
)
VALUES (
  '1a200001-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'DESP-2026-001',
  NULL,
  'PED-2026-001',
  'c1a00001-0000-4000-8000-000000000001',
  'Grupo Industrial Regio S.A. de C.V.',
  'Laura Garza Montemayor',
  '1da00001-0000-4000-8000-000000000001',
  'Almacén Central Monterrey',
  'Logística del Valle',
  'LV-MTY-882104',
  'En ruta',
  '2026-11-06',
  '2026-11-10',
  'Av. Constitución 1450 Pte., Centro, Monterrey, N.L.',
  2,
  '2 cajas selladas con hardware POS y documentación de entrega.'
)
ON CONFLICT (organization_id, folio) DO NOTHING;
