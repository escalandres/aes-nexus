-- ============================================================================
-- Migración 018: Adjuntos en Object Storage (Neon Object Storage · uploads)
-- Compatible con PostgreSQL 16+ (Lakebase Postgres en Neon & Docker PostgreSQL)
-- ============================================================================

CREATE TABLE IF NOT EXISTS obj_attachments (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     UUID NOT NULL REFERENCES core_organizations(id) ON DELETE CASCADE,
  entity_type         VARCHAR(64) NOT NULL,
  entity_id           UUID NOT NULL,
  storage_bucket      VARCHAR(120) NOT NULL,
  storage_key         VARCHAR(400) NOT NULL,
  file_name           VARCHAR(240) NOT NULL,
  mime_type           VARCHAR(120) NOT NULL,
  size_bytes          BIGINT NOT NULL CHECK (size_bytes >= 0),
  sha256_checksum     VARCHAR(64) NOT NULL,
  is_encrypted_secret BOOLEAN NOT NULL DEFAULT FALSE,
  created_by          UUID NULL REFERENCES core_users(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_obj_attachments_org_entity
  ON obj_attachments (organization_id, entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_obj_attachments_org_created
  ON obj_attachments (organization_id, created_at DESC);

INSERT INTO sys_schema_migrations (filename)
VALUES ('018_obj_attachments.sql')
ON CONFLICT (filename) DO NOTHING;
