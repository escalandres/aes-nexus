-- ============================================================================
-- Migración 001: Core, Auth, Multi-Tenancy, RBAC, Auditoría y Mapeo Externo
-- Módulos: Auth, Health, Auditoría, Integraciones (API Keys & External IDs)
-- Compatible con PostgreSQL 16+ (Neon PostgreSQL & Docker PostgreSQL)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Función reutilizable para actualizar automáticamente updated_at
CREATE OR REPLACE FUNCTION fn_touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Control de versiones de migraciones ejecutadas
CREATE TABLE IF NOT EXISTS sys_schema_migrations (
  filename VARCHAR(180) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Organizaciones / Tenants
CREATE TABLE IF NOT EXISTS core_organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  plan_tier VARCHAR(24) NOT NULL DEFAULT 'Enterprise' CHECK (plan_tier IN ('Growth', 'Enterprise', 'Corporate')),
  reporting_currency VARCHAR(8) NOT NULL DEFAULT 'MXN',
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_core_organizations_status
  ON core_organizations (status)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_core_organizations_ext
  ON core_organizations (external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- Usuarios del sistema (login corporativo, sin registro público abierto)
CREATE TABLE IF NOT EXISTS core_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  oidc_subject VARCHAR(180) NOT NULL UNIQUE,
  email VARCHAR(180) NOT NULL UNIQUE,
  full_name VARCHAR(160) NOT NULL,
  avatar_initials VARCHAR(4) NOT NULL,
  password_hash TEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  mfa_enrolled BOOLEAN NOT NULL DEFAULT FALSE,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_core_users_email_lower
  ON core_users (LOWER(email))
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_core_users_ext
  ON core_users (external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- Membresías de usuario por organización y roles asignados
CREATE TABLE IF NOT EXISTS core_organization_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES core_users(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  primary_role_id VARCHAR(80) NOT NULL,
  role_ids TEXT[] NOT NULL DEFAULT '{}',
  last_login_at TIMESTAMPTZ NULL,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_core_memberships_user
  ON core_organization_memberships (user_id, status)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_core_organization_memberships_org_ext
  ON core_organization_memberships (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- Definición de roles RBAC por tenant
CREATE TABLE IF NOT EXISTS cfg_roles (
  id VARCHAR(80) NOT NULL,
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(400) NOT NULL DEFAULT '',
  capabilities TEXT[] NOT NULL DEFAULT '{}',
  section_permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  built_in_key VARCHAR(16) NULL,
  for_api_integration BOOLEAN NOT NULL DEFAULT FALSE,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  PRIMARY KEY (organization_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_cfg_roles_org_ext
  ON cfg_roles (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

-- Credenciales API externas (nexus_live_ / nexus_sbx_)
CREATE TABLE IF NOT EXISTS cfg_external_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE CASCADE,
  name VARCHAR(140) NOT NULL,
  system_type VARCHAR(40) NOT NULL,
  description VARCHAR(400) NOT NULL DEFAULT '',
  environment VARCHAR(16) NOT NULL CHECK (environment IN ('production', 'sandbox')),
  status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'revoked')),
  role_id VARCHAR(80) NOT NULL,
  api_key_prefix VARCHAR(24) NOT NULL,
  api_key_hash VARCHAR(64) NOT NULL UNIQUE,
  webhook_callback_url VARCHAR(300) NOT NULL DEFAULT '',
  ip_allowlist VARCHAR(300) NOT NULL DEFAULT '',
  rate_limit_per_min INTEGER NOT NULL DEFAULT 120 CHECK (rate_limit_per_min > 0),
  permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  requests_count BIGINT NOT NULL DEFAULT 0,
  last_used_at TIMESTAMPTZ NULL,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cfg_external_integrations_org_status
  ON cfg_external_integrations (organization_id, status);

CREATE UNIQUE INDEX IF NOT EXISTS uq_cfg_external_integrations_org_ext
  ON cfg_external_integrations (organization_id, external_source, external_id)
  WHERE external_id IS NOT NULL;

-- Secuencias atómicas de folios por organización y ejercicio fiscal
CREATE TABLE IF NOT EXISTS sys_folio_sequences (
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE CASCADE,
  prefix VARCHAR(24) NOT NULL,
  fiscal_year INTEGER NOT NULL,
  current_value INTEGER NOT NULL DEFAULT 0 CHECK (current_value >= 0),
  PRIMARY KEY (organization_id, prefix, fiscal_year)
);

-- Llaves de idempotencia HTTP para mutaciones seguras
CREATE TABLE IF NOT EXISTS sys_idempotency_keys (
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE CASCADE,
  idempotency_key VARCHAR(120) NOT NULL,
  request_hash VARCHAR(64) NOT NULL,
  status_code INTEGER NOT NULL,
  response_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_sys_idempotency_expires
  ON sys_idempotency_keys (expires_at);

-- Bitácora de auditoría por tenant
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE CASCADE,
  category VARCHAR(24) NOT NULL,
  operation VARCHAR(16) NULL,
  action_kind VARCHAR(16) NULL,
  actor_user_id UUID NULL,
  actor_name VARCHAR(160) NOT NULL,
  entity_type VARCHAR(120) NOT NULL,
  entity_id VARCHAR(120) NULL,
  summary TEXT NOT NULL,
  metadata JSONB NULL,
  external_id VARCHAR(120) NULL,
  external_source VARCHAR(80) NULL,
  external_synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created
  ON audit_logs (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_entity
  ON audit_logs (organization_id, entity_type, entity_id);

-- Tabla maestra de mapeo multi-sistema de identificadores externos
CREATE TABLE IF NOT EXISTS int_external_id_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES core_organizations(id) ON DELETE CASCADE,
  entity_type VARCHAR(64) NOT NULL,
  entity_id UUID NOT NULL,
  external_system VARCHAR(80) NOT NULL,
  external_id VARCHAR(120) NOT NULL,
  external_url VARCHAR(500) NULL,
  sync_direction VARCHAR(20) NOT NULL DEFAULT 'bidirectional'
    CHECK (sync_direction IN ('inbound', 'outbound', 'bidirectional')),
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_hash VARCHAR(64) NULL,
  metadata JSONB NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, external_system, entity_type, external_id),
  UNIQUE (organization_id, entity_type, entity_id, external_system)
);

CREATE INDEX IF NOT EXISTS idx_ext_map_entity
  ON int_external_id_mappings (organization_id, entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_ext_map_lookup
  ON int_external_id_mappings (organization_id, external_system, external_id);
