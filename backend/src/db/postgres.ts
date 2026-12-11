import fs from 'node:fs'
import path from 'node:path'
import type { Prisma } from '@prisma/client'
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg'
import { env, isValidPostgresUrl } from '../config/env.ts'
import {
  normalizeFolioPrefixScheme,
  resolveFolioPrefix,
  type FolioPrefixScheme,
} from '../constants/folioSchemes.ts'
import { STANDARD_SYSTEM_ROLES } from '../constants/standardRoles.ts'
import type { PaginationMeta, PaginationQuery } from '../types/common.ts'

export const DEFAULT_ORG_ID = '00000000-0000-4000-8000-000000000001'

export type DbConnectionMode = 'neon-postgres' | 'docker-postgres' | 'local-store'

interface ResolvedPgTarget {
  mode: 'neon-postgres' | 'docker-postgres'
  connectionString?: string
  host?: string
  port?: number
  database?: string
  user?: string
  password?: string
  ssl: false | { rejectUnauthorized: boolean }
}

let pgPool: Pool | null = null
let schemaReadyPromise: Promise<Pool | null> | null = null
let empSubTableCache: { value: boolean; checkedAt: number } | null = null
let supSubTableCache: { value: boolean; checkedAt: number } | null = null
let payrollSubColumnCache: { value: boolean; checkedAt: number } | null = null
let subsidiaryParentColCache: { value: boolean; checkedAt: number } | null = null
let userPwChangedColCache: { value: boolean; checkedAt: number } | null = null
let warnedPendingDdl = false

function isLocalOrDockerHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase()
  if (!h) return false
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === 'host.docker.internal') return true
  if (h.endsWith('.local') || h.endsWith('.internal')) return true
  // Docker Compose service names (e.g. "postgres", "db", "aes-postgres") typically have no dot
  return !h.includes('.')
}

function resolveSslForTarget(
  provider: 'neon-postgres' | 'docker-postgres',
  connectionString?: string
): false | { rejectUnauthorized: boolean } {
  let urlSslMode = ''
  if (connectionString) {
    try {
      urlSslMode = new URL(connectionString).searchParams.get('sslmode')?.toLowerCase() || ''
    } catch {
      urlSslMode = ''
    }
  }

  const effectiveSslMode = env.pg.sslMode || urlSslMode
  if (effectiveSslMode === 'disable') return false
  if (
    effectiveSslMode === 'require' ||
    effectiveSslMode === 'verify-ca' ||
    effectiveSslMode === 'verify-full'
  ) {
    return { rejectUnauthorized: true }
  }
  if (effectiveSslMode === 'allow' || effectiveSslMode === 'prefer') {
    return { rejectUnauthorized: false }
  }

  // Provider defaults: Neon requires TLS; Docker containers typically run without TLS on private/local networks
  return provider === 'neon-postgres' ? { rejectUnauthorized: true } : false
}

function hasDiscretePgConfig(): boolean {
  return Boolean(
    env.pg.host.length > 0 &&
      env.pg.database.length > 0 &&
      env.pg.user.length > 0 &&
      env.pg.password.length > 0
  )
}

export function resolvePostgresTarget(options?: { direct?: boolean }): ResolvedPgTarget | null {
  if (env.dbProvider === 'local') return null

  const preferDirect = Boolean(options?.direct)
  const neonConn = preferDirect
    ? env.databaseUrlUnpooled || env.databaseUrl
    : env.databaseUrl

  if (env.dbProvider === 'docker') {
    const conn = env.dockerDatabaseUrl || neonConn
    if (isValidPostgresUrl(conn)) {
      return {
        mode: 'docker-postgres',
        connectionString: conn,
        ssl: resolveSslForTarget('docker-postgres', conn),
      }
    }
    if (hasDiscretePgConfig()) {
      return {
        mode: 'docker-postgres',
        host: env.pg.host,
        port: env.pg.port,
        database: env.pg.database,
        user: env.pg.user,
        password: env.pg.password,
        ssl: resolveSslForTarget('docker-postgres'),
      }
    }
    return null
  }

  if (env.dbProvider === 'neon') {
    if (isValidPostgresUrl(neonConn)) {
      return {
        mode: 'neon-postgres',
        connectionString: neonConn,
        ssl: resolveSslForTarget('neon-postgres', neonConn),
      }
    }
    if (hasDiscretePgConfig()) {
      return {
        mode: 'neon-postgres',
        host: env.pg.host,
        port: env.pg.port,
        database: env.pg.database,
        user: env.pg.user,
        password: env.pg.password,
        ssl: resolveSslForTarget('neon-postgres'),
      }
    }
    return null
  }

  // Auto mode
  if (isValidPostgresUrl(neonConn)) {
    const parsed = new URL(neonConn)
    const urlSslMode = parsed.searchParams.get('sslmode')?.toLowerCase() || ''
    const effectiveSslMode = env.pg.sslMode || urlSslMode
    const requiresTls =
      effectiveSslMode === 'require' ||
      effectiveSslMode === 'verify-ca' ||
      effectiveSslMode === 'verify-full'
    const isDocker =
      !requiresTls &&
      (isLocalOrDockerHost(parsed.hostname) || effectiveSslMode === 'disable') &&
      !parsed.hostname.includes('neon.tech')
    const mode: 'neon-postgres' | 'docker-postgres' = isDocker ? 'docker-postgres' : 'neon-postgres'
    return {
      mode,
      connectionString: neonConn,
      ssl: resolveSslForTarget(mode, neonConn),
    }
  }

  if (isValidPostgresUrl(env.dockerDatabaseUrl)) {
    return {
      mode: 'docker-postgres',
      connectionString: env.dockerDatabaseUrl,
      ssl: resolveSslForTarget('docker-postgres', env.dockerDatabaseUrl),
    }
  }

  if (hasDiscretePgConfig()) {
    const requiresTls =
      env.pg.sslMode === 'require' ||
      env.pg.sslMode === 'verify-ca' ||
      env.pg.sslMode === 'verify-full'
    const isDocker =
      !requiresTls &&
      (isLocalOrDockerHost(env.pg.host) || env.pg.sslMode === 'disable') &&
      !env.pg.host.includes('neon.tech')
    const mode: 'neon-postgres' | 'docker-postgres' = isDocker ? 'docker-postgres' : 'neon-postgres'
    return {
      mode,
      host: env.pg.host,
      port: env.pg.port,
      database: env.pg.database,
      user: env.pg.user,
      password: env.pg.password,
      ssl: resolveSslForTarget(mode),
    }
  }

  return null
}

export function getActiveDbMode(): DbConnectionMode {
  return resolvePostgresTarget()?.mode ?? 'local-store'
}

export function isPostgresEnabled(): boolean {
  return resolvePostgresTarget() !== null
}

export function getPgPool(): Pool | null {
  const target = resolvePostgresTarget()
  if (!target) return null

  if (!pgPool) {
    pgPool = target.connectionString
      ? new Pool({
          connectionString: target.connectionString,
          ssl: target.ssl,
          max: 20,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 15000,
        })
      : new Pool({
          host: target.host,
          port: target.port,
          database: target.database,
          user: target.user,
          password: target.password,
          ssl: target.ssl,
          max: 20,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 15000,
        })

    pgPool.on('error', (err) => {
      console.error(`Unexpected error on idle ${target.mode} pool client:`, err.message)
    })
  }

  return pgPool
}

async function runIdempotentSchemaEnhancements(client: PoolClient): Promise<void> {
  // Ensure auth + external_id columns exist on core tables that may have been created from schema-maestro.sql
  await client.query(`
    ALTER TABLE core_organizations
      ADD COLUMN IF NOT EXISTS external_id VARCHAR(120) NULL,
      ADD COLUMN IF NOT EXISTS external_source VARCHAR(80) NULL,
      ADD COLUMN IF NOT EXISTS external_synced_at TIMESTAMPTZ NULL;

    ALTER TABLE core_users
      ADD COLUMN IF NOT EXISTS password_hash TEXT NULL,
      ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ NULL,
      ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active',
      ADD COLUMN IF NOT EXISTS external_id VARCHAR(120) NULL,
      ADD COLUMN IF NOT EXISTS external_source VARCHAR(80) NULL,
      ADD COLUMN IF NOT EXISTS external_synced_at TIMESTAMPTZ NULL;

    UPDATE core_users
      SET password_changed_at = COALESCE(updated_at, created_at, NOW())
      WHERE password_changed_at IS NULL AND password_hash IS NOT NULL;

    ALTER TABLE cfg_external_integrations
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ADD COLUMN IF NOT EXISTS recent_logs JSONB NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS external_id VARCHAR(120) NULL,
      ADD COLUMN IF NOT EXISTS external_source VARCHAR(80) NULL,
      ADD COLUMN IF NOT EXISTS external_synced_at TIMESTAMPTZ NULL;

    ALTER TABLE audit_logs
      ADD COLUMN IF NOT EXISTS external_id VARCHAR(120) NULL,
      ADD COLUMN IF NOT EXISTS external_source VARCHAR(80) NULL,
      ADD COLUMN IF NOT EXISTS external_synced_at TIMESTAMPTZ NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS uq_core_organizations_ext
      ON core_organizations (external_source, external_id)
      WHERE external_id IS NOT NULL AND deleted_at IS NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS uq_core_users_ext
      ON core_users (external_source, external_id)
      WHERE external_id IS NOT NULL AND deleted_at IS NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS uq_cfg_external_integrations_org_ext
      ON cfg_external_integrations (organization_id, external_source, external_id)
      WHERE external_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS ntf_push_subscriptions (
      id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id    UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
      user_id            UUID NULL REFERENCES core_users(id) ON DELETE SET NULL,
      endpoint           TEXT NOT NULL,
      p256dh             TEXT NOT NULL,
      auth               TEXT NOT NULL,
      user_agent         TEXT NOT NULL DEFAULT '',
      active             BOOLEAN NOT NULL DEFAULT TRUE,
      last_notified_at   TIMESTAMPTZ NULL,
      external_id        VARCHAR(120) NULL,
      external_source    VARCHAR(80) NULL,
      external_synced_at TIMESTAMPTZ NULL,
      created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      deleted_at         TIMESTAMPTZ NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_ntf_push_sub_org_endpoint_uq
      ON ntf_push_subscriptions (organization_id, endpoint)
      WHERE deleted_at IS NULL;

    CREATE INDEX IF NOT EXISTS idx_ntf_push_sub_org_active
      ON ntf_push_subscriptions (organization_id, active)
      WHERE deleted_at IS NULL;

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
      created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_ntf_delivery_logs_org_created
      ON ntf_delivery_logs (organization_id, created_at DESC);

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

    CREATE TABLE IF NOT EXISTS core_password_reset_tokens (
      id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id      UUID NOT NULL REFERENCES core_users(id) ON DELETE CASCADE,
      code_hash    VARCHAR(64) NOT NULL,
      attempts     INT NOT NULL DEFAULT 0,
      max_attempts INT NOT NULL DEFAULT 5,
      expires_at   TIMESTAMPTZ NOT NULL,
      used_at      TIMESTAMPTZ NULL,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_core_pw_reset_user_active
      ON core_password_reset_tokens (user_id, created_at DESC)
      WHERE used_at IS NULL;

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

    ALTER TABLE crm_suppliers
      ADD COLUMN IF NOT EXISTS primary_subsidiary_id UUID NULL REFERENCES admin_subsidiaries(id) ON DELETE SET NULL;

    CREATE TABLE IF NOT EXISTS crm_supplier_subsidiaries (
      id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id   UUID NOT NULL REFERENCES core_organizations(id) ON DELETE RESTRICT,
      supplier_id       UUID NOT NULL REFERENCES crm_suppliers(id) ON DELETE CASCADE,
      subsidiary_id     UUID NOT NULL REFERENCES admin_subsidiaries(id) ON DELETE CASCADE,
      is_primary        BOOLEAN NOT NULL DEFAULT FALSE,
      local_tax_id      VARCHAR(32) NULL,
      currency          VARCHAR(8) NULL,
      payment_terms     VARCHAR(40) NULL,
      notes             VARCHAR(200) NULL,
      created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT uq_crm_supplier_subsidiaries_sup_sub UNIQUE (supplier_id, subsidiary_id)
    );

    CREATE INDEX IF NOT EXISTS idx_crm_supplier_subsidiaries_org_sub
      ON crm_supplier_subsidiaries (organization_id, subsidiary_id);

    CREATE INDEX IF NOT EXISTS idx_crm_supplier_subsidiaries_org_sup
      ON crm_supplier_subsidiaries (organization_id, supplier_id);

    ALTER TABLE crm_payroll_runs
      ADD COLUMN IF NOT EXISTS subsidiary_id UUID NULL REFERENCES admin_subsidiaries(id) ON DELETE SET NULL;

    CREATE INDEX IF NOT EXISTS idx_crm_payroll_runs_org_sub
      ON crm_payroll_runs (organization_id, subsidiary_id);

    ALTER TABLE admin_subsidiaries
      ADD COLUMN IF NOT EXISTS parent_subsidiary_id UUID NULL REFERENCES admin_subsidiaries(id) ON DELETE SET NULL;

    CREATE INDEX IF NOT EXISTS idx_admin_subsidiaries_org_parent
      ON admin_subsidiaries (organization_id, parent_subsidiary_id)
      WHERE deleted_at IS NULL;
  `)

  // Seed default organization & built-in roles idempotently
  await client.query(
    `
      INSERT INTO core_organizations (id, slug, name, status, plan_tier, reporting_currency)
      VALUES ($1, $2, $3, 'active', 'Enterprise', 'MXN')
      ON CONFLICT (id) DO NOTHING
    `,
    [DEFAULT_ORG_ID, 'brujula-estudio', 'Brújula Estudio S.A. de C.V.']
  )

  for (const role of STANDARD_SYSTEM_ROLES) {
    await client.query(
      `
        INSERT INTO cfg_roles (
          id, organization_id, name, description, capabilities, section_permissions, built_in_key, for_api_integration
        )
        VALUES ($1, $2, $3, $4, '{}', $5::jsonb, $6, FALSE)
        ON CONFLICT (organization_id, id) DO UPDATE
          SET built_in_key = COALESCE(cfg_roles.built_in_key, EXCLUDED.built_in_key),
              for_api_integration = FALSE,
              deleted_at = NULL
      `,
      [
        role.id,
        DEFAULT_ORG_ID,
        role.name,
        role.description,
        JSON.stringify(role.sectionPermissions),
        role.builtInKey,
      ]
    )
  }

  // Seed initial starter entities with external IDs if empty for DEFAULT_ORG_ID
  const clientCountRes = await client.query<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM crm_clients WHERE organization_id = $1`,
    [DEFAULT_ORG_ID]
  )
  if ((clientCountRes.rows[0]?.cnt ?? 0) === 0) {
    const sampleClientId = 'c1a00001-0000-4000-8000-000000000001'
    await client.query(
      `
        INSERT INTO crm_clients (
          id, organization_id, client_code, entity_type, company, name, email, phone, rfc,
          status, country, currency, payment_terms, city, state, notes, addresses,
          external_id, external_source, external_synced_at
        )
        VALUES (
          $1, $2, 'CLI-001', 'company', 'Grupo Industrial Regio S.A. de C.V.', 'Laura Garza Montemayor',
          'laura.garza@regioindustrial.mx', '+52 81 8340 1200', 'GIR980412AB1',
          'Activo', 'MX', 'MXN', 'Crédito 30 días', 'Monterrey', 'Nuevo León',
          'Cliente corporativo con entregas programadas mensuales.',
          $3::jsonb, 'shp_cus_894210', 'shopify', NOW()
        )
        ON CONFLICT (id) DO NOTHING
      `,
      [
        sampleClientId,
        DEFAULT_ORG_ID,
        JSON.stringify([
          {
            street: 'Av. Constitución 1450 Pte.',
            colony: 'Centro',
            city: 'Monterrey',
            state: 'Nuevo León',
            zipCode: '64000',
            country: 'MX',
            isShipping: true,
            isBilling: true,
          },
        ]),
      ]
    )

    await client.query(
      `
        INSERT INTO int_external_id_mappings (
          id, organization_id, entity_type, entity_id, external_system, external_id, sync_direction
        )
        VALUES ('13a00001-0000-4000-8000-000000000001', $1, 'client', $2, 'shopify', 'shp_cus_894210', 'bidirectional')
        ON CONFLICT (organization_id, external_system, entity_type, external_id) DO NOTHING
      `,
      [DEFAULT_ORG_ID, sampleClientId]
    )
  }

  const vendorCountRes = await client.query<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM crm_suppliers WHERE organization_id = $1`,
    [DEFAULT_ORG_ID]
  )
  if ((vendorCountRes.rows[0]?.cnt ?? 0) === 0) {
    await client.query(
      `
        INSERT INTO crm_suppliers (
          id, organization_id, vendor_code, entity_type, company, name, email, phone, rfc,
          category, status, country, currency, payment_terms, addresses, notes,
          external_id, external_source, external_synced_at
        )
        VALUES (
          '1ca00001-0000-4000-8000-000000000001', $1, 'PRV-001', 'company',
          'Logística y Suministros del Norte S.A.', 'Fernando Saldívar', 'cxp@logisticadelnorte.mx',
          '+52 81 8122 4400', 'LSN051120XY9', 'Logística y Hardware', 'Activo', 'MX', 'MXN',
          'Crédito 30 días', '[]'::jsonb, NULL, 'ERP-PRV-001', 'contpaqi', NOW()
        )
        ON CONFLICT (id) DO NOTHING
      `,
      [DEFAULT_ORG_ID]
    )
  }

  const catalogCountRes = await client.query<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM sal_catalog_items WHERE organization_id = $1`,
    [DEFAULT_ORG_ID]
  )
  if ((catalogCountRes.rows[0]?.cnt ?? 0) === 0) {
    await client.query(
      `
        INSERT INTO sal_catalog_items (
          id, organization_id, sku, name, item_type, category, unit, unit_price, cost_price,
          tax_rate, currency, billing_model, status, track_inventory, description,
          external_id, external_source, external_synced_at
        )
        VALUES (
          '16a00001-0000-4000-8000-000000000001', $1, 'HW-POS-100',
          'Terminal Punto de Venta Pro X1', 'Producto', 'Hardware', 'Pieza', 12500, 8200,
          16, 'MXN', 'Único', 'Activo', TRUE,
          'Terminal táctil industrial con impresora térmica integrada.',
          'shp_prod_4410', 'shopify', NOW()
        )
        ON CONFLICT (id) DO NOTHING
      `,
      [DEFAULT_ORG_ID]
    )
  }

  await client.query(
    `
      INSERT INTO admin_departments (id, organization_id, code, name, cost_center, leader, status)
      VALUES ('d1a00001-0000-4000-8000-000000000001', $1, 'DEP-DIR', 'Dirección y Administración', 'CC-100', 'Andrea Morales Escala', 'Activo')
      ON CONFLICT (id) DO NOTHING
    `,
    [DEFAULT_ORG_ID]
  )

  await client.query(
    `
      INSERT INTO admin_locations (id, organization_id, code, name, type, city, state, address, status)
      VALUES ('12a00001-0000-4000-8000-000000000001', $1, 'SUC-MTY', 'Matriz Monterrey Centro', 'Sucursal', 'Monterrey', 'Nuevo León', 'Av. Ignacio Morones Prieto 2110', 'Activa')
      ON CONFLICT (id) DO NOTHING
    `,
    [DEFAULT_ORG_ID]
  )
}

async function applySqlMigrations(client: PoolClient): Promise<void> {
  const migrationsDir = path.resolve(import.meta.dirname, '../../migrations')
  if (!fs.existsSync(migrationsDir)) return

  await client.query(`
    CREATE TABLE IF NOT EXISTS sys_schema_migrations (
      filename VARCHAR(180) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `)

  const appliedRes = await client.query<{ filename: string }>(
    `SELECT filename FROM sys_schema_migrations`
  )
  const applied = new Set(appliedRes.rows.map((r) => r.filename))

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b))

  for (const filename of files) {
    if (applied.has(filename)) continue
    const sql = fs.readFileSync(path.join(migrationsDir, filename), 'utf8')
    if (sql.trim().length > 0) {
      await client.query(sql)
    }
    await client.query(
      `INSERT INTO sys_schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING`,
      [filename]
    )
  }
}

export async function migratePostgresSchema(): Promise<void> {
  const pooledTarget = resolvePostgresTarget()
  const directTarget = resolvePostgresTarget({ direct: true })
  const target = directTarget ?? pooledTarget
  if (!target) {
    throw new Error('DATABASE_URL no está configurada para ejecutar la migración de PostgreSQL.')
  }

  const usesDedicatedDirectPool = Boolean(
    directTarget?.connectionString &&
      pooledTarget?.connectionString &&
      directTarget.connectionString !== pooledTarget.connectionString
  )

  const pool = usesDedicatedDirectPool
    ? new Pool({
        connectionString: target.connectionString,
        ssl: target.ssl,
        max: 2,
        idleTimeoutMillis: 10000,
        connectionTimeoutMillis: 15000,
      })
    : getPgPool()

  if (!pool) {
    throw new Error('DATABASE_URL no está configurada para ejecutar la migración de PostgreSQL.')
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await applySqlMigrations(client)

    const tableCheck = await client.query<{ tbl: string | null }>(
      `SELECT to_regclass('public.core_organizations') AS tbl`
    )

    if (!tableCheck.rows[0]?.tbl) {
      const schemaSqlPath = path.resolve(import.meta.dirname, '../../../docs/backend/schema-maestro.sql')
      const schemaSql = fs.readFileSync(schemaSqlPath, 'utf8')
      await client.query(schemaSql)
    }

    await runIdempotentSchemaEnhancements(client)
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    const pgCode = (err as { code?: string } | null)?.code
    if (pgCode === '42501') {
      throw new Error(
        'El rol actual de PostgreSQL no tiene permisos DDL para crear/alterar tablas. Ejecuta "npm run db:migrate" con un rol propietario (ej. neondb_owner) antes de iniciar el backend con un rol CRUD limitado.'
      )
    }
    throw err
  } finally {
    client.release()
    if (usesDedicatedDirectPool) {
      await pool.end().catch(() => {})
    }
  }
}

async function checkCoreTablesAndSeedsReady(pool: Pool): Promise<{
  coreReady: boolean
  pendingMigrations: string[]
}> {
  const tablesRes = await pool.query<{
    migrations_tbl: string | null
    orgs_tbl: string | null
    push_tbl: string | null
    attachments_tbl: string | null
  }>(`
    SELECT
      to_regclass('public.sys_schema_migrations') AS migrations_tbl,
      to_regclass('public.core_organizations') AS orgs_tbl,
      to_regclass('public.ntf_push_subscriptions') AS push_tbl,
      to_regclass('public.obj_attachments') AS attachments_tbl
  `)

  const row = tablesRes.rows[0]
  if (!row?.migrations_tbl || !row.orgs_tbl || !row.push_tbl || !row.attachments_tbl) {
    return { coreReady: false, pendingMigrations: [] }
  }

  const seedRes = await pool.query<{ org_ok: boolean; role_cnt: number }>(
    `
      SELECT
        EXISTS(SELECT 1 FROM core_organizations WHERE id = $1) AS org_ok,
        (SELECT COUNT(*)::int FROM cfg_roles WHERE organization_id = $1) AS role_cnt
    `,
    [DEFAULT_ORG_ID]
  )

  if (!seedRes.rows[0]?.org_ok || (seedRes.rows[0]?.role_cnt ?? 0) <= 0) {
    return { coreReady: false, pendingMigrations: [] }
  }

  let pendingMigrations: string[] = []
  const migrationsDir = path.resolve(import.meta.dirname, '../../migrations')
  if (fs.existsSync(migrationsDir)) {
    const expectedFiles = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))

    const appliedRes = await pool.query<{ filename: string }>(
      `SELECT filename FROM sys_schema_migrations`
    )
    const applied = new Set(appliedRes.rows.map((r) => r.filename))
    pendingMigrations = expectedFiles.filter((f) => !applied.has(f))
  }

  return { coreReady: true, pendingMigrations }
}

async function isSchemaReadyReadOnly(pool: Pool): Promise<boolean> {
  try {
    const { coreReady, pendingMigrations } = await checkCoreTablesAndSeedsReady(pool)
    if (!coreReady) return false
    if (pendingMigrations.length === 0) return true

    const ddlRes = await pool.query<{ can_create: boolean }>(
      `SELECT has_schema_privilege(current_user, 'public', 'CREATE') AS can_create`
    )
    const canRunDdl = Boolean(ddlRes.rows[0]?.can_create)
    if (canRunDdl) {
      return false
    }

    if (!warnedPendingDdl) {
      warnedPendingDdl = true
      console.warn(
        `PostgreSQL runtime role lacks DDL privileges; continuing in CRUD-only mode with pending migrations (${pendingMigrations.join(', ')}). Run "npm run db:migrate" as database owner to apply them.`
      )
    }
    return true
  } catch {
    return false
  }
}

export async function hasEmployeeSubsidiariesTable(): Promise<boolean> {
  if (empSubTableCache?.value) return true
  if (empSubTableCache && Date.now() - empSubTableCache.checkedAt < 60_000) {
    return false
  }
  const pool = await ensurePostgresReady().catch(() => getPgPool())
  if (!pool) return false
  try {
    const res = await pool.query<{ tbl: string | null }>(
      `SELECT to_regclass('public.crm_employee_subsidiaries') AS tbl`
    )
    const exists = Boolean(res.rows[0]?.tbl)
    empSubTableCache = { value: exists, checkedAt: Date.now() }
    return exists
  } catch {
    empSubTableCache = { value: false, checkedAt: Date.now() }
    return false
  }
}

export async function hasSupplierSubsidiariesTable(): Promise<boolean> {
  if (supSubTableCache?.value) return true
  if (supSubTableCache && Date.now() - supSubTableCache.checkedAt < 60_000) {
    return false
  }
  const pool = await ensurePostgresReady().catch(() => getPgPool())
  if (!pool) return false
  try {
    const res = await pool.query<{ tbl: string | null }>(
      `SELECT to_regclass('public.crm_supplier_subsidiaries') AS tbl`
    )
    const exists = Boolean(res.rows[0]?.tbl)
    supSubTableCache = { value: exists, checkedAt: Date.now() }
    return exists
  } catch {
    supSubTableCache = { value: false, checkedAt: Date.now() }
    return false
  }
}

export async function hasPayrollSubsidiaryColumn(): Promise<boolean> {
  if (payrollSubColumnCache?.value) return true
  if (payrollSubColumnCache && Date.now() - payrollSubColumnCache.checkedAt < 60_000) {
    return false
  }
  const pool = await ensurePostgresReady().catch(() => getPgPool())
  if (!pool) return false
  try {
    const res = await pool.query<{ exists: boolean }>(
      `
        SELECT EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'crm_payroll_runs'
            AND column_name = 'subsidiary_id'
        ) AS exists
      `
    )
    const exists = Boolean(res.rows[0]?.exists)
    payrollSubColumnCache = { value: exists, checkedAt: Date.now() }
    return exists
  } catch {
    payrollSubColumnCache = { value: false, checkedAt: Date.now() }
    return false
  }
}

export async function hasSubsidiaryParentColumn(): Promise<boolean> {
  if (subsidiaryParentColCache?.value) return true
  if (subsidiaryParentColCache && Date.now() - subsidiaryParentColCache.checkedAt < 60_000) {
    return false
  }
  const pool = await ensurePostgresReady().catch(() => getPgPool())
  if (!pool) return false
  try {
    const res = await pool.query<{ exists: boolean }>(
      `
        SELECT EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'admin_subsidiaries'
            AND column_name = 'parent_subsidiary_id'
        ) AS exists
      `
    )
    const exists = Boolean(res.rows[0]?.exists)
    subsidiaryParentColCache = { value: exists, checkedAt: Date.now() }
    return exists
  } catch {
    subsidiaryParentColCache = { value: false, checkedAt: Date.now() }
    return false
  }
}

export async function hasUserPasswordChangedAtColumn(): Promise<boolean> {
  if (userPwChangedColCache?.value) return true
  if (userPwChangedColCache && Date.now() - userPwChangedColCache.checkedAt < 60_000) {
    return false
  }
  const pool = await ensurePostgresReady().catch(() => getPgPool())
  if (!pool) return false
  try {
    const res = await pool.query<{ exists: boolean }>(
      `
        SELECT EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'core_users'
            AND column_name = 'password_changed_at'
        ) AS exists
      `
    )
    const exists = Boolean(res.rows[0]?.exists)
    userPwChangedColCache = { value: exists, checkedAt: Date.now() }
    return exists
  } catch {
    userPwChangedColCache = { value: false, checkedAt: Date.now() }
    return false
  }
}

export async function ensurePostgresReady(): Promise<Pool | null> {
  const pool = getPgPool()
  if (!pool) return null

  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      try {
        if (await isSchemaReadyReadOnly(pool)) {
          return pool
        }
        try {
          await migratePostgresSchema()
          empSubTableCache = null
          supSubTableCache = null
          payrollSubColumnCache = null
          subsidiaryParentColCache = null
          userPwChangedColCache = null
          return pool
        } catch (migrateErr) {
          const fallback = await checkCoreTablesAndSeedsReady(pool).catch(() => ({
            coreReady: false,
            pendingMigrations: [],
          }))
          if (fallback.coreReady) {
            if (!warnedPendingDdl) {
              warnedPendingDdl = true
              console.warn(
                `Migration check skipped under restricted runtime role; core schema is operational:`,
                migrateErr instanceof Error ? migrateErr.message : migrateErr
              )
            }
            return pool
          }
          throw migrateErr
        }
      } catch (err) {
        schemaReadyPromise = null
        throw err
      }
    })()
  }

  return schemaReadyPromise
}

export async function queryPg<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  const pool = await ensurePostgresReady()
  if (!pool) {
    throw new Error('PostgreSQL pool is not configured.')
  }
  return pool.query<T>(text, params)
}

export async function withPgTransaction<T>(
  organizationId: string | null,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const pool = await ensurePostgresReady()
  if (!pool) {
    throw new Error('PostgreSQL pool is not configured.')
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    if (organizationId) {
      await client.query(`SELECT set_config('app.current_organization_id', $1, true)`, [organizationId])
    }
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

export async function getOrganizationFolioScheme(organizationId: string): Promise<FolioPrefixScheme> {
  if (!isPostgresEnabled()) return 'es'
  try {
    const res = await queryPg<{ scheme: string | null }>(
      `
        SELECT locale_settings->>'folioPrefixScheme' AS scheme
        FROM cfg_workspace_settings
        WHERE organization_id = $1 AND deleted_at IS NULL
        LIMIT 1
      `,
      [organizationId]
    )
    return normalizeFolioPrefixScheme(res.rows[0]?.scheme)
  } catch {
    return 'es'
  }
}

async function getOrganizationFolioSchemePg(
  client: PoolClient,
  organizationId: string
): Promise<FolioPrefixScheme> {
  try {
    const res = await client.query<{ scheme: string | null }>(
      `
        SELECT locale_settings->>'folioPrefixScheme' AS scheme
        FROM cfg_workspace_settings
        WHERE organization_id = $1 AND deleted_at IS NULL
        LIMIT 1
      `,
      [organizationId]
    )
    return normalizeFolioPrefixScheme(res.rows[0]?.scheme)
  } catch {
    return 'es'
  }
}

async function getOrganizationFolioSchemePrisma(
  tx: Prisma.TransactionClient,
  organizationId: string
): Promise<FolioPrefixScheme> {
  try {
    const rows = await tx.$queryRaw<Array<{ scheme: string | null }>>`
      SELECT locale_settings->>'folioPrefixScheme' AS scheme
      FROM cfg_workspace_settings
      WHERE organization_id = ${organizationId}::uuid AND deleted_at IS NULL
      LIMIT 1
    `
    return normalizeFolioPrefixScheme(rows[0]?.scheme)
  } catch {
    return 'es'
  }
}

export async function nextPgFolio(
  client: PoolClient,
  organizationId: string,
  prefix: string,
  year = new Date().getUTCFullYear()
): Promise<string> {
  const scheme = await getOrganizationFolioSchemePg(client, organizationId)
  const resolvedPrefix = resolveFolioPrefix(prefix, scheme)
  const res = await client.query<{ current_value: number }>(
    `
      INSERT INTO sys_folio_sequences (organization_id, prefix, fiscal_year, current_value)
      VALUES ($1, $2, $3, 1)
      ON CONFLICT (organization_id, prefix, fiscal_year)
      DO UPDATE SET current_value = sys_folio_sequences.current_value + 1
      RETURNING current_value
    `,
    [organizationId, resolvedPrefix, year]
  )
  const seq = res.rows[0]?.current_value ?? 1
  return `${resolvedPrefix}-${year}-${String(seq).padStart(3, '0')}`
}

export async function nextPrismaFolio(
  tx: Prisma.TransactionClient,
  organizationId: string,
  prefix: string,
  year = new Date().getUTCFullYear()
): Promise<string> {
  const scheme = await getOrganizationFolioSchemePrisma(tx, organizationId)
  const resolvedPrefix = resolveFolioPrefix(prefix, scheme)
  const rows = await tx.$queryRaw<Array<{ current_value: number }>>`
    INSERT INTO sys_folio_sequences (organization_id, prefix, fiscal_year, current_value)
    VALUES (${organizationId}::uuid, ${resolvedPrefix}, ${year}, 1)
    ON CONFLICT (organization_id, prefix, fiscal_year)
    DO UPDATE SET current_value = sys_folio_sequences.current_value + 1
    RETURNING current_value
  `
  const seq = rows[0]?.current_value ?? 1
  return `${resolvedPrefix}-${year}-${String(seq).padStart(3, '0')}`
}

export interface PgListOptions {
  table: string
  organizationId: string
  query: PaginationQuery
  requestId: string
  selectColumns: string
  searchColumns: string[]
  sortColumnMap: Record<string, string>
  defaultSortColumn?: string
  hasDeletedAt?: boolean
  extraWhere?: Array<{ buildSql: (paramIdx: number) => string; value: unknown }>
}

export async function executePaginatedPgQuery<Row extends QueryResultRow, Mapped>(
  opts: PgListOptions,
  mapRow: (row: Row) => Mapped
): Promise<{ data: Mapped[]; meta: PaginationMeta }> {
  const params: unknown[] = [opts.organizationId]
  const whereClauses: string[] = ['organization_id = $1']

  if (opts.hasDeletedAt !== false && !opts.query.includeDeleted) {
    whereClauses.push('deleted_at IS NULL')
  }

  if (opts.query.externalSource) {
    params.push(opts.query.externalSource.trim().toLowerCase())
    whereClauses.push(`external_source = $${params.length}`)
  }

  if (opts.query.externalId) {
    params.push(opts.query.externalId.trim())
    whereClauses.push(`external_id = $${params.length}`)
  }

  if (opts.extraWhere && opts.extraWhere.length > 0) {
    for (const clause of opts.extraWhere) {
      params.push(clause.value)
      whereClauses.push(clause.buildSql(params.length))
    }
  }

  if (opts.query.search.trim() && opts.searchColumns.length > 0) {
    params.push(`%${opts.query.search.trim()}%`)
    const pIdx = params.length
    const searchExpr = opts.searchColumns
      .map((col) => `COALESCE(${col}::text, '') ILIKE $${pIdx}`)
      .join(' OR ')
    whereClauses.push(`(${searchExpr})`)
  }

  const whereSql = whereClauses.join(' AND ')
  const sortCol =
    opts.sortColumnMap[opts.query.sortBy] ||
    opts.defaultSortColumn ||
    'updated_at'
  const sortDir = opts.query.sortDir === 'asc' ? 'ASC' : 'DESC'

  if (opts.query.page <= 1) {
    const dataParams = [...params, opts.query.pageSize + 1]
    const dataRes = await queryPg<Row>(
      `
        SELECT ${opts.selectColumns}
        FROM ${opts.table}
        WHERE ${whereSql}
        ORDER BY ${sortCol} ${sortDir} NULLS LAST, id DESC
        LIMIT $${dataParams.length}
      `,
      dataParams
    )

    if (dataRes.rows.length <= opts.query.pageSize) {
      const totalItems = dataRes.rows.length
      return {
        data: dataRes.rows.map(mapRow),
        meta: {
          page: 1,
          pageSize: opts.query.pageSize,
          totalItems,
          totalPages: 1,
          hasNext: false,
          hasPrev: false,
          requestId: opts.requestId,
        },
      }
    }

    const countRes = await queryPg<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM ${opts.table} WHERE ${whereSql}`,
      params
    )
    const totalItems = countRes.rows[0]?.total ?? dataRes.rows.length
    const totalPages = Math.max(1, Math.ceil(totalItems / opts.query.pageSize))

    return {
      data: dataRes.rows.slice(0, opts.query.pageSize).map(mapRow),
      meta: {
        page: 1,
        pageSize: opts.query.pageSize,
        totalItems,
        totalPages,
        hasNext: totalPages > 1,
        hasPrev: false,
        requestId: opts.requestId,
      },
    }
  }

  const countRes = await queryPg<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM ${opts.table} WHERE ${whereSql}`,
    params
  )
  const totalItems = countRes.rows[0]?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(totalItems / opts.query.pageSize))
  const safePage = Math.min(Math.max(1, opts.query.page), totalPages)
  const offset = (safePage - 1) * opts.query.pageSize

  const dataParams = [...params, opts.query.pageSize, offset]
  const dataRes = await queryPg<Row>(
    `
      SELECT ${opts.selectColumns}
      FROM ${opts.table}
      WHERE ${whereSql}
      ORDER BY ${sortCol} ${sortDir} NULLS LAST, id DESC
      LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
    `,
    dataParams
  )

  return {
    data: dataRes.rows.map(mapRow),
    meta: {
      page: safePage,
      pageSize: opts.query.pageSize,
      totalItems,
      totalPages,
      hasNext: safePage < totalPages,
      hasPrev: safePage > 1,
      requestId: opts.requestId,
    },
  }
}

export function toIsoString(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  return new Date().toISOString()
}

export function toNullableIsoString(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  return null
}

export function toDateOnlyString(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === 'string') return value.slice(0, 10)
  return new Date().toISOString().slice(0, 10)
}

export function toNullableDateOnlyString(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === 'string') return value.slice(0, 10)
  return null
}

export async function checkDatabaseHealth(): Promise<{ mode: DbConnectionMode; ok: boolean }> {
  const mode = getActiveDbMode()
  const pool = getPgPool()
  if (pool && mode !== 'local-store') {
    try {
      await ensurePostgresReady()
      await pool.query('SELECT 1')
      return { mode, ok: true }
    } catch (err) {
      console.error(`${mode} health check failed:`, err instanceof Error ? err.message : 'Unknown error')
      return { mode, ok: false }
    }
  }
  return { mode: 'local-store', ok: true }
}

export async function closePgPool(): Promise<void> {
  schemaReadyPromise = null
  empSubTableCache = null
  supSubTableCache = null
  payrollSubColumnCache = null
  subsidiaryParentColCache = null
  userPwChangedColCache = null
  if (pgPool) {
    const poolToClose = pgPool
    pgPool = null
    await poolToClose.end().catch(() => {})
  }
}
