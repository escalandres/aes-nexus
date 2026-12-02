-- ============================================================================
-- Migración 017: Suscripciones Web Push y Bitácora de Notificaciones (Resend + Web Push)
-- Compatible con PostgreSQL 16+ (Neon PostgreSQL & Docker PostgreSQL)
-- ============================================================================

CREATE TABLE IF NOT EXISTS ntf_push_subscriptions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  user_id          UUID NULL REFERENCES core_users(id) ON DELETE SET NULL,
  endpoint         TEXT NOT NULL,
  p256dh           TEXT NOT NULL,
  auth             TEXT NOT NULL,
  user_agent       TEXT NOT NULL DEFAULT '',
  active           BOOLEAN NOT NULL DEFAULT TRUE,
  last_notified_at TIMESTAMPTZ NULL,
  external_id      VARCHAR(120) NULL,
  external_source  VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at       TIMESTAMPTZ NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ntf_push_sub_org_endpoint_uq
  ON ntf_push_subscriptions (organization_id, endpoint)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ntf_push_sub_org_active
  ON ntf_push_subscriptions (organization_id, active)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_ntf_push_subscriptions_touch ON ntf_push_subscriptions;
CREATE TRIGGER trg_ntf_push_subscriptions_touch
  BEFORE UPDATE ON ntf_push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

CREATE TABLE IF NOT EXISTS ntf_delivery_logs (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  channel             VARCHAR(24) NOT NULL,
  provider            VARCHAR(32) NOT NULL,
  event_type          VARCHAR(80) NOT NULL,
  recipient           TEXT NOT NULL,
  subject             TEXT NOT NULL DEFAULT '',
  status              VARCHAR(24) NOT NULL,
  provider_message_id TEXT NULL,
  error_message       TEXT NULL,
  metadata            JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ntf_delivery_channel_check CHECK (channel IN ('email', 'web_push')),
  CONSTRAINT ntf_delivery_status_check CHECK (status IN ('sent', 'failed', 'unconfigured', 'skipped'))
);

CREATE INDEX IF NOT EXISTS idx_ntf_delivery_logs_org_created
  ON ntf_delivery_logs (organization_id, created_at DESC);

INSERT INTO sys_schema_migrations (filename)
VALUES ('017_notificaciones_push_y_email.sql')
ON CONFLICT (filename) DO NOTHING;
