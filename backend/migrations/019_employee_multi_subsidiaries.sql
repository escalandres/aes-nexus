CREATE TABLE IF NOT EXISTS crm_employee_subsidiaries (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  employee_id       UUID NOT NULL REFERENCES crm_employees(id) ON DELETE CASCADE,
  subsidiary_id     UUID NOT NULL REFERENCES admin_subsidiaries(id) ON DELETE CASCADE,
  is_primary        BOOLEAN NOT NULL DEFAULT FALSE,
  assignment_reason VARCHAR(120) NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_crm_employee_subsidiaries_emp_sub UNIQUE (employee_id, subsidiary_id)
);

CREATE INDEX IF NOT EXISTS idx_crm_employee_subsidiaries_org_sub
  ON crm_employee_subsidiaries (organization_id, subsidiary_id);

CREATE INDEX IF NOT EXISTS idx_crm_employee_subsidiaries_org_emp
  ON crm_employee_subsidiaries (organization_id, employee_id);

INSERT INTO crm_employee_subsidiaries (organization_id, employee_id, subsidiary_id, is_primary, assignment_reason)
SELECT organization_id, id, subsidiary_id, TRUE, 'Subsidiaria principal'
FROM crm_employees
WHERE subsidiary_id IS NOT NULL AND deleted_at IS NULL
ON CONFLICT (employee_id, subsidiary_id) DO UPDATE SET is_primary = TRUE;
