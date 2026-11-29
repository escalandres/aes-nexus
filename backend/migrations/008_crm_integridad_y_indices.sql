-- ============================================================================
-- Migración 008: Integridad Referencial Multi-Tenant e Índices Eficientes CRM
-- Tablas cubiertas: crm_clients, crm_suppliers, crm_supplier_bank_accounts,
--                   crm_opportunities, crm_activities
-- Compatible con PostgreSQL 16+ (Neon PostgreSQL & Docker PostgreSQL)
-- ============================================================================

-- 1. Unicidades compuestas por tenant (soporte a llaves compuestas y JOINs multi-tenant)
CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_clients_org_id
  ON crm_clients (organization_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_suppliers_org_id
  ON crm_suppliers (organization_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_opportunities_org_id
  ON crm_opportunities (organization_id, id);

-- Códigos únicos por organización (cuando están asignados y el registro no está borrado)
CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_clients_org_code
  ON crm_clients (organization_id, UPPER(client_code))
  WHERE client_code IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_suppliers_org_code
  ON crm_suppliers (organization_id, UPPER(vendor_code))
  WHERE vendor_code IS NOT NULL AND deleted_at IS NULL;

-- 2. Restricciones de integridad de dominio (idempotentes)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_crm_clients_nonempty_identity') THEN
    ALTER TABLE crm_clients
      ADD CONSTRAINT chk_crm_clients_nonempty_identity
      CHECK (
        char_length(TRIM(company)) > 0
        AND char_length(TRIM(name)) > 0
        AND char_length(TRIM(email)) > 0
        AND char_length(TRIM(currency)) BETWEEN 3 AND 8
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_crm_suppliers_nonempty_identity') THEN
    ALTER TABLE crm_suppliers
      ADD CONSTRAINT chk_crm_suppliers_nonempty_identity
      CHECK (
        char_length(TRIM(company)) > 0
        AND char_length(TRIM(name)) > 0
        AND char_length(TRIM(email)) > 0
        AND char_length(TRIM(currency)) BETWEEN 3 AND 8
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_crm_supplier_bank_accounts_nonempty') THEN
    ALTER TABLE crm_supplier_bank_accounts
      ADD CONSTRAINT chk_crm_supplier_bank_accounts_nonempty
      CHECK (
        char_length(TRIM(alias)) > 0
        AND char_length(TRIM(bank_name)) > 0
        AND char_length(TRIM(currency)) BETWEEN 3 AND 8
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_crm_opportunities_nonempty') THEN
    ALTER TABLE crm_opportunities
      ADD CONSTRAINT chk_crm_opportunities_nonempty
      CHECK (
        char_length(TRIM(title)) > 0
        AND char_length(TRIM(company)) > 0
        AND char_length(TRIM(owner_name)) > 0
        AND char_length(TRIM(currency)) BETWEEN 3 AND 8
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_crm_activities_nonempty') THEN
    ALTER TABLE crm_activities
      ADD CONSTRAINT chk_crm_activities_nonempty
      CHECK (
        char_length(TRIM(title)) > 0
        AND char_length(TRIM(assignee)) > 0
      );
  END IF;
END $$;

-- 3. Integridad referencial estricta entre entidades del mismo tenant (organization_id)
-- Evita enlaces cruzados entre organizaciones distintas sin impedir soft-delete ni ON DELETE SET NULL.
CREATE OR REPLACE FUNCTION fn_crm_validate_supplier_bank_account_tenant()
RETURNS TRIGGER AS $$
DECLARE
  supplier_org UUID;
  supplier_deleted TIMESTAMPTZ;
BEGIN
  SELECT organization_id, deleted_at
    INTO supplier_org, supplier_deleted
  FROM crm_suppliers
  WHERE id = NEW.supplier_id;

  IF supplier_org IS NULL THEN
    RAISE EXCEPTION 'El proveedor % no existe para la cuenta bancaria.', NEW.supplier_id
      USING ERRCODE = '23503';
  END IF;

  IF supplier_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Violación multi-tenant: el proveedor % pertenece a otra organización.', NEW.supplier_id
      USING ERRCODE = '23503';
  END IF;

  IF TG_OP = 'INSERT' AND supplier_deleted IS NOT NULL THEN
    RAISE EXCEPTION 'No se puede asociar una cuenta bancaria a un proveedor dado de baja (%).', NEW.supplier_id
      USING ERRCODE = '23503';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_crm_supplier_bank_account_tenant ON crm_supplier_bank_accounts;
CREATE TRIGGER trg_crm_supplier_bank_account_tenant
  BEFORE INSERT OR UPDATE OF organization_id, supplier_id
  ON crm_supplier_bank_accounts
  FOR EACH ROW
  EXECUTE FUNCTION fn_crm_validate_supplier_bank_account_tenant();

CREATE OR REPLACE FUNCTION fn_crm_validate_opportunity_tenant()
RETURNS TRIGGER AS $$
DECLARE
  client_org UUID;
  client_deleted TIMESTAMPTZ;
BEGIN
  IF NEW.client_id IS NOT NULL THEN
    SELECT organization_id, deleted_at
      INTO client_org, client_deleted
    FROM crm_clients
    WHERE id = NEW.client_id;

    IF client_org IS NULL THEN
      RAISE EXCEPTION 'El cliente % no existe para la oportunidad.', NEW.client_id
        USING ERRCODE = '23503';
    END IF;

    IF client_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el cliente % pertenece a otra organización.', NEW.client_id
        USING ERRCODE = '23503';
    END IF;

    IF (TG_OP = 'INSERT' OR NEW.client_id IS DISTINCT FROM OLD.client_id) AND client_deleted IS NOT NULL THEN
      RAISE EXCEPTION 'No se puede vincular una oportunidad a un cliente dado de baja (%).', NEW.client_id
        USING ERRCODE = '23503';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_crm_opportunity_tenant ON crm_opportunities;
CREATE TRIGGER trg_crm_opportunity_tenant
  BEFORE INSERT OR UPDATE OF organization_id, client_id
  ON crm_opportunities
  FOR EACH ROW
  EXECUTE FUNCTION fn_crm_validate_opportunity_tenant();

CREATE OR REPLACE FUNCTION fn_crm_validate_activity_tenant()
RETURNS TRIGGER AS $$
DECLARE
  client_org UUID;
  client_deleted TIMESTAMPTZ;
  opp_org UUID;
  opp_client UUID;
  opp_deleted TIMESTAMPTZ;
BEGIN
  IF NEW.client_id IS NOT NULL THEN
    SELECT organization_id, deleted_at
      INTO client_org, client_deleted
    FROM crm_clients
    WHERE id = NEW.client_id;

    IF client_org IS NULL THEN
      RAISE EXCEPTION 'El cliente % no existe para la actividad CRM.', NEW.client_id
        USING ERRCODE = '23503';
    END IF;

    IF client_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: el cliente % pertenece a otra organización.', NEW.client_id
        USING ERRCODE = '23503';
    END IF;

    IF (TG_OP = 'INSERT' OR NEW.client_id IS DISTINCT FROM OLD.client_id) AND client_deleted IS NOT NULL THEN
      RAISE EXCEPTION 'No se puede asociar una actividad a un cliente dado de baja (%).', NEW.client_id
        USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.opportunity_id IS NOT NULL THEN
    SELECT organization_id, client_id, deleted_at
      INTO opp_org, opp_client, opp_deleted
    FROM crm_opportunities
    WHERE id = NEW.opportunity_id;

    IF opp_org IS NULL THEN
      RAISE EXCEPTION 'La oportunidad % no existe para la actividad CRM.', NEW.opportunity_id
        USING ERRCODE = '23503';
    END IF;

    IF opp_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Violación multi-tenant: la oportunidad % pertenece a otra organización.', NEW.opportunity_id
        USING ERRCODE = '23503';
    END IF;

    IF (TG_OP = 'INSERT' OR NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id) AND opp_deleted IS NOT NULL THEN
      RAISE EXCEPTION 'No se puede asociar una actividad a una oportunidad dada de baja (%).', NEW.opportunity_id
        USING ERRCODE = '23503';
    END IF;

    -- Consistencia referencial entre actividad -> oportunidad -> cliente
    IF NEW.client_id IS NULL AND opp_client IS NOT NULL THEN
      NEW.client_id := opp_client;
    ELSIF NEW.client_id IS NOT NULL AND opp_client IS NOT NULL AND NEW.client_id <> opp_client THEN
      RAISE EXCEPTION 'Inconsistencia referencial: la oportunidad % pertenece al cliente % y no a %.',
        NEW.opportunity_id, opp_client, NEW.client_id
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_crm_activity_tenant ON crm_activities;
CREATE TRIGGER trg_crm_activity_tenant
  BEFORE INSERT OR UPDATE OF organization_id, client_id, opportunity_id
  ON crm_activities
  FOR EACH ROW
  EXECUTE FUNCTION fn_crm_validate_activity_tenant();

-- 4. Índices de alto rendimiento para filtros, ordenamiento, búsquedas y agenda CRM
-- 4.1 Clientes
CREATE INDEX IF NOT EXISTS idx_crm_clients_org_status_updated
  ON crm_clients (organization_id, status, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_clients_org_company_name
  ON crm_clients (organization_id, LOWER(company), LOWER(name))
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_clients_org_country_currency
  ON crm_clients (organization_id, country, currency)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_clients_addresses_gin
  ON crm_clients USING GIN (addresses)
  WHERE deleted_at IS NULL;

-- 4.2 Proveedores y sus cuentas bancarias
CREATE INDEX IF NOT EXISTS idx_crm_suppliers_org_status_updated
  ON crm_suppliers (organization_id, status, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_suppliers_org_email
  ON crm_suppliers (organization_id, LOWER(email))
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_suppliers_org_company
  ON crm_suppliers (organization_id, LOWER(company))
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_suppliers_org_category
  ON crm_suppliers (organization_id, category)
  WHERE category IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_suppliers_addresses_gin
  ON crm_suppliers USING GIN (addresses)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_supplier_bank_accounts_clabe
  ON crm_supplier_bank_accounts (organization_id, clabe)
  WHERE clabe IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_supplier_bank_accounts_currency
  ON crm_supplier_bank_accounts (organization_id, supplier_id, currency)
  WHERE deleted_at IS NULL;

-- 4.3 Oportunidades / Pipeline Comercial
CREATE INDEX IF NOT EXISTS idx_crm_opportunities_org_close_date
  ON crm_opportunities (organization_id, expected_close_date ASC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_opportunities_org_owner_stage
  ON crm_opportunities (organization_id, LOWER(owner_name), stage)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_opportunities_org_value
  ON crm_opportunities (organization_id, value DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_opportunities_org_company
  ON crm_opportunities (organization_id, LOWER(company))
  WHERE deleted_at IS NULL;

-- 4.4 Actividades CRM y agenda comercial
CREATE INDEX IF NOT EXISTS idx_crm_activities_org_client
  ON crm_activities (organization_id, client_id, due_date DESC)
  WHERE client_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_activities_org_assignee_due
  ON crm_activities (organization_id, LOWER(assignee), status, due_date ASC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_activities_org_open_due
  ON crm_activities (organization_id, due_date ASC)
  WHERE deleted_at IS NULL AND status IN ('Pendiente', 'Reprogramada');

-- 5. Vista CRM 360° de Cliente (Oportunidades + Actividades en una sola consulta)
CREATE OR REPLACE VIEW vw_crm_customer_360 AS
SELECT
  c.id AS client_id,
  c.organization_id,
  c.client_code,
  c.company,
  c.name AS contact_name,
  c.email,
  c.status,
  c.currency,
  c.payment_terms,
  COALESCE(opp_stats.open_opportunities, 0) AS open_opportunities,
  COALESCE(opp_stats.won_opportunities, 0) AS won_opportunities,
  COALESCE(opp_stats.open_pipeline_value, 0)::numeric(18,2) AS open_pipeline_value,
  COALESCE(opp_stats.won_value, 0)::numeric(18,2) AS won_value,
  COALESCE(act_stats.pending_activities, 0) AS pending_activities,
  act_stats.next_activity_due_at
FROM crm_clients c
LEFT JOIN LATERAL (
  SELECT
    COUNT(*) FILTER (WHERE o.stage NOT IN ('Ganada', 'Perdida'))::int AS open_opportunities,
    COUNT(*) FILTER (WHERE o.stage = 'Ganada')::int AS won_opportunities,
    COALESCE(SUM(o.value) FILTER (WHERE o.stage NOT IN ('Ganada', 'Perdida')), 0) AS open_pipeline_value,
    COALESCE(SUM(o.value) FILTER (WHERE o.stage = 'Ganada'), 0) AS won_value
  FROM crm_opportunities o
  WHERE o.organization_id = c.organization_id
    AND o.client_id = c.id
    AND o.deleted_at IS NULL
) opp_stats ON TRUE
LEFT JOIN LATERAL (
  SELECT
    COUNT(*) FILTER (WHERE a.status IN ('Pendiente', 'Reprogramada'))::int AS pending_activities,
    MIN(a.due_date) FILTER (WHERE a.status IN ('Pendiente', 'Reprogramada')) AS next_activity_due_at
  FROM crm_activities a
  WHERE a.organization_id = c.organization_id
    AND a.client_id = c.id
    AND a.deleted_at IS NULL
) act_stats ON TRUE
WHERE c.deleted_at IS NULL;
