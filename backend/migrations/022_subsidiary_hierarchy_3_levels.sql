-- ============================================================================
-- Migration 022: Jerarquía de subsidiarias en 3 niveles
-- Nivel 1: Matriz única (is_headquarters = TRUE, parent_subsidiary_id IS NULL)
-- Nivel 2: Regional / Sub-holding (parent = Matriz)
-- Nivel 3: Filial operativa (parent = Nivel 2; límite máximo)
-- ============================================================================

ALTER TABLE admin_subsidiaries
  ADD COLUMN IF NOT EXISTS parent_subsidiary_id UUID NULL
  REFERENCES admin_subsidiaries(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_admin_subsidiaries_org_parent
  ON admin_subsidiaries (organization_id, parent_subsidiary_id)
  WHERE deleted_at IS NULL;

-- La matriz única nunca tiene subsidiaria superior
UPDATE admin_subsidiaries
SET parent_subsidiary_id = NULL,
    updated_at = NOW()
WHERE is_headquarters = TRUE
  AND parent_subsidiary_id IS NOT NULL
  AND deleted_at IS NULL;

-- Vincular cualquier filial no-matriz huérfana directamente a la Matriz (Nivel 2)
WITH hq_per_org AS (
  SELECT organization_id, id AS hq_id
  FROM admin_subsidiaries
  WHERE is_headquarters = TRUE
    AND deleted_at IS NULL
)
UPDATE admin_subsidiaries AS s
SET parent_subsidiary_id = h.hq_id,
    updated_at = NOW()
FROM hq_per_org AS h
WHERE s.organization_id = h.organization_id
  AND s.is_headquarters = FALSE
  AND s.parent_subsidiary_id IS NULL
  AND s.deleted_at IS NULL
  AND s.id <> h.hq_id;

-- Trigger de integridad referencial y límite estricto de 3 niveles
CREATE OR REPLACE FUNCTION fn_admin_validate_subsidiary_hierarchy()
RETURNS TRIGGER AS $$
DECLARE
  p_org UUID;
  p_is_hq BOOLEAN;
  p_grandparent_id UUID;
  has_children BOOLEAN;
BEGIN
  IF NEW.is_headquarters = TRUE THEN
    IF NEW.parent_subsidiary_id IS NOT NULL THEN
      RAISE EXCEPTION 'La subsidiaria matriz es la raíz de nivel 1 y no puede tener subsidiaria superior.'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.parent_subsidiary_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.parent_subsidiary_id = NEW.id THEN
    RAISE EXCEPTION 'Una subsidiaria no puede depender de sí misma.'
      USING ERRCODE = '23514';
  END IF;

  SELECT organization_id, is_headquarters, parent_subsidiary_id
  INTO p_org, p_is_hq, p_grandparent_id
  FROM admin_subsidiaries
  WHERE id = NEW.parent_subsidiary_id
    AND deleted_at IS NULL;

  IF p_org IS NULL THEN
    RAISE EXCEPTION 'La subsidiaria superior seleccionada no existe.'
      USING ERRCODE = '23503';
  END IF;

  IF p_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Violación multi-tenant: la subsidiaria superior pertenece a otra organización.'
      USING ERRCODE = '23503';
  END IF;

  -- Si el padre no es Matriz y a su vez tiene un padre que no es NULL ni Matriz?
  -- Calculamos profundidad del padre: si p_is_hq = TRUE => padre es Nivel 1 (hijo = Nivel 2).
  -- Si p_is_hq = FALSE y p_grandparent_id IS NULL => padre está en Nivel 2 (hijo = Nivel 3).
  -- Si p_is_hq = FALSE y p_grandparent_id IS NOT NULL:
  -- verificar si el abuelo es Nivel 1 (Matriz) o ya es Nivel 2 (lo que haría al padre Nivel 3).
  IF p_is_hq = FALSE AND p_grandparent_id IS NOT NULL THEN
    PERFORM 1
    FROM admin_subsidiaries gp
    WHERE gp.id = p_grandparent_id
      AND gp.deleted_at IS NULL
      AND (gp.is_headquarters = TRUE OR gp.parent_subsidiary_id IS NULL);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'La jerarquía de subsidiarias admite un máximo de 3 niveles (Matriz → Nivel 2 → Nivel 3).'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Si la subsidiaria ya tiene filiales hijas activas, ella no puede bajar a Nivel 3
  SELECT EXISTS (
    SELECT 1
    FROM admin_subsidiaries c
    WHERE c.parent_subsidiary_id = NEW.id
      AND c.deleted_at IS NULL
  ) INTO has_children;

  IF has_children AND p_is_hq = FALSE THEN
    RAISE EXCEPTION 'No puedes mover esta subsidiaria a nivel 3 mientras tenga filiales dependientes.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_admin_subsidiary_hierarchy ON admin_subsidiaries;
CREATE TRIGGER trg_admin_subsidiary_hierarchy
  BEFORE INSERT OR UPDATE OF organization_id, is_headquarters, parent_subsidiary_id
  ON admin_subsidiaries
  FOR EACH ROW
  EXECUTE FUNCTION fn_admin_validate_subsidiary_hierarchy();
