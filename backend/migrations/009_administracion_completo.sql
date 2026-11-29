-- ============================================================================
-- Migración 009: Módulo Administración Completo
-- Tablas cubiertas: admin_subsidiaries, admin_departments, admin_locations,
--                   admin_return_workflows, audit_logs
-- Compatible con PostgreSQL 16+ (Neon PostgreSQL & Docker PostgreSQL)
-- ============================================================================

-- 1. Llave foránea faltante entre admin_departments.location_id y admin_locations(id)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_admin_departments_location'
  ) THEN
    ALTER TABLE admin_departments
      ADD CONSTRAINT fk_admin_departments_location
      FOREIGN KEY (location_id) REFERENCES admin_locations(id) ON DELETE SET NULL;
  END IF;
END $$;

-- 2. Tabla de Flujos de Devoluciones (Clientes y Proveedores por Organización)
CREATE TABLE IF NOT EXISTS admin_return_workflows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE CASCADE,
  entity_kind VARCHAR(20) NOT NULL CHECK (entity_kind IN ('customer', 'supplier')),
  initial_status VARCHAR(80) NOT NULL,
  prevent_delete_after_settlement BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by VARCHAR(150) NOT NULL DEFAULT 'Sistema',
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, entity_kind)
);

CREATE INDEX IF NOT EXISTS idx_admin_return_workflows_org_kind
  ON admin_return_workflows (organization_id, entity_kind)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_return_workflows_org_ext
  ON admin_return_workflows (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- 3. Validación multi-tenant en Departamentos y Ubicaciones
CREATE OR REPLACE FUNCTION fn_admin_validate_department_tenant()
RETURNS TRIGGER AS $$
DECLARE
  sub_org UUID;
  loc_org UUID;
BEGIN
  IF NEW.subsidiary_id IS NOT NULL THEN
    SELECT organization_id INTO sub_org FROM admin_subsidiaries WHERE id = NEW.subsidiary_id AND deleted_at IS NULL;
    IF sub_org IS NULL OR sub_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la subsidiaria % no pertenece a la organización.', NEW.subsidiary_id
        USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.location_id IS NOT NULL THEN
    SELECT organization_id INTO loc_org FROM admin_locations WHERE id = NEW.location_id AND deleted_at IS NULL;
    IF loc_org IS NULL OR loc_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la ubicación % no pertenece a la organización.', NEW.location_id
        USING ERRCODE = '23503';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_admin_department_tenant ON admin_departments;
CREATE TRIGGER trg_admin_department_tenant
  BEFORE INSERT OR UPDATE OF organization_id, subsidiary_id, location_id
  ON admin_departments
  FOR EACH ROW
  EXECUTE FUNCTION fn_admin_validate_department_tenant();

CREATE OR REPLACE FUNCTION fn_admin_validate_location_tenant()
RETURNS TRIGGER AS $$
DECLARE
  sub_org UUID;
BEGIN
  IF NEW.subsidiary_id IS NOT NULL THEN
    SELECT organization_id INTO sub_org FROM admin_subsidiaries WHERE id = NEW.subsidiary_id AND deleted_at IS NULL;
    IF sub_org IS NULL OR sub_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la subsidiaria % no pertenece a la organización.', NEW.subsidiary_id
        USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_admin_location_tenant ON admin_locations;
CREATE TRIGGER trg_admin_location_tenant
  BEFORE INSERT OR UPDATE OF organization_id, subsidiary_id
  ON admin_locations
  FOR EACH ROW
  EXECUTE FUNCTION fn_admin_validate_location_tenant();

-- 4. Índices de alto rendimiento para Departamentos, Ubicaciones y Auditoría
CREATE INDEX IF NOT EXISTS idx_admin_departments_org_status
  ON admin_departments (organization_id, status, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_admin_departments_location
  ON admin_departments (organization_id, location_id)
  WHERE location_id IS NULL IS FALSE AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_admin_locations_org_status_type
  ON admin_locations (organization_id, status, type, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_cat_op_created
  ON audit_logs (organization_id, category, operation, created_at DESC);

-- 5. Trigger updated_at para admin_return_workflows y vista operativa de Administración
DROP TRIGGER IF EXISTS trg_touch_admin_return_workflows ON admin_return_workflows;
CREATE TRIGGER trg_touch_admin_return_workflows
  BEFORE UPDATE ON admin_return_workflows
  FOR EACH ROW
  EXECUTE FUNCTION fn_touch_updated_at();

CREATE OR REPLACE VIEW vw_admin_structure_summary AS
SELECT
  o.id AS organization_id,
  (SELECT COUNT(*)::int FROM admin_subsidiaries s WHERE s.organization_id = o.id AND s.deleted_at IS NULL) AS total_subsidiaries,
  (SELECT COUNT(*)::int FROM admin_subsidiaries s WHERE s.organization_id = o.id AND s.deleted_at IS NULL AND s.status = 'Activa') AS active_subsidiaries,
  (SELECT COUNT(*)::int FROM admin_departments d WHERE d.organization_id = o.id AND d.deleted_at IS NULL) AS total_departments,
  (SELECT COUNT(*)::int FROM admin_departments d WHERE d.organization_id = o.id AND d.deleted_at IS NULL AND d.status = 'Activo') AS active_departments,
  (SELECT COUNT(*)::int FROM admin_locations l WHERE l.organization_id = o.id AND l.deleted_at IS NULL) AS total_locations,
  (SELECT COUNT(*)::int FROM admin_locations l WHERE l.organization_id = o.id AND l.deleted_at IS NULL AND l.status = 'Activa') AS active_locations,
  (SELECT COUNT(*)::int FROM admin_return_workflows w WHERE w.organization_id = o.id AND w.deleted_at IS NULL) AS configured_return_workflows
FROM core_organizations o
WHERE o.deleted_at IS NULL;

-- 6. Semillas idempotentes de Flujos de Devoluciones estándar para DEFAULT_ORG_ID
INSERT INTO admin_return_workflows (
  id, organization_id, entity_kind, initial_status, prevent_delete_after_settlement, updated_by, steps
)
VALUES
  (
    'f1a00001-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    'customer',
    'Solicitada',
    TRUE,
    'Sistema (Estándar)',
    '[
      {"status":"Solicitada","enabled":true,"isFinalState":false,"requiresApproval":false,"approverRole":"Cualquier editor","approvalThresholdAmount":0,"requireNotesOnEntry":false,"allowedNextStatuses":["En tránsito a almacén","Recibida en almacén","Rechazada"]},
      {"status":"En tránsito a almacén","enabled":true,"isFinalState":false,"requiresApproval":false,"approverRole":"Operaciones","approvalThresholdAmount":0,"requireNotesOnEntry":false,"allowedNextStatuses":["Recibida en almacén","Rechazada"]},
      {"status":"Recibida en almacén","enabled":true,"isFinalState":false,"requiresApproval":false,"approverRole":"Operaciones","approvalThresholdAmount":0,"requireNotesOnEntry":false,"allowedNextStatuses":["Nota de crédito emitida","Rechazada"]},
      {"status":"Nota de crédito emitida","enabled":true,"isFinalState":true,"requiresApproval":true,"approverRole":"Finanzas","approvalThresholdAmount":0,"requireNotesOnEntry":false,"allowedNextStatuses":[]},
      {"status":"Rechazada","enabled":true,"isFinalState":true,"requiresApproval":true,"approverRole":"Administrador","approvalThresholdAmount":0,"requireNotesOnEntry":true,"allowedNextStatuses":[]}
    ]'::jsonb
  ),
  (
    'f1a00001-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000001',
    'supplier',
    'Borrador',
    TRUE,
    'Sistema (Estándar)',
    '[
      {"status":"Borrador","enabled":true,"isFinalState":false,"requiresApproval":false,"approverRole":"Cualquier editor","approvalThresholdAmount":0,"requireNotesOnEntry":false,"requireDocumentRefOnEntry":false,"allowedNextStatuses":["Autorizada por proveedor","Enviada a proveedor","Cancelada"]},
      {"status":"Autorizada por proveedor","enabled":true,"isFinalState":false,"requiresApproval":false,"approverRole":"Operaciones","approvalThresholdAmount":0,"requireNotesOnEntry":false,"requireDocumentRefOnEntry":false,"allowedNextStatuses":["Enviada a proveedor","Cancelada"]},
      {"status":"Enviada a proveedor","enabled":true,"isFinalState":false,"requiresApproval":false,"approverRole":"Operaciones","approvalThresholdAmount":0,"requireNotesOnEntry":false,"requireDocumentRefOnEntry":false,"allowedNextStatuses":["Acreditada / compensada","Cancelada"]},
      {"status":"Acreditada / compensada","enabled":true,"isFinalState":true,"requiresApproval":true,"approverRole":"Finanzas","approvalThresholdAmount":0,"requireNotesOnEntry":false,"requireDocumentRefOnEntry":false,"allowedNextStatuses":[]},
      {"status":"Cancelada","enabled":true,"isFinalState":true,"requiresApproval":true,"approverRole":"Administrador","approvalThresholdAmount":0,"requireNotesOnEntry":true,"requireDocumentRefOnEntry":false,"allowedNextStatuses":[]}
    ]'::jsonb
  )
ON CONFLICT (organization_id, entity_kind) DO NOTHING;
