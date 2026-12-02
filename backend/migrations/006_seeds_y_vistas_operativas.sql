-- ============================================================================
-- Migración 006: Vistas Operativas, Triggers updated_at y Datos Semilla Base
-- ============================================================================

-- Vistas operativas para consultas rápidas de inventario, ventas, compras y sync externo
CREATE OR REPLACE VIEW vw_inventory_availability AS
SELECT
  i.id,
  i.organization_id,
  i.product_id,
  p.sku,
  p.name AS product_name,
  p.category,
  i.warehouse_id,
  w.code AS warehouse_code,
  w.name AS warehouse_name,
  i.stock_quantity,
  i.reserved_quantity,
  (i.stock_quantity - i.reserved_quantity) AS available_quantity,
  i.min_stock,
  ((i.stock_quantity - i.reserved_quantity) <= i.min_stock) AS below_min_stock,
  i.unit_cost,
  ((i.stock_quantity - i.reserved_quantity) * i.unit_cost) AS inventory_value,
  i.external_id,
  i.external_source,
  i.external_synced_at,
  i.updated_at
FROM ops_inventory i
INNER JOIN sal_catalog_items p ON p.id = i.product_id
INNER JOIN ops_warehouses w ON w.id = i.warehouse_id
WHERE i.deleted_at IS NULL
  AND p.deleted_at IS NULL
  AND w.deleted_at IS NULL;

CREATE OR REPLACE VIEW vw_external_id_directory AS
SELECT
  m.organization_id,
  m.entity_type,
  m.entity_id,
  m.external_system,
  m.external_id,
  m.sync_direction,
  m.last_synced_at,
  m.external_url
FROM int_external_id_mappings m;

-- Triggers automáticos de updated_at en tablas principales con mutación frecuente
DO $$
DECLARE
  tbl TEXT;
  target_tables TEXT[] := ARRAY[
    'core_organizations', 'core_users', 'core_organization_memberships', 'cfg_roles',
    'admin_subsidiaries', 'admin_departments', 'admin_locations',
    'crm_clients', 'crm_suppliers', 'crm_employees',
    'sal_catalog_items', 'sal_quotes', 'sal_orders',
    'ops_warehouses', 'ops_inventory', 'pur_requisitions', 'pur_orders', 'pur_supplier_returns',
    'int_external_id_mappings'
  ];
BEGIN
  FOREACH tbl IN ARRAY target_tables LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_touch_%I ON %I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_touch_%I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();',
      tbl, tbl
    );
  END LOOP;
END $$;

-- Seed idempotente de organización base y almacén inicial (compatible con DEFAULT_ORG_ID)
INSERT INTO core_organizations (id, slug, name, status, plan_tier, reporting_currency)
VALUES (
  '00000000-0000-4000-8000-000000000001',
  'brujula-estudio',
  'Brújula Estudio S.A. de C.V.',
  'active',
  'Enterprise',
  'MXN'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO admin_subsidiaries (
  id, organization_id, code, legal_name, trade_name, tax_id, country, currency, status, is_headquarters
)
VALUES (
  'e1a00001-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'EMP-MTY',
  'Brújula Estudio S.A. de C.V.',
  'Brújula Estudio Matriz',
  'BES180522MN4',
  'México',
  'MXN',
  'Activa',
  TRUE
)
ON CONFLICT (organization_id, code) DO NOTHING;

INSERT INTO admin_locations (
  id, organization_id, code, name, type, city, state, address, subsidiary_id, status
)
VALUES (
  'l1a00001-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'SUC-MTY',
  'Matriz Monterrey Centro',
  'Sucursal',
  'Monterrey',
  'Nuevo León',
  'Av. Ignacio Morones Prieto 2110',
  'e1a00001-0000-4000-8000-000000000001',
  'Activa'
)
ON CONFLICT (organization_id, code) DO NOTHING;

INSERT INTO ops_warehouses (
  id, organization_id, code, name, location_id, manager, status
)
VALUES (
  'w1a00001-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'ALM-CENT',
  'Almacén Central Monterrey',
  'l1a00001-0000-4000-8000-000000000001',
  'Gerencia de Operaciones',
  'Activo'
)
ON CONFLICT (organization_id, code) DO NOTHING;
