import crypto from 'node:crypto'
import type { QueryResultRow } from 'pg'
import {
  hasUserPasswordChangedAtColumn,
  isPostgresEnabled,
  queryPg,
  toIsoString,
  toNullableIsoString,
  withPgTransaction,
} from '../db/postgres.ts'
import {
  DEFAULT_ORG_ID,
  hashSecretSha256,
  persistDb,
  readDb,
  type CoreOrganizationRecord,
  type CoreUserRecord,
  type ExternalApiKeyRecord,
  type PasswordResetTokenRecord,
  type RefreshTokenRecord,
  type RoleDefinitionEntity,
} from '../db/storage.ts'
import {
  STANDARD_SYSTEM_ROLES,
  hydrateMissingStandardRoleSections,
  type BuiltInRoleKey,
} from '../constants/standardRoles.ts'
import type { RoleSectionPermissions } from '../types/common.ts'
import { AppError } from '../errors/AppError.ts'
import { hashPassword } from '../utils/passwordHash.ts'

interface OrganizationRow extends QueryResultRow {
  id: string
  slug: string
  name: string
  status: 'active' | 'suspended'
  plan_tier: 'Growth' | 'Enterprise' | 'Corporate'
  reporting_currency: string
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
}

interface UserRow extends QueryResultRow {
  id: string
  email: string
  full_name: string
  avatar_initials: string
  password_hash: string | null
  password_changed_at?: Date | string | null
  status: 'active' | 'suspended'
  mfa_enrolled?: boolean
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
}

export interface StoredFido2Credential {
  id: string
  label: string
  publicKeyB64: string
  counter: number
  transports?: string[]
  deviceType?: 'singleDevice' | 'multiDevice'
  backedUp?: boolean
  createdAt: string
  lastUsedAt?: string | null
}

export interface PendingWebAuthnChallenge {
  challenge: string
  rpID: string
  origin: string
  expiresAt: string
  label?: string
}

export interface StoredMfaCredential {
  encryptedSecret: string
  totpVerified?: boolean
  recoveryHashes: string[]
  pendingAt?: string
  enrolledAt?: string
  fido2Credentials?: StoredFido2Credential[]
  pendingWebAuthnChallenge?: PendingWebAuthnChallenge | null
}

interface MembershipRow extends QueryResultRow {
  organization_id: string
  role_ids: string[] | null
}

interface RoleRow extends QueryResultRow {
  id: string
  organization_id: string
  name: string
  description: string
  section_permissions: RoleSectionPermissions | null
  built_in_key: BuiltInRoleKey | null
  for_api_integration: boolean
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
  deleted_at: Date | string | null
}

interface ApiKeyRow extends QueryResultRow {
  id: string
  organization_id: string
  name: string
  system_type: string
  description: string
  environment: 'production' | 'sandbox'
  role_id: string
  api_key_prefix: string
  api_key_hash: string
  status: 'active' | 'paused' | 'revoked'
  webhook_callback_url: string
  ip_allowlist: string
  rate_limit_per_min: number
  requests_count: string | number
  last_used_at: Date | string | null
  recent_logs: Array<Record<string, unknown>> | null
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
  updated_at?: Date | string | null
}

function mapOrganizationRow(row: OrganizationRow): CoreOrganizationRecord {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    status: row.status,
    planTier: row.plan_tier,
    reportingCurrency: row.reporting_currency,
    externalId: row.external_id,
    externalSource: row.external_source,
    externalSyncedAt: toNullableIsoString(row.external_synced_at),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  }
}

function mapRoleRow(row: RoleRow): RoleDefinitionEntity {
  return {
    id: row.id,
    organizationId: row.organization_id,
    name: row.name,
    description: row.description,
    sectionPermissions: hydrateMissingStandardRoleSections(row.id, row.built_in_key, row.section_permissions),
    builtInKey: row.built_in_key ?? undefined,
    forApiIntegration: Boolean(row.for_api_integration),
    externalId: row.external_id,
    externalSource: row.external_source,
    externalSyncedAt: toNullableIsoString(row.external_synced_at),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    deletedAt: toNullableIsoString(row.deleted_at),
  }
}

function mapApiKeyRow(row: ApiKeyRow): ExternalApiKeyRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    name: row.name,
    externalSystem: row.system_type,
    description: row.description || '',
    environment: row.environment === 'sandbox' ? 'sandbox' : 'production',
    roleId: row.role_id,
    keyPrefix: row.api_key_prefix,
    keyHash: row.api_key_hash,
    status: row.status,
    webhookCallbackUrl: row.webhook_callback_url || '',
    ipAllowlist: row.ip_allowlist || '',
    rateLimitPerMin: Number(row.rate_limit_per_min) || 120,
    requestsCount: Number(row.requests_count) || 0,
    lastUsedAt: toNullableIsoString(row.last_used_at),
    recentLogs: Array.isArray(row.recent_logs) ? row.recent_logs : [],
    externalId: row.external_id,
    externalSource: row.external_source,
    externalSyncedAt: toNullableIsoString(row.external_synced_at),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at ?? row.created_at),
  }
}

async function readFallbackPasswordChangedAt(
  userId: string,
  organizationIds: string[]
): Promise<string | null> {
  const candidates = Array.from(new Set([...organizationIds, DEFAULT_ORG_ID].filter(Boolean)))
  if (candidates.length === 0) return null
  try {
    const res = await queryPg<{ changed_at: string | null }>(
      `
        SELECT security_settings->'_passwordChangedAt'->>$1 AS changed_at
        FROM cfg_workspace_settings
        WHERE organization_id = ANY($2::uuid[])
          AND deleted_at IS NULL
          AND security_settings->'_passwordChangedAt'->>$1 IS NOT NULL
        ORDER BY updated_at DESC
        LIMIT 1
      `,
      [userId, candidates]
    )
    const raw = res.rows[0]?.changed_at
    if (raw && Number.isFinite(Date.parse(raw))) {
      return raw
    }
  } catch {
    // Fallback to updated_at / created_at on caller
  }
  return null
}

async function writeFallbackPasswordChangedAt(
  userId: string,
  organizationIds: string[],
  changedAtIso = new Date().toISOString()
): Promise<void> {
  const candidates = Array.from(new Set([...organizationIds, DEFAULT_ORG_ID].filter(Boolean)))
  const targetOrgId = candidates[0]
  if (!targetOrgId) return
  try {
    await withPgTransaction(targetOrgId, async (client) => {
      const res = await client.query<{ security_settings: Record<string, unknown> | null }>(
        `
          SELECT security_settings
          FROM cfg_workspace_settings
          WHERE organization_id = $1 AND deleted_at IS NULL
          LIMIT 1
          FOR UPDATE
        `,
        [targetOrgId]
      )
      if (!res.rows[0]) {
        await client.query(
          `
            INSERT INTO cfg_workspace_settings (organization_id, security_settings)
            VALUES ($1, jsonb_build_object('_passwordChangedAt', jsonb_build_object($2::text, $3::text)))
            ON CONFLICT (organization_id) DO NOTHING
          `,
          [targetOrgId, userId, changedAtIso]
        )
        return
      }
      const sec =
        res.rows[0].security_settings && typeof res.rows[0].security_settings === 'object'
          ? { ...res.rows[0].security_settings }
          : {}
      const map =
        sec._passwordChangedAt && typeof sec._passwordChangedAt === 'object'
          ? { ...(sec._passwordChangedAt as Record<string, string>) }
          : {}
      map[userId] = changedAtIso
      sec._passwordChangedAt = map
      await client.query(
        `
          UPDATE cfg_workspace_settings
          SET security_settings = $2::jsonb,
              updated_at = NOW()
          WHERE organization_id = $1
        `,
        [targetOrgId, JSON.stringify(sec)]
      )
    })
  } catch {
    // Best-effort fallback when runtime role lacks DDL
  }
}

async function hydratePgUser(userRow: UserRow, hasPwChangedCol: boolean): Promise<CoreUserRecord> {
  const memRes = await queryPg<MembershipRow>(
    `
      SELECT organization_id, role_ids
      FROM core_organization_memberships
      WHERE user_id = $1 AND status = 'active' AND deleted_at IS NULL
    `,
    [userRow.id]
  )
  const organizationIds: string[] = []
  const rolesByOrg: Record<string, string[]> = {}
  for (const m of memRes.rows) {
    organizationIds.push(m.organization_id)
    rolesByOrg[m.organization_id] = Array.isArray(m.role_ids) ? m.role_ids : []
  }

  const passwordChangedAt = hasPwChangedCol
    ? toNullableIsoString(userRow.password_changed_at) ||
      toIsoString(userRow.updated_at ?? userRow.created_at)
    : (await readFallbackPasswordChangedAt(userRow.id, organizationIds)) ||
      toIsoString(userRow.updated_at ?? userRow.created_at)

  return {
    id: userRow.id,
    email: userRow.email,
    fullName: userRow.full_name,
    avatarInitials: userRow.avatar_initials,
    passwordHash: userRow.password_hash || '',
    passwordChangedAt,
    status: userRow.status,
    mfaEnrolled: Boolean(userRow.mfa_enrolled),
    organizationIds,
    rolesByOrg,
    externalId: userRow.external_id,
    externalSource: userRow.external_source,
    externalSyncedAt: toNullableIsoString(userRow.external_synced_at),
    createdAt: toIsoString(userRow.created_at),
    updatedAt: toIsoString(userRow.updated_at),
  }
}

const refreshTokenRegistry = new Map<string, RefreshTokenRecord>()
const revokedTokenFamilies = new Set<string>()

function pruneExpiredRefreshTokens(nowMs = Date.now()): void {
  if (refreshTokenRegistry.size <= 500) return
  for (const [id, rec] of refreshTokenRegistry.entries()) {
    const expMs = Date.parse(rec.expiresAt)
    if (Number.isFinite(expMs) && expMs < nowMs) {
      refreshTokenRegistry.delete(id)
    }
  }
}

export class AuthRepository {
  async hasAnyUser(): Promise<boolean> {
    if (isPostgresEnabled()) {
      const res = await queryPg<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM core_users WHERE deleted_at IS NULL`
      )
      return (res.rows[0]?.cnt ?? 0) > 0
    }

    const db = readDb()
    return db.users.length > 0
  }

  async hasAnyAdminUser(): Promise<boolean> {
    if (isPostgresEnabled()) {
      const res = await queryPg<{ has_admin: boolean }>(
        `
          SELECT EXISTS (
            SELECT 1
            FROM core_users u
            JOIN core_organization_memberships m ON m.user_id = u.id
            WHERE u.deleted_at IS NULL
              AND u.status = 'active'
              AND m.deleted_at IS NULL
              AND m.status = 'active'
              AND 'Administrador' = ANY(m.role_ids)
          ) AS has_admin
        `
      )
      return Boolean(res.rows[0]?.has_admin)
    }

    const db = readDb()
    return db.users.some(
      (u) =>
        u.status === 'active' &&
        Object.values(u.rolesByOrg).some((roles) => roles.includes('Administrador'))
    )
  }

  async hasConstitutedCompany(): Promise<boolean> {
    if (isPostgresEnabled()) {
      const res = await queryPg<{ has_company: boolean }>(
        `
          SELECT EXISTS (
            SELECT 1
            FROM cfg_workspace_settings ws
            JOIN core_organizations org ON org.id = ws.organization_id
            WHERE ws.deleted_at IS NULL
              AND org.deleted_at IS NULL
              AND org.status = 'active'
              AND (ws.general_settings->>'setupCompleted') = 'true'
          ) AS has_company
        `
      )
      return Boolean(res.rows[0]?.has_company)
    }

    const db = readDb()
    return db.workspaceSettings.some(
      (ws) =>
        !ws.deletedAt &&
        ws.generalSettings?.setupCompleted === true &&
        db.organizations.some((o) => o.id === ws.organizationId && o.status === 'active')
    )
  }

  async findUserByEmail(email: string): Promise<CoreUserRecord | undefined> {
    const normalized = email.trim().toLowerCase()
    if (isPostgresEnabled()) {
      const hasPwCol = await hasUserPasswordChangedAtColumn()
      const pwSelect = hasPwCol ? 'password_hash, password_changed_at' : 'password_hash'
      const res = await queryPg<UserRow>(
        `
          SELECT id, email, full_name, avatar_initials, ${pwSelect}, status, mfa_enrolled,
                 external_id, external_source, external_synced_at, created_at, updated_at
          FROM core_users
          WHERE LOWER(email) = $1 AND deleted_at IS NULL
          LIMIT 1
        `,
        [normalized]
      )
      return res.rows[0] ? hydratePgUser(res.rows[0], hasPwCol) : undefined
    }

    const db = readDb()
    return db.users.find((u) => u.email.toLowerCase() === normalized)
  }

  async findUserById(userId: string): Promise<CoreUserRecord | undefined> {
    if (isPostgresEnabled()) {
      const hasPwCol = await hasUserPasswordChangedAtColumn()
      const pwSelect = hasPwCol ? 'password_hash, password_changed_at' : 'password_hash'
      const res = await queryPg<UserRow>(
        `
          SELECT id, email, full_name, avatar_initials, ${pwSelect}, status, mfa_enrolled,
                 external_id, external_source, external_synced_at, created_at, updated_at
          FROM core_users
          WHERE id = $1 AND deleted_at IS NULL
          LIMIT 1
        `,
        [userId]
      )
      return res.rows[0] ? hydratePgUser(res.rows[0], hasPwCol) : undefined
    }

    const db = readDb()
    return db.users.find((u) => u.id === userId)
  }

  async findUserByExternal(externalSource: string, externalId: string): Promise<CoreUserRecord | undefined> {
    const src = externalSource.trim().toLowerCase()
    if (isPostgresEnabled()) {
      const hasPwCol = await hasUserPasswordChangedAtColumn()
      const pwSelect = hasPwCol ? 'password_hash, password_changed_at' : 'password_hash'
      const res = await queryPg<UserRow>(
        `
          SELECT id, email, full_name, avatar_initials, ${pwSelect}, status, mfa_enrolled,
                 external_id, external_source, external_synced_at, created_at, updated_at
          FROM core_users
          WHERE external_source = $1 AND external_id = $2 AND deleted_at IS NULL
          LIMIT 1
        `,
        [src, externalId]
      )
      return res.rows[0] ? hydratePgUser(res.rows[0], hasPwCol) : undefined
    }

    const db = readDb()
    return db.users.find((u) => u.externalSource === src && u.externalId === externalId)
  }

  async findActiveOrganization(organizationId: string): Promise<CoreOrganizationRecord | undefined> {
    if (isPostgresEnabled()) {
      const res = await queryPg<OrganizationRow>(
        `
          SELECT id, slug, name, status, plan_tier, reporting_currency,
                 external_id, external_source, external_synced_at, created_at, updated_at
          FROM core_organizations
          WHERE id = $1 AND status = 'active' AND deleted_at IS NULL
          LIMIT 1
        `,
        [organizationId]
      )
      return res.rows[0] ? mapOrganizationRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return db.organizations.find((o) => o.id === organizationId && o.status === 'active')
  }

  async getJwtTenantAuthContext(
    userId: string,
    organizationId: string
  ): Promise<{
    organizationActive: boolean
    setupCompleted: boolean
    user: {
      id: string
      email: string
      fullName: string
      status: 'active' | 'suspended'
      mfaEnrolled: boolean
      roleIds: string[]
      hasOrgMembership: boolean
    } | null
  }> {
    if (isPostgresEnabled()) {
      const res = await queryPg<{
        org_id: string
        user_id: string | null
        email: string | null
        full_name: string | null
        user_status: 'active' | 'suspended' | null
        mfa_enrolled: boolean | null
        org_role_ids: string[] | null
        setup_completed: boolean | null
      }>(
        `
          SELECT
            o.id AS org_id,
            u.id AS user_id,
            u.email,
            u.full_name,
            u.status AS user_status,
            u.mfa_enrolled,
            m.role_ids AS org_role_ids,
            COALESCE((ws.general_settings->>'setupCompleted') = 'true', FALSE) AS setup_completed
          FROM core_organizations o
          LEFT JOIN core_users u
            ON u.id = $1 AND u.deleted_at IS NULL
          LEFT JOIN core_organization_memberships m
            ON m.organization_id = o.id AND m.user_id = u.id AND m.status = 'active' AND m.deleted_at IS NULL
          LEFT JOIN cfg_workspace_settings ws
            ON ws.organization_id = o.id AND ws.deleted_at IS NULL
          WHERE o.id = $2 AND o.status = 'active' AND o.deleted_at IS NULL
          LIMIT 1
        `,
        [userId, organizationId]
      )

      const row = res.rows[0]
      if (!row) {
        return { organizationActive: false, setupCompleted: false, user: null }
      }

      if (!row.user_id) {
        return {
          organizationActive: true,
          setupCompleted: Boolean(row.setup_completed),
          user: null,
        }
      }

      return {
        organizationActive: true,
        setupCompleted: Boolean(row.setup_completed),
        user: {
          id: row.user_id,
          email: row.email || '',
          fullName: row.full_name || '',
          status: row.user_status === 'active' ? 'active' : 'suspended',
          mfaEnrolled: Boolean(row.mfa_enrolled),
          roleIds: Array.isArray(row.org_role_ids) ? row.org_role_ids : [],
          hasOrgMembership: Array.isArray(row.org_role_ids),
        },
      }
    }

    const db = readDb()
    const org = db.organizations.find((o) => o.id === organizationId && o.status === 'active')
    if (!org) {
      return { organizationActive: false, setupCompleted: false, user: null }
    }
    const ws = db.workspaceSettings.find(
      (item) => item.organizationId === organizationId && !item.deletedAt
    )
    const setupCompleted = ws?.generalSettings?.setupCompleted === true
    const user = db.users.find((u) => u.id === userId)
    if (!user) {
      return { organizationActive: true, setupCompleted, user: null }
    }
    return {
      organizationActive: true,
      setupCompleted,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        status: user.status,
        mfaEnrolled: Boolean(user.mfaEnrolled),
        roleIds: user.rolesByOrg[organizationId] || [],
        hasOrgMembership: user.organizationIds.includes(organizationId),
      },
    }
  }

  async findActiveApiKeyByHash(
    organizationId: string,
    keyHash: string
  ): Promise<ExternalApiKeyRecord | undefined> {
    if (isPostgresEnabled()) {
      const res = await queryPg<ApiKeyRow>(
        `
          SELECT id, organization_id, name, system_type, description, environment, role_id,
                 api_key_prefix, api_key_hash, status, webhook_callback_url, ip_allowlist,
                 rate_limit_per_min, requests_count, last_used_at, recent_logs,
                 external_id, external_source, external_synced_at, created_at, updated_at
          FROM cfg_external_integrations
          WHERE organization_id = $1 AND api_key_hash = $2 AND status = 'active'
          LIMIT 1
        `,
        [organizationId, keyHash]
      )
      return res.rows[0] ? mapApiKeyRow(res.rows[0]) : undefined
    }

    const db = readDb()
    const found = db.apiKeys.find(
      (k) => k.keyHash === keyHash && k.organizationId === organizationId && k.status === 'active'
    )
    if (!found) return undefined
    return {
      ...found,
      description: found.description || '',
      environment: found.environment || 'production',
      webhookCallbackUrl: found.webhookCallbackUrl || '',
      ipAllowlist: found.ipAllowlist || '',
      requestsCount: found.requestsCount ?? 0,
      lastUsedAt: found.lastUsedAt ?? null,
      recentLogs: Array.isArray(found.recentLogs) ? found.recentLogs : [],
      updatedAt: found.updatedAt || found.createdAt,
    }
  }

  async recordApiKeyUsage(
    organizationId: string,
    id: string,
    logEntry?: Record<string, unknown>
  ): Promise<void> {
    const now = new Date().toISOString()
    if (isPostgresEnabled()) {
      if (logEntry) {
        await queryPg(
          `
            UPDATE cfg_external_integrations
            SET requests_count = requests_count + 1,
                last_used_at = NOW(),
                recent_logs = (
                  SELECT COALESCE(jsonb_agg(item), '[]'::jsonb)
                  FROM (
                    SELECT item
                    FROM jsonb_array_elements(jsonb_build_array($3::jsonb) || COALESCE(recent_logs, '[]'::jsonb)) AS item
                    LIMIT 25
                  ) sub
                ),
                updated_at = NOW()
            WHERE organization_id = $1 AND id = $2
          `,
          [organizationId, id, JSON.stringify(logEntry)]
        )
      } else {
        await queryPg(
          `
            UPDATE cfg_external_integrations
            SET requests_count = requests_count + 1,
                last_used_at = NOW(),
                updated_at = NOW()
            WHERE organization_id = $1 AND id = $2
          `,
          [organizationId, id]
        )
      }
      return
    }

    const db = readDb()
    const idx = db.apiKeys.findIndex((k) => k.organizationId === organizationId && k.id === id)
    if (idx === -1) return
    const curr = db.apiKeys[idx]
    const prevLogs = Array.isArray(curr.recentLogs) ? curr.recentLogs : []
    db.apiKeys[idx] = {
      ...curr,
      requestsCount: (curr.requestsCount ?? 0) + 1,
      lastUsedAt: now,
      recentLogs: logEntry ? [logEntry, ...prevLogs].slice(0, 25) : prevLogs,
      updatedAt: now,
    }
    persistDb(db)
  }

  async listOrganizationsForUser(user: CoreUserRecord): Promise<CoreOrganizationRecord[]> {
    if (isPostgresEnabled()) {
      if (user.organizationIds.length === 0) return []
      const res = await queryPg<OrganizationRow>(
        `
          SELECT id, slug, name, status, plan_tier, reporting_currency,
                 external_id, external_source, external_synced_at, created_at, updated_at
          FROM core_organizations
          WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL
          ORDER BY created_at ASC
        `,
        [user.organizationIds]
      )
      return res.rows.map(mapOrganizationRow)
    }

    const db = readDb()
    return db.organizations.filter((o) => user.organizationIds.includes(o.id))
  }

  async listRolesForOrgByIds(organizationId: string, roleIds: string[]): Promise<RoleDefinitionEntity[]> {
    if (roleIds.length === 0) return []
    if (isPostgresEnabled()) {
      const res = await queryPg<RoleRow>(
        `
          SELECT id, organization_id, name, description, section_permissions, built_in_key,
                 for_api_integration, external_id, external_source, external_synced_at,
                 created_at, updated_at, deleted_at
          FROM cfg_roles
          WHERE organization_id = $1 AND id = ANY($2::text[]) AND deleted_at IS NULL
        `,
        [organizationId, roleIds]
      )
      return res.rows.map(mapRoleRow)
    }

    const db = readDb()
    return db.roles
      .filter((r) => r.organizationId === organizationId && !r.deletedAt && roleIds.includes(r.id))
      .map((r) => ({
        ...r,
        sectionPermissions: hydrateMissingStandardRoleSections(r.id, r.builtInKey, r.sectionPermissions),
      }))
  }

  async listRolesForUserInOrg(userId: string, organizationId: string): Promise<RoleDefinitionEntity[]> {
    const user = await this.findUserById(userId)
    if (!user) return []
    const roleIds = user.rolesByOrg[organizationId] || []
    return this.listRolesForOrgByIds(organizationId, roleIds)
  }

  async createInitialAdmin(params: {
    email: string
    fullName: string
    password: string
    externalId?: string | null
    externalSource?: string | null
  }): Promise<CoreUserRecord> {
    const email = params.email.trim().toLowerCase()
    const fullName = params.fullName.trim()
    const initials =
      fullName
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() || '')
        .join('') || 'AD'
    const passwordHash = await hashPassword(params.password)
    const externalId = params.externalId?.trim() || null
    const externalSource = params.externalSource?.trim().toLowerCase() || null
    const externalSyncedAt = externalId ? new Date().toISOString() : null

    if (isPostgresEnabled()) {
      const hasPwCol = await hasUserPasswordChangedAtColumn()
      return withPgTransaction(DEFAULT_ORG_ID, async (client) => {
        await client.query(`SELECT pg_advisory_xact_lock(748291)`)
        const countRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM core_users WHERE deleted_at IS NULL`
        )
        if ((countRes.rows[0]?.cnt ?? 0) > 0) {
          throw new AppError(
            409,
            'INVALID_STATE_TRANSITION',
            'El administrador inicial ya fue configurado.'
          )
        }

        const userId = crypto.randomUUID()
        const userRes = await client.query<UserRow>(
          hasPwCol
            ? `
                INSERT INTO core_users (
                  id, oidc_subject, email, full_name, avatar_initials, password_hash, password_changed_at, status,
                  external_id, external_source, external_synced_at
                )
                VALUES ($1, $2, $3, $4, $5, $6, NOW(), 'active', $7, $8, $9)
                RETURNING id, email, full_name, avatar_initials, password_hash, password_changed_at, status,
                          external_id, external_source, external_synced_at, created_at, updated_at
              `
            : `
                INSERT INTO core_users (
                  id, oidc_subject, email, full_name, avatar_initials, password_hash, status,
                  external_id, external_source, external_synced_at
                )
                VALUES ($1, $2, $3, $4, $5, $6, 'active', $7, $8, $9)
                RETURNING id, email, full_name, avatar_initials, password_hash, status,
                          external_id, external_source, external_synced_at, created_at, updated_at
              `,
          [
            userId,
            `local:${email}`,
            email,
            fullName,
            initials,
            passwordHash,
            externalId,
            externalSource,
            externalSyncedAt,
          ]
        )

        await client.query(
          `
            INSERT INTO core_organization_memberships (
              organization_id, user_id, status, primary_role_id, role_ids,
              external_id, external_source, external_synced_at
            )
            VALUES ($1, $2, 'active', 'Administrador', ARRAY['Administrador']::text[], $3, $4, $5)
          `,
          [DEFAULT_ORG_ID, userId, externalId, externalSource, externalSyncedAt]
        )

        const nowIso = toIsoString(userRes.rows[0]?.created_at)
        await client.query(
          `
            INSERT INTO cfg_workspace_settings (organization_id, security_settings)
            VALUES ($1, jsonb_build_object('_accountOwnerUserId', $2::text, '_passwordChangedAt', jsonb_build_object($2::text, $3::text)))
            ON CONFLICT (organization_id) DO UPDATE
              SET security_settings = COALESCE(cfg_workspace_settings.security_settings, '{}'::jsonb)
                    || jsonb_build_object('_accountOwnerUserId', $2::text, '_passwordChangedAt', jsonb_build_object($2::text, $3::text)),
                  updated_at = NOW()
          `,
          [DEFAULT_ORG_ID, userId, nowIso]
        )

        const u = userRes.rows[0]
        return {
          id: u.id,
          email: u.email,
          fullName: u.full_name,
          avatarInitials: u.avatar_initials,
          passwordHash: u.password_hash || '',
          passwordChangedAt: toNullableIsoString(u.password_changed_at) || nowIso,
          status: u.status,
          organizationIds: [DEFAULT_ORG_ID],
          rolesByOrg: { [DEFAULT_ORG_ID]: ['Administrador'] },
          externalId: u.external_id,
          externalSource: u.external_source,
          externalSyncedAt: toNullableIsoString(u.external_synced_at),
          createdAt: toIsoString(u.created_at),
          updatedAt: toIsoString(u.updated_at),
          mfaEnrolled: Boolean(u.mfa_enrolled),
        }
      })
    }

    const db = readDb()
    if (db.users.length > 0) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'El administrador inicial ya fue configurado.'
      )
    }
    const now = new Date().toISOString()
    const user: CoreUserRecord = {
      id: crypto.randomUUID(),
      email,
      fullName,
      avatarInitials: initials,
      passwordHash,
      passwordChangedAt: now,
      status: 'active',
      mfaEnrolled: false,
      organizationIds: [DEFAULT_ORG_ID],
      rolesByOrg: { [DEFAULT_ORG_ID]: ['Administrador'] },
      externalId,
      externalSource,
      externalSyncedAt,
      createdAt: now,
      updatedAt: now,
    }
    db.users.push(user)
    const wsIdx = db.workspaceSettings.findIndex((s) => s.organizationId === DEFAULT_ORG_ID && !s.deletedAt)
    if (wsIdx !== -1) {
      db.workspaceSettings[wsIdx] = {
        ...db.workspaceSettings[wsIdx],
        securitySettings: {
          ...db.workspaceSettings[wsIdx].securitySettings,
          _accountOwnerUserId: user.id,
        },
        updatedAt: now,
      }
    }
    persistDb(db)
    return user
  }

  async createInstallationAccount(params: {
    email: string
    fullName: string
    password: string
    encryptedMfaSecret: string
    isFirstSystemInstall: boolean
  }): Promise<{ user: CoreUserRecord; organizationId: string }> {
    const email = params.email.trim().toLowerCase()
    const fullName = params.fullName.trim()
    const initials =
      fullName
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() || '')
        .join('') || 'AD'
    const passwordHash = await hashPassword(params.password)
    const now = new Date().toISOString()
    const userId = crypto.randomUUID()
    const targetOrgId = params.isFirstSystemInstall ? DEFAULT_ORG_ID : crypto.randomUUID()
    const initialSlug = `cuenta-${targetOrgId.slice(0, 8)}`
    const initialGeneral = {
      setupCompleted: false,
      workspaceName: 'Nueva Empresa',
      primaryEmail: email,
      mainCountry: 'MX',
      reportingCurrency: 'MXN',
    }
    const initialSecurity = {
      twoFactorEnabled: false,
      requireMfaForAdmins: true,
      sessionTimeoutMinutes: 480,
      enforceIpAllowlist: false,
      passwordMinLength: 8,
      _accountOwnerUserId: userId,
      _passwordChangedAt: {
        [userId]: now,
      },
      _mfaCredentials: {
        [userId]: {
          encryptedSecret: params.encryptedMfaSecret,
          totpVerified: false,
          recoveryHashes: [],
          pendingAt: now,
        },
      },
    }

    if (isPostgresEnabled()) {
      const hasPwCol = await hasUserPasswordChangedAtColumn()
      return withPgTransaction(targetOrgId, async (client) => {
        await client.query(`SELECT pg_advisory_xact_lock(748291)`)
        const countRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM core_users WHERE deleted_at IS NULL`
        )
        if ((countRes.rows[0]?.cnt ?? 0) > 0) {
          throw new AppError(
            409,
            'INVALID_STATE_TRANSITION',
            'La cuenta administradora inicial ya fue creada. Inicia sesión para continuar o administrar el sistema.'
          )
        }
        if (!params.isFirstSystemInstall) {
          await client.query(
            `
              INSERT INTO core_organizations (id, slug, name, status, plan_tier, reporting_currency)
              VALUES ($1, $2, $3, 'active', 'Enterprise', 'MXN')
            `,
            [targetOrgId, initialSlug, 'Nueva Empresa']
          )
        }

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
              targetOrgId,
              role.name,
              role.description,
              JSON.stringify(role.sectionPermissions),
              role.builtInKey,
            ]
          )
        }

        await client.query(
          `
            INSERT INTO cfg_workspace_settings (
              organization_id, general_settings, organization_settings, locale_settings, security_settings
            )
            VALUES ($1, $2::jsonb, '{}'::jsonb, '{"language":"es","countryCode":"MX","dateFormat":"DD/MM/YYYY","numberFormat":"comma_dot","firstDayOfWeek":"monday"}'::jsonb, $3::jsonb)
            ON CONFLICT (organization_id) DO UPDATE
              SET general_settings = COALESCE(cfg_workspace_settings.general_settings, '{}'::jsonb) || $2::jsonb,
                  security_settings = COALESCE(cfg_workspace_settings.security_settings, '{}'::jsonb) || $3::jsonb,
                  updated_at = NOW()
          `,
          [targetOrgId, JSON.stringify(initialGeneral), JSON.stringify(initialSecurity)]
        )

        const userRes = await client.query<UserRow>(
          hasPwCol
            ? `
                INSERT INTO core_users (
                  id, oidc_subject, email, full_name, avatar_initials, password_hash, password_changed_at, status, mfa_enrolled
                )
                VALUES ($1, $2, $3, $4, $5, $6, NOW(), 'active', FALSE)
                RETURNING id, email, full_name, avatar_initials, password_hash, password_changed_at, status, mfa_enrolled,
                          external_id, external_source, external_synced_at, created_at, updated_at
              `
            : `
                INSERT INTO core_users (
                  id, oidc_subject, email, full_name, avatar_initials, password_hash, status, mfa_enrolled
                )
                VALUES ($1, $2, $3, $4, $5, $6, 'active', FALSE)
                RETURNING id, email, full_name, avatar_initials, password_hash, status, mfa_enrolled,
                          external_id, external_source, external_synced_at, created_at, updated_at
              `,
          [userId, `local:${email}`, email, fullName, initials, passwordHash]
        )

        await client.query(
          `
            INSERT INTO core_organization_memberships (
              organization_id, user_id, status, primary_role_id, role_ids
            )
            VALUES ($1, $2, 'active', 'Administrador', ARRAY['Administrador']::text[])
          `,
          [targetOrgId, userId]
        )

        const u = userRes.rows[0]
        return {
          organizationId: targetOrgId,
          user: {
            id: u.id,
            email: u.email,
            fullName: u.full_name,
            avatarInitials: u.avatar_initials,
            passwordHash: u.password_hash || '',
            passwordChangedAt: toNullableIsoString(u.password_changed_at) || now,
            status: u.status,
            mfaEnrolled: Boolean(u.mfa_enrolled),
            organizationIds: [targetOrgId],
            rolesByOrg: { [targetOrgId]: ['Administrador'] },
            externalId: u.external_id,
            externalSource: u.external_source,
            externalSyncedAt: toNullableIsoString(u.external_synced_at),
            createdAt: toIsoString(u.created_at),
            updatedAt: toIsoString(u.updated_at),
          },
        }
      })
    }

    const db = readDb()
    if (db.users.length > 0) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'La cuenta administradora inicial ya fue creada. Inicia sesión para continuar o administrar el sistema.'
      )
    }
    if (!params.isFirstSystemInstall) {
      db.organizations.push({
        id: targetOrgId,
        slug: initialSlug,
        name: 'Nueva Empresa',
        status: 'active',
        planTier: 'Enterprise',
        reportingCurrency: 'MXN',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
      })
    }
    for (const role of STANDARD_SYSTEM_ROLES) {
      const existingRoleIdx = db.roles.findIndex(
        (r) => r.organizationId === targetOrgId && r.id === role.id
      )
      if (existingRoleIdx === -1) {
        db.roles.push({
          id: role.id,
          organizationId: targetOrgId,
          name: role.name,
          description: role.description,
          sectionPermissions: structuredClone(role.sectionPermissions),
          builtInKey: role.builtInKey,
          forApiIntegration: false,
          externalId: null,
          externalSource: null,
          externalSyncedAt: null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        })
      } else if (db.roles[existingRoleIdx].deletedAt || !db.roles[existingRoleIdx].builtInKey) {
        db.roles[existingRoleIdx] = {
          ...db.roles[existingRoleIdx],
          builtInKey: db.roles[existingRoleIdx].builtInKey || role.builtInKey,
          forApiIntegration: false,
          deletedAt: null,
          updatedAt: now,
        }
      }
    }

    const existingSettingsIdx = db.workspaceSettings.findIndex(
      (s) => s.organizationId === targetOrgId && !s.deletedAt
    )
    if (existingSettingsIdx === -1) {
      db.workspaceSettings.push({
        id: crypto.randomUUID(),
        organizationId: targetOrgId,
        generalSettings: initialGeneral,
        organizationSettings: {},
        localeSettings: {
          language: 'es',
          countryCode: 'MX',
          dateFormat: 'DD/MM/YYYY',
          numberFormat: 'comma_dot',
          firstDayOfWeek: 'monday',
        },
        securitySettings: initialSecurity,
        appearanceSettings: { theme: 'light', density: 'comfortable', accentPreset: 'green' },
        notificationSettings: {},
        planSettings: { tier: 'Enterprise', billingCycle: 'annual', autoRenew: true },
        marginAlertSettings: {},
        defaultNewUserRole: 'Operaciones',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
    } else {
      const prev = db.workspaceSettings[existingSettingsIdx]
      db.workspaceSettings[existingSettingsIdx] = {
        ...prev,
        generalSettings: { ...prev.generalSettings, ...initialGeneral },
        securitySettings: { ...prev.securitySettings, ...initialSecurity },
        updatedAt: now,
      }
    }

    const user: CoreUserRecord = {
      id: userId,
      email,
      fullName,
      avatarInitials: initials,
      passwordHash,
      passwordChangedAt: now,
      status: 'active',
      mfaEnrolled: false,
      organizationIds: [targetOrgId],
      rolesByOrg: { [targetOrgId]: ['Administrador'] },
      externalId: null,
      externalSource: null,
      externalSyncedAt: null,
      createdAt: now,
      updatedAt: now,
    }
    db.users.push(user)
    persistDb(db)
    return { user, organizationId: targetOrgId }
  }

  async getUserMfaCredential(organizationId: string, userId: string): Promise<StoredMfaCredential | null> {
    if (isPostgresEnabled()) {
      const res = await queryPg<{ security_settings: Record<string, unknown> | null }>(
        `
          SELECT security_settings
          FROM cfg_workspace_settings
          WHERE organization_id = $1 AND deleted_at IS NULL
          LIMIT 1
        `,
        [organizationId]
      )
      const sec = res.rows[0]?.security_settings
      const credsMap = (sec?._mfaCredentials as Record<string, StoredMfaCredential> | undefined) || {}
      return credsMap[userId] || null
    }

    const db = readDb()
    const ws = db.workspaceSettings.find((s) => s.organizationId === organizationId && !s.deletedAt)
    const credsMap =
      (ws?.securitySettings?._mfaCredentials as Record<string, StoredMfaCredential> | undefined) || {}
    return credsMap[userId] || null
  }

  async saveUserMfaCredential(
    organizationId: string,
    userId: string,
    credentialPatch: Partial<StoredMfaCredential>,
    opts?: { markEnrolled?: boolean }
  ): Promise<void> {
    const now = new Date().toISOString()

    if (isPostgresEnabled()) {
      await withPgTransaction(organizationId, async (client) => {
        const res = await client.query<{ security_settings: Record<string, unknown> | null }>(
          `
            SELECT security_settings
            FROM cfg_workspace_settings
            WHERE organization_id = $1 AND deleted_at IS NULL
            LIMIT 1
            FOR UPDATE
          `,
          [organizationId]
        )

        const currentSec =
          res.rows[0]?.security_settings && typeof res.rows[0].security_settings === 'object'
            ? { ...res.rows[0].security_settings }
            : {}
        const currentMap =
          currentSec._mfaCredentials && typeof currentSec._mfaCredentials === 'object'
            ? { ...(currentSec._mfaCredentials as Record<string, StoredMfaCredential>) }
            : {}
        const prevCred = currentMap[userId] || { encryptedSecret: '', recoveryHashes: [] }
        currentMap[userId] = {
          ...prevCred,
          ...credentialPatch,
        }
        currentSec._mfaCredentials = currentMap
        if (opts?.markEnrolled) {
          currentSec.twoFactorEnabled = true
          currentSec.requireMfaForAdmins = true
        }

        if (res.rows.length > 0) {
          await client.query(
            `
              UPDATE cfg_workspace_settings
              SET security_settings = $2::jsonb,
                  updated_at = NOW()
              WHERE organization_id = $1
            `,
            [organizationId, JSON.stringify(currentSec)]
          )
        } else {
          await client.query(
            `
              INSERT INTO cfg_workspace_settings (organization_id, security_settings)
              VALUES ($1, $2::jsonb)
            `,
            [organizationId, JSON.stringify(currentSec)]
          )
        }

        if (opts?.markEnrolled) {
          await client.query(
            `
              UPDATE core_users
              SET mfa_enrolled = TRUE,
                  updated_at = NOW()
              WHERE id = $1
            `,
            [userId]
          )
        }
      })
      return
    }

    const db = readDb()
    let wsIdx = db.workspaceSettings.findIndex((s) => s.organizationId === organizationId && !s.deletedAt)
    if (wsIdx === -1) {
      db.workspaceSettings.push({
        id: crypto.randomUUID(),
        organizationId,
        generalSettings: {},
        organizationSettings: {},
        localeSettings: {},
        securitySettings: {},
        appearanceSettings: {},
        notificationSettings: {},
        planSettings: {},
        marginAlertSettings: {},
        defaultNewUserRole: 'Operaciones',
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
      wsIdx = db.workspaceSettings.length - 1
    }
    const sec = { ...db.workspaceSettings[wsIdx].securitySettings }
    const map = {
      ...((sec._mfaCredentials as Record<string, StoredMfaCredential> | undefined) || {}),
    }
    map[userId] = {
      ...(map[userId] || { encryptedSecret: '', recoveryHashes: [] }),
      ...credentialPatch,
    }
    sec._mfaCredentials = map
    if (opts?.markEnrolled) {
      sec.twoFactorEnabled = true
      sec.requireMfaForAdmins = true
    }
    db.workspaceSettings[wsIdx] = {
      ...db.workspaceSettings[wsIdx],
      securitySettings: sec,
      updatedAt: now,
    }

    if (opts?.markEnrolled) {
      const uIdx = db.users.findIndex((u) => u.id === userId)
      if (uIdx !== -1) {
        db.users[uIdx] = { ...db.users[uIdx], mfaEnrolled: true, updatedAt: now }
      }
    }
    persistDb(db)
  }

  async saveInstallLocalization(
    organizationId: string,
    input: {
      mainCountry: string
      reportingCurrency: string
      language: string
      timezone: string
      dateFormat: string
      numberFormat: string
      firstDayOfWeek: string
    }
  ): Promise<void> {
    const now = new Date().toISOString()
    const generalPatch = {
      mainCountry: input.mainCountry,
      reportingCurrency: input.reportingCurrency,
    }
    const localePatch = {
      language: input.language,
      countryCode: input.mainCountry,
      timezone: input.timezone,
      dateFormat: input.dateFormat,
      numberFormat: input.numberFormat,
      firstDayOfWeek: input.firstDayOfWeek,
    }

    if (isPostgresEnabled()) {
      await withPgTransaction(organizationId, async (client) => {
        const wsCheck = await client.query<{ general_settings: Record<string, unknown> | null }>(
          `
            SELECT general_settings
            FROM cfg_workspace_settings
            WHERE organization_id = $1 AND deleted_at IS NULL
            LIMIT 1
            FOR UPDATE
          `,
          [organizationId]
        )
        if (wsCheck.rows[0]?.general_settings?.setupCompleted === true) {
          throw new AppError(
            409,
            'INVALID_STATE_TRANSITION',
            'La constitución inicial de la empresa ya fue completada.'
          )
        }

        await client.query(
          `
            UPDATE core_organizations
            SET reporting_currency = $2,
                updated_at = NOW()
            WHERE id = $1
          `,
          [organizationId, input.reportingCurrency]
        )

        await client.query(
          `
            UPDATE cfg_workspace_settings
            SET general_settings = COALESCE(general_settings, '{}'::jsonb) || $2::jsonb,
                locale_settings = COALESCE(locale_settings, '{}'::jsonb) || $3::jsonb,
                updated_at = NOW()
            WHERE organization_id = $1
          `,
          [organizationId, JSON.stringify(generalPatch), JSON.stringify(localePatch)]
        )
      })
      return
    }

    const db = readDb()
    const orgIdx = db.organizations.findIndex((o) => o.id === organizationId)
    if (orgIdx !== -1) {
      db.organizations[orgIdx] = {
        ...db.organizations[orgIdx],
        reportingCurrency: input.reportingCurrency,
        updatedAt: now,
      }
    }
    const wsIdx = db.workspaceSettings.findIndex((s) => s.organizationId === organizationId && !s.deletedAt)
    if (wsIdx !== -1) {
      const ws = db.workspaceSettings[wsIdx]
      if (ws.generalSettings?.setupCompleted === true) {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          'La constitución inicial de la empresa ya fue completada.'
        )
      }
      db.workspaceSettings[wsIdx] = {
        ...ws,
        generalSettings: { ...ws.generalSettings, ...generalPatch },
        localeSettings: { ...ws.localeSettings, ...localePatch },
        updatedAt: now,
      }
    }
    persistDb(db)
  }

  async completeCompanyInstallation(
    organizationId: string,
    input: {
      workspaceName: string
      slug: string
      description: string
      mainCountry: string
      reportingCurrency: string
      primaryEmail: string
      phone: string
      website: string
      legalName: string
      rfc: string
      taxRegime: string
      legalRep: string
      fiscalStreet: string
      fiscalColony: string
      fiscalZip: string
      fiscalCity: string
      fiscalState: string
      fiscalCountry: string
      logoDataUrl?: string
      logoFileName?: string
      language: string
      timezone: string
      dateFormat: string
      numberFormat: string
      firstDayOfWeek: string
    }
  ): Promise<CoreOrganizationRecord> {
    const now = new Date().toISOString()
    const baseSlug =
      input.slug
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '') || `empresa-${organizationId.slice(0, 8)}`

    const generalSettings = {
      setupCompleted: true,
      workspaceName: input.workspaceName,
      companyDisplayName: input.workspaceName,
      slug: baseSlug,
      description: input.description,
      mainCountry: input.mainCountry,
      reportingCurrency: input.reportingCurrency,
      primaryEmail: input.primaryEmail,
      supportEmail: input.primaryEmail,
      phone: input.phone,
      website: input.website,
      avatarColor: '#456a61',
    }

    const organizationSettings = {
      legalName: input.legalName,
      tradeName: input.workspaceName,
      rfc: input.rfc,
      taxId: input.rfc,
      taxRegime: input.taxRegime,
      fiscalRegime: input.taxRegime,
      legalRep: input.legalRep,
      fiscalStreet: input.fiscalStreet,
      fiscalColony: input.fiscalColony,
      fiscalZip: input.fiscalZip,
      fiscalCity: input.fiscalCity,
      fiscalState: input.fiscalState,
      fiscalCountry: input.fiscalCountry,
      country: input.fiscalCountry,
      currency: input.reportingCurrency,
      timezone: input.timezone,
      certificateStatus: 'none',
      logoDataUrl: input.logoDataUrl || '',
      logoFileName: input.logoFileName || '',
      branches: [
        {
          id: `branch-matriz-${organizationId.slice(0, 6)}`,
          name: `Matriz ${input.fiscalCity || input.workspaceName}`.trim(),
          type: 'Oficina Central / Matriz',
          city: input.fiscalCity,
          address: [input.fiscalStreet, input.fiscalColony, input.fiscalZip].filter(Boolean).join(', '),
          isMain: true,
        },
      ],
    }

    const localeSettings = {
      language: input.language,
      countryCode: input.mainCountry,
      timezone: input.timezone,
      dateFormat: input.dateFormat,
      numberFormat: input.numberFormat,
      firstDayOfWeek: input.firstDayOfWeek,
    }

    if (isPostgresEnabled()) {
      return withPgTransaction(organizationId, async (client) => {
        const wsLock = await client.query<{ general_settings: Record<string, unknown> | null }>(
          `
            SELECT general_settings
            FROM cfg_workspace_settings
            WHERE organization_id = $1 AND deleted_at IS NULL
            LIMIT 1
            FOR UPDATE
          `,
          [organizationId]
        )
        if (wsLock.rows[0]?.general_settings?.setupCompleted === true) {
          throw new AppError(
            409,
            'INVALID_STATE_TRANSITION',
            'La empresa ya fue constituida anteriormente. Esta ruta quedó bloqueada.'
          )
        }

        const slugCheck = await client.query<{ id: string }>(
          `SELECT id FROM core_organizations WHERE slug = $1 AND id <> $2 LIMIT 1`,
          [baseSlug, organizationId]
        )
        const finalSlug =
          slugCheck.rows.length > 0 ? `${baseSlug}-${organizationId.slice(0, 4)}` : baseSlug
        generalSettings.slug = finalSlug

        const orgRes = await client.query<OrganizationRow>(
          `
            UPDATE core_organizations
            SET slug = $2,
                name = $3,
                reporting_currency = $4,
                updated_at = NOW()
            WHERE id = $1
            RETURNING id, slug, name, status, plan_tier, reporting_currency,
                      external_id, external_source, external_synced_at, created_at, updated_at
          `,
          [organizationId, finalSlug, input.legalName, input.reportingCurrency]
        )

        await client.query(
          `
            UPDATE cfg_workspace_settings
            SET general_settings = COALESCE(general_settings, '{}'::jsonb) || $2::jsonb,
                organization_settings = COALESCE(organization_settings, '{}'::jsonb) || $3::jsonb,
                locale_settings = COALESCE(locale_settings, '{}'::jsonb) || $4::jsonb,
                security_settings = COALESCE(security_settings, '{}'::jsonb) || '{"twoFactorEnabled":true,"requireMfaForAdmins":true}'::jsonb,
                updated_at = NOW()
            WHERE organization_id = $1
          `,
          [
            organizationId,
            JSON.stringify(generalSettings),
            JSON.stringify(organizationSettings),
            JSON.stringify(localeSettings),
          ]
        )

        await client.query(
          `
            UPDATE admin_subsidiaries
            SET is_headquarters = FALSE,
                updated_at = NOW()
            WHERE organization_id = $1
              AND UPPER(code) <> 'MATRIZ'
              AND is_headquarters = TRUE
              AND deleted_at IS NULL
          `,
          [organizationId]
        )

        await client.query(
          `
            INSERT INTO admin_subsidiaries (
              organization_id, code, legal_name, trade_name, tax_id, country, currency, status, is_headquarters
            )
            VALUES ($1, 'MATRIZ', $2, $3, $4, $5, $6, 'Activa', TRUE)
            ON CONFLICT (organization_id, code) DO UPDATE
              SET legal_name = EXCLUDED.legal_name,
                  trade_name = EXCLUDED.trade_name,
                  tax_id = EXCLUDED.tax_id,
                  country = EXCLUDED.country,
                  currency = EXCLUDED.currency,
                  status = 'Activa',
                  is_headquarters = TRUE,
                  updated_at = NOW()
          `,
          [
            organizationId,
            input.legalName,
            input.workspaceName,
            input.rfc,
            input.fiscalCountry,
            input.reportingCurrency,
          ]
        )

        return mapOrganizationRow(orgRes.rows[0])
      })
    }

    const db = readDb()
    const wsIdx = db.workspaceSettings.findIndex((s) => s.organizationId === organizationId && !s.deletedAt)
    if (wsIdx !== -1 && db.workspaceSettings[wsIdx].generalSettings?.setupCompleted === true) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'La empresa ya fue constituida anteriormente. Esta ruta quedó bloqueada.'
      )
    }

    const slugConflict = db.organizations.some((o) => o.slug === baseSlug && o.id !== organizationId)
    const finalSlug = slugConflict ? `${baseSlug}-${organizationId.slice(0, 4)}` : baseSlug
    generalSettings.slug = finalSlug

    const orgIdx = db.organizations.findIndex((o) => o.id === organizationId)
    if (orgIdx !== -1) {
      db.organizations[orgIdx] = {
        ...db.organizations[orgIdx],
        slug: finalSlug,
        name: input.legalName,
        reportingCurrency: input.reportingCurrency,
        updatedAt: now,
      }
    }

    if (wsIdx !== -1) {
      const ws = db.workspaceSettings[wsIdx]
      db.workspaceSettings[wsIdx] = {
        ...ws,
        generalSettings: { ...ws.generalSettings, ...generalSettings },
        organizationSettings: { ...ws.organizationSettings, ...organizationSettings },
        localeSettings: { ...ws.localeSettings, ...localeSettings },
        securitySettings: {
          ...ws.securitySettings,
          twoFactorEnabled: true,
          requireMfaForAdmins: true,
        },
        updatedAt: now,
      }
    }

    db.subsidiaries = db.subsidiaries.map((s) =>
      s.organizationId === organizationId &&
      !s.deletedAt &&
      s.code.trim().toUpperCase() !== 'MATRIZ' &&
      s.isHeadquarters
        ? { ...s, isHeadquarters: false, updatedAt: now }
        : s
    )

    const subIdx = db.subsidiaries.findIndex(
      (s) => s.organizationId === organizationId && s.code.trim().toUpperCase() === 'MATRIZ' && !s.deletedAt
    )
    if (subIdx === -1) {
      db.subsidiaries.push({
        id: crypto.randomUUID(),
        organizationId,
        code: 'MATRIZ',
        legalName: input.legalName,
        tradeName: input.workspaceName,
        taxId: input.rfc,
        country: input.fiscalCountry,
        currency: input.reportingCurrency,
        status: 'Activa',
        isHeadquarters: true,
        parentSubsidiaryId: null,
        linkedDepartmentIds: [],
        linkedLocationIds: [],
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
    } else {
      db.subsidiaries[subIdx] = {
        ...db.subsidiaries[subIdx],
        legalName: input.legalName,
        tradeName: input.workspaceName,
        taxId: input.rfc,
        country: input.fiscalCountry,
        currency: input.reportingCurrency,
        status: 'Activa',
        isHeadquarters: true,
        parentSubsidiaryId: null,
        updatedAt: now,
      }
    }

    persistDb(db)
    return db.organizations[orgIdx]
  }

  async getOrganizationsSetupMap(orgIds: string[]): Promise<Record<string, boolean>> {
    const out: Record<string, boolean> = {}
    for (const id of orgIds) out[id] = false
    if (orgIds.length === 0) return out

    if (isPostgresEnabled()) {
      const res = await queryPg<{
        organization_id: string
        general_settings: Record<string, unknown> | null
      }>(
        `
          SELECT organization_id, general_settings
          FROM cfg_workspace_settings
          WHERE organization_id = ANY($1::uuid[]) AND deleted_at IS NULL
        `,
        [orgIds]
      )
      for (const row of res.rows) {
        if (row.general_settings && row.general_settings.setupCompleted === true) {
          out[row.organization_id] = true
        }
      }
      return out
    }

    const db = readDb()
    for (const ws of db.workspaceSettings) {
      if (orgIds.includes(ws.organizationId) && !ws.deletedAt) {
        if (ws.generalSettings?.setupCompleted === true) {
          out[ws.organizationId] = true
        }
      }
    }
    return out
  }

  async updateUserPasswordHash(
    userId: string,
    passwordHash: string,
    opts?: { preservePasswordChangedAt?: boolean }
  ): Promise<void> {
    const updateChangedAt = !opts?.preservePasswordChangedAt
    if (isPostgresEnabled()) {
      const hasPwCol = await hasUserPasswordChangedAtColumn()
      if (hasPwCol) {
        await queryPg(
          updateChangedAt
            ? `
                UPDATE core_users
                SET password_hash = $2,
                    password_changed_at = NOW(),
                    updated_at = NOW()
                WHERE id = $1
              `
            : `
                UPDATE core_users
                SET password_hash = $2,
                    updated_at = NOW()
                WHERE id = $1
              `,
          [userId, passwordHash]
        )
        return
      }

      await queryPg(
        updateChangedAt
          ? `UPDATE core_users SET password_hash = $2, updated_at = NOW() WHERE id = $1`
          : `UPDATE core_users SET password_hash = $2 WHERE id = $1`,
        [userId, passwordHash]
      )
      if (updateChangedAt) {
        const memRes = await queryPg<{ organization_id: string }>(
          `
            SELECT organization_id
            FROM core_organization_memberships
            WHERE user_id = $1 AND status = 'active' AND deleted_at IS NULL
          `,
          [userId]
        )
        await writeFallbackPasswordChangedAt(
          userId,
          memRes.rows.map((r) => r.organization_id)
        )
      }
      return
    }

    const db = readDb()
    const idx = db.users.findIndex((u) => u.id === userId)
    if (idx !== -1) {
      const now = new Date().toISOString()
      db.users[idx] = {
        ...db.users[idx],
        passwordHash,
        ...(updateChangedAt ? { passwordChangedAt: now } : {}),
        updatedAt: now,
      }
      persistDb(db)
    }
  }

  async isPasswordExpiryEnforcedForUser(organizationIds: string[]): Promise<boolean> {
    const ids = Array.from(new Set(organizationIds.filter(Boolean)))
    if (ids.length === 0) return false

    if (isPostgresEnabled()) {
      const res = await queryPg<{ security_settings: Record<string, unknown> | null }>(
        `
          SELECT security_settings
          FROM cfg_workspace_settings
          WHERE organization_id = ANY($1::uuid[]) AND deleted_at IS NULL
        `,
        [ids]
      )
      return res.rows.some((row) => row.security_settings?.enforcePasswordExpiry === true)
    }

    const db = readDb()
    return db.workspaceSettings.some(
      (ws) =>
        !ws.deletedAt &&
        ids.includes(ws.organizationId) &&
        ws.securitySettings?.enforcePasswordExpiry === true
    )
  }

  async createExternalApiKey(params: {
    organizationId: string
    name: string
    externalSystem: string
    description?: string
    roleId: string
    environment: 'production' | 'sandbox'
    status?: 'active' | 'paused' | 'revoked'
    webhookCallbackUrl?: string
    ipAllowlist?: string
    rateLimitPerMin: number
    externalId?: string | null
  }): Promise<{ record: ExternalApiKeyRecord; plainSecret: string }> {
    const prefixTag = params.environment === 'production' ? 'live' : 'sbx'
    const token = crypto.randomBytes(20).toString('hex')
    const plainSecret = `nexus_${prefixTag}_${token}`
    const keyPrefix = plainSecret.slice(0, 16)
    const keyHash = hashSecretSha256(plainSecret)
    const normSys = params.externalSystem.trim().toLowerCase()
    const description = params.description?.trim() || ''
    const status = params.status || 'active'
    const webhookCallbackUrl = params.webhookCallbackUrl?.trim() || ''
    const ipAllowlist = params.ipAllowlist?.trim() || ''
    const externalId = params.externalId?.trim() || null
    const externalSyncedAt = externalId ? new Date().toISOString() : null

    if (isPostgresEnabled()) {
      const id = crypto.randomUUID()
      const res = await queryPg<ApiKeyRow>(
        `
          INSERT INTO cfg_external_integrations (
            id, organization_id, name, system_type, description, environment, status,
            role_id, api_key_prefix, api_key_hash, webhook_callback_url, ip_allowlist,
            rate_limit_per_min, permissions, recent_logs,
            external_id, external_source, external_synced_at
          )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            $8, $9, $10, $11, $12,
            $13, '[]'::jsonb, '[]'::jsonb,
            $14, $15, $16
          )
          RETURNING id, organization_id, name, system_type, description, environment, role_id,
                    api_key_prefix, api_key_hash, status, webhook_callback_url, ip_allowlist,
                    rate_limit_per_min, requests_count, last_used_at, recent_logs,
                    external_id, external_source, external_synced_at, created_at, updated_at
        `,
        [
          id,
          params.organizationId,
          params.name.trim(),
          normSys,
          description,
          params.environment,
          status,
          params.roleId,
          keyPrefix,
          keyHash,
          webhookCallbackUrl,
          ipAllowlist,
          params.rateLimitPerMin,
          externalId,
          externalId ? normSys : null,
          externalSyncedAt,
        ]
      )
      return { record: mapApiKeyRow(res.rows[0]), plainSecret }
    }

    const db = readDb()
    const now = new Date().toISOString()
    const record: ExternalApiKeyRecord = {
      id: `ext_${crypto.randomUUID()}`,
      organizationId: params.organizationId,
      name: params.name.trim(),
      externalSystem: normSys,
      description,
      environment: params.environment,
      roleId: params.roleId,
      keyPrefix,
      keyHash,
      status,
      webhookCallbackUrl,
      ipAllowlist,
      rateLimitPerMin: params.rateLimitPerMin,
      requestsCount: 0,
      lastUsedAt: null,
      recentLogs: [],
      externalId,
      externalSource: externalId ? normSys : null,
      externalSyncedAt,
      createdAt: now,
      updatedAt: now,
    }
    db.apiKeys.push(record)
    persistDb(db)
    return { record, plainSecret }
  }

  async registerRefreshToken(params: {
    id: string
    familyId: string
    userId: string
    rawToken: string
    expiresAt: string
  }): Promise<void> {
    const now = new Date().toISOString()
    const record: RefreshTokenRecord = {
      id: params.id,
      familyId: params.familyId,
      userId: params.userId,
      tokenHash: hashSecretSha256(params.rawToken),
      expiresAt: params.expiresAt,
      revokedAt: null,
      replacedByTokenId: null,
      createdAt: now,
    }

    pruneExpiredRefreshTokens()
    refreshTokenRegistry.set(record.id, record)

    if (!isPostgresEnabled()) {
      const db = readDb()
      const current = Array.isArray(db.refreshTokens) ? db.refreshTokens : []
      const nowMs = Date.now()
      db.refreshTokens = [
        ...current.filter((item) => {
          const expMs = Date.parse(item.expiresAt)
          return !Number.isFinite(expMs) || expMs >= nowMs
        }),
        record,
      ].slice(-1000)
      persistDb(db)
    }
  }

  async rotateRefreshToken(params: {
    currentTokenId: string
    familyId: string
    userId: string
    currentRawToken: string
    nextTokenId: string
    nextRawToken: string
    nextExpiresAt: string
  }): Promise<{ ok: true } | { ok: false; reason: 'revoked' | 'reused' | 'mismatch' | 'not_found' }> {
    if (revokedTokenFamilies.has(params.familyId)) {
      return { ok: false, reason: 'revoked' }
    }

    const currentHash = hashSecretSha256(params.currentRawToken)
    const now = new Date().toISOString()

    let existing = refreshTokenRegistry.get(params.currentTokenId)
    if (!existing && !isPostgresEnabled()) {
      const db = readDb()
      existing = (db.refreshTokens || []).find((item) => item.id === params.currentTokenId)
      if (existing) {
        refreshTokenRegistry.set(existing.id, existing)
      }
    }

    if (existing) {
      if (existing.revokedAt) {
        return { ok: false, reason: 'revoked' }
      }
      if (existing.replacedByTokenId) {
        await this.revokeRefreshTokenFamily(params.familyId)
        return { ok: false, reason: 'reused' }
      }
      if (existing.tokenHash !== currentHash || existing.userId !== params.userId) {
        return { ok: false, reason: 'mismatch' }
      }
      existing.replacedByTokenId = params.nextTokenId
      refreshTokenRegistry.set(existing.id, existing)

      if (!isPostgresEnabled()) {
        const db = readDb()
        const list = Array.isArray(db.refreshTokens) ? db.refreshTokens : []
        db.refreshTokens = list.map((item) =>
          item.id === existing!.id ? { ...item, replacedByTokenId: params.nextTokenId } : item
        )
        persistDb(db)
      }
    } else if (!isPostgresEnabled()) {
      const db = readDb()
      if ((db.refreshTokens || []).length > 0) {
        return { ok: false, reason: 'not_found' }
      }
    } else {
      // Mark the pre-restart token as consumed/rotated so replaying it triggers reuse detection
      refreshTokenRegistry.set(params.currentTokenId, {
        id: params.currentTokenId,
        familyId: params.familyId,
        userId: params.userId,
        tokenHash: currentHash,
        expiresAt: params.nextExpiresAt,
        revokedAt: null,
        replacedByTokenId: params.nextTokenId,
        createdAt: now,
      })
    }

    await this.registerRefreshToken({
      id: params.nextTokenId,
      familyId: params.familyId,
      userId: params.userId,
      rawToken: params.nextRawToken,
      expiresAt: params.nextExpiresAt,
    })

    if (existing && !existing.createdAt) {
      existing.createdAt = now
    }

    return { ok: true }
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    if (!familyId) return
    revokedTokenFamilies.add(familyId)
    const now = new Date().toISOString()

    for (const [id, rec] of refreshTokenRegistry.entries()) {
      if (rec.familyId === familyId && !rec.revokedAt) {
        refreshTokenRegistry.set(id, { ...rec, revokedAt: now })
      }
    }

    if (!isPostgresEnabled()) {
      const db = readDb()
      if (Array.isArray(db.refreshTokens) && db.refreshTokens.length > 0) {
        db.refreshTokens = db.refreshTokens.map((item) =>
          item.familyId === familyId && !item.revokedAt ? { ...item, revokedAt: now } : item
        )
        persistDb(db)
      }
    }
  }

  async revokeAllRefreshTokensForUser(userId: string): Promise<void> {
    if (!userId) return
    const now = new Date().toISOString()

    for (const [id, rec] of refreshTokenRegistry.entries()) {
      if (rec.userId === userId) {
        revokedTokenFamilies.add(rec.familyId)
        if (!rec.revokedAt) {
          refreshTokenRegistry.set(id, { ...rec, revokedAt: now })
        }
      }
    }

    if (!isPostgresEnabled()) {
      const db = readDb()
      if (Array.isArray(db.refreshTokens) && db.refreshTokens.length > 0) {
        let changed = false
        db.refreshTokens = db.refreshTokens.map((item) => {
          if (item.userId === userId && !item.revokedAt) {
            changed = true
            revokedTokenFamilies.add(item.familyId)
            return { ...item, revokedAt: now }
          }
          return item
        })
        if (changed) {
          persistDb(db)
        }
      }
    }
  }

  private async hasPasswordResetTable(): Promise<boolean> {
    if (!isPostgresEnabled()) return false
    try {
      const res = await queryPg<{ exists: boolean }>(
        `SELECT to_regclass('public.core_password_reset_tokens') IS NOT NULL AS exists`
      )
      return Boolean(res.rows[0]?.exists)
    } catch {
      return false
    }
  }

  async createPasswordResetChallenge(params: {
    userId: string
    codeHash: string
    expiresAt: string
    maxAttempts?: number
    organizationId?: string
  }): Promise<PasswordResetTokenRecord> {
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    const maxAttempts = params.maxAttempts ?? 5

    if (isPostgresEnabled()) {
      if (await this.hasPasswordResetTable()) {
        return withPgTransaction(null, async (client) => {
          await client.query(
            `
              UPDATE core_password_reset_tokens
              SET used_at = NOW()
              WHERE user_id = $1 AND used_at IS NULL
            `,
            [params.userId]
          )

          const res = await client.query<{
            id: string
            user_id: string
            code_hash: string
            attempts: number
            max_attempts: number
            expires_at: Date | string
            used_at: Date | string | null
            created_at: Date | string
          }>(
            `
              INSERT INTO core_password_reset_tokens (
                id, user_id, code_hash, attempts, max_attempts, expires_at
              )
              VALUES ($1, $2, $3, 0, $4, $5::timestamptz)
              RETURNING id, user_id, code_hash, attempts, max_attempts, expires_at, used_at, created_at
            `,
            [id, params.userId, params.codeHash, maxAttempts, params.expiresAt]
          )

          const row = res.rows[0]
          return {
            id: row.id,
            userId: row.user_id,
            codeHash: row.code_hash,
            attempts: Number(row.attempts) || 0,
            maxAttempts: Number(row.max_attempts) || maxAttempts,
            expiresAt: toIsoString(row.expires_at),
            usedAt: toNullableIsoString(row.used_at),
            createdAt: toIsoString(row.created_at),
          }
        })
      }

      // CRUD-only Postgres role fallback: store hashed token inside cfg_workspace_settings.security_settings._passwordResetTokens
      const targetOrgId = params.organizationId || DEFAULT_ORG_ID
      const record: PasswordResetTokenRecord = {
        id,
        userId: params.userId,
        codeHash: params.codeHash,
        attempts: 0,
        maxAttempts,
        expiresAt: params.expiresAt,
        usedAt: null,
        createdAt: now,
      }
      return withPgTransaction(targetOrgId, async (client) => {
        const res = await client.query<{ security_settings: Record<string, unknown> | null }>(
          `
            SELECT security_settings
            FROM cfg_workspace_settings
            WHERE organization_id = $1 AND deleted_at IS NULL
            LIMIT 1
            FOR UPDATE
          `,
          [targetOrgId]
        )
        const sec =
          res.rows[0]?.security_settings && typeof res.rows[0].security_settings === 'object'
            ? { ...res.rows[0].security_settings }
            : {}
        const map =
          sec._passwordResetTokens && typeof sec._passwordResetTokens === 'object'
            ? { ...(sec._passwordResetTokens as Record<string, PasswordResetTokenRecord>) }
            : {}
        map[params.userId] = record
        sec._passwordResetTokens = map

        if (res.rows.length > 0) {
          await client.query(
            `
              UPDATE cfg_workspace_settings
              SET security_settings = $2::jsonb,
                  updated_at = NOW()
              WHERE organization_id = $1
            `,
            [targetOrgId, JSON.stringify(sec)]
          )
        } else {
          await client.query(
            `
              INSERT INTO cfg_workspace_settings (organization_id, security_settings)
              VALUES ($1, $2::jsonb)
            `,
            [targetOrgId, JSON.stringify(sec)]
          )
        }
        return record
      })
    }

    const db = readDb()
    const nowMs = Date.now()
    const record: PasswordResetTokenRecord = {
      id,
      userId: params.userId,
      codeHash: params.codeHash,
      attempts: 0,
      maxAttempts,
      expiresAt: params.expiresAt,
      usedAt: null,
      createdAt: now,
    }
    const existing = Array.isArray(db.passwordResetTokens) ? db.passwordResetTokens : []
    db.passwordResetTokens = [
      ...existing
        .filter((item) => {
          const expMs = Date.parse(item.expiresAt)
          return !Number.isFinite(expMs) || expMs >= nowMs - 24 * 60 * 60 * 1000
        })
        .map((item) =>
          item.userId === params.userId && !item.usedAt ? { ...item, usedAt: now } : item
        ),
      record,
    ].slice(-300)
    persistDb(db)
    return record
  }

  async consumeOrIncrementPasswordResetChallenge(params: {
    userId: string
    submittedCodeHash: string
    newPasswordHash: string
    organizationIds?: string[]
  }): Promise<
    | { ok: true }
    | { ok: false; reason: 'expired_or_missing' }
    | { ok: false; reason: 'invalid_code'; attemptsRemaining: number }
  > {
    if (isPostgresEnabled()) {
      if (await this.hasPasswordResetTable()) {
        const outcome = await withPgTransaction<
          | { ok: true }
          | { ok: false; reason: 'expired_or_missing' }
          | { ok: false; reason: 'invalid_code'; attemptsRemaining: number }
        >(null, async (client) => {
          const res = await client.query<{
            id: string
            code_hash: string
            attempts: number
            max_attempts: number
            expires_at: Date | string
            used_at: Date | string | null
          }>(
            `
              SELECT id, code_hash, attempts, max_attempts, expires_at, used_at
              FROM core_password_reset_tokens
              WHERE user_id = $1 AND used_at IS NULL
              ORDER BY created_at DESC
              LIMIT 1
              FOR UPDATE
            `,
            [params.userId]
          )

          const row = res.rows[0]
          if (!row || row.used_at) {
            return { ok: false, reason: 'expired_or_missing' }
          }

          const expMs = new Date(row.expires_at).getTime()
          if (!Number.isFinite(expMs) || expMs <= Date.now() || row.attempts >= row.max_attempts) {
            await client.query(
              `UPDATE core_password_reset_tokens SET used_at = NOW() WHERE id = $1`,
              [row.id]
            )
            return { ok: false, reason: 'expired_or_missing' }
          }

          const expectedBuf = Buffer.from(row.code_hash, 'utf8')
          const submittedBuf = Buffer.from(params.submittedCodeHash, 'utf8')
          const matches =
            expectedBuf.length === submittedBuf.length &&
            crypto.timingSafeEqual(expectedBuf, submittedBuf)

          if (!matches) {
            const nextAttempts = Number(row.attempts) + 1
            const exhausted = nextAttempts >= Number(row.max_attempts)
            await client.query(
              `
                UPDATE core_password_reset_tokens
                SET attempts = $2,
                    used_at = CASE WHEN $3 THEN NOW() ELSE NULL END
                WHERE id = $1
              `,
              [row.id, nextAttempts, exhausted]
            )
            return {
              ok: false,
              reason: 'invalid_code',
              attemptsRemaining: Math.max(0, Number(row.max_attempts) - nextAttempts),
            }
          }

          await client.query(
            `UPDATE core_password_reset_tokens SET used_at = NOW() WHERE id = $1`,
            [row.id]
          )
          if (params.newPasswordHash) {
            const hasPwCol = await hasUserPasswordChangedAtColumn()
            await client.query(
              hasPwCol
                ? `
                    UPDATE core_users
                    SET password_hash = $2,
                        password_changed_at = NOW(),
                        updated_at = NOW()
                    WHERE id = $1
                  `
                : `
                    UPDATE core_users
                    SET password_hash = $2,
                        updated_at = NOW()
                    WHERE id = $1
                  `,
              [params.userId, params.newPasswordHash]
            )
            if (!hasPwCol) {
              await writeFallbackPasswordChangedAt(params.userId, params.organizationIds || [])
            }
          }
          return { ok: true }
        })

        if (outcome.ok) {
          await this.revokeAllRefreshTokensForUser(params.userId)
        }
        return outcome
      }

      // CRUD-only Postgres fallback via cfg_workspace_settings.security_settings._passwordResetTokens
      const hasPwCol = await hasUserPasswordChangedAtColumn()
      const candidateOrgIds = Array.from(
        new Set([...(params.organizationIds || []), DEFAULT_ORG_ID].filter(Boolean))
      )
      for (const orgId of candidateOrgIds) {
        const outcome = await withPgTransaction<
          | { ok: true }
          | { ok: false; reason: 'expired_or_missing' }
          | { ok: false; reason: 'invalid_code'; attemptsRemaining: number }
          | null
        >(orgId, async (client) => {
          const res = await client.query<{ security_settings: Record<string, unknown> | null }>(
            `
              SELECT security_settings
              FROM cfg_workspace_settings
              WHERE organization_id = $1 AND deleted_at IS NULL
              LIMIT 1
              FOR UPDATE
            `,
            [orgId]
          )
          const sec =
            res.rows[0]?.security_settings && typeof res.rows[0].security_settings === 'object'
              ? { ...res.rows[0].security_settings }
              : null
          if (!sec || !sec._passwordResetTokens || typeof sec._passwordResetTokens !== 'object') {
            return null
          }
          const map = { ...(sec._passwordResetTokens as Record<string, PasswordResetTokenRecord>) }
          const current = map[params.userId]
          if (!current || current.usedAt) {
            return null
          }

          const now = new Date().toISOString()
          const expMs = Date.parse(current.expiresAt)
          if (!Number.isFinite(expMs) || expMs <= Date.now() || current.attempts >= current.maxAttempts) {
            map[params.userId] = { ...current, usedAt: now }
            sec._passwordResetTokens = map
            await client.query(
              `UPDATE cfg_workspace_settings SET security_settings = $2::jsonb, updated_at = NOW() WHERE organization_id = $1`,
              [orgId, JSON.stringify(sec)]
            )
            return { ok: false, reason: 'expired_or_missing' }
          }

          const expectedBuf = Buffer.from(current.codeHash, 'utf8')
          const submittedBuf = Buffer.from(params.submittedCodeHash, 'utf8')
          const matches =
            expectedBuf.length === submittedBuf.length &&
            crypto.timingSafeEqual(expectedBuf, submittedBuf)

          if (!matches) {
            const nextAttempts = current.attempts + 1
            const exhausted = nextAttempts >= current.maxAttempts
            map[params.userId] = {
              ...current,
              attempts: nextAttempts,
              usedAt: exhausted ? now : null,
            }
            sec._passwordResetTokens = map
            await client.query(
              `UPDATE cfg_workspace_settings SET security_settings = $2::jsonb, updated_at = NOW() WHERE organization_id = $1`,
              [orgId, JSON.stringify(sec)]
            )
            return {
              ok: false,
              reason: 'invalid_code',
              attemptsRemaining: Math.max(0, current.maxAttempts - nextAttempts),
            }
          }

          map[params.userId] = { ...current, usedAt: now }
          sec._passwordResetTokens = map
          if (params.newPasswordHash && !hasPwCol) {
            const pwMap =
              sec._passwordChangedAt && typeof sec._passwordChangedAt === 'object'
                ? { ...(sec._passwordChangedAt as Record<string, string>) }
                : {}
            pwMap[params.userId] = now
            sec._passwordChangedAt = pwMap
          }
          await client.query(
            `UPDATE cfg_workspace_settings SET security_settings = $2::jsonb, updated_at = NOW() WHERE organization_id = $1`,
            [orgId, JSON.stringify(sec)]
          )
          if (params.newPasswordHash) {
            await client.query(
              hasPwCol
                ? `UPDATE core_users SET password_hash = $2, password_changed_at = NOW(), updated_at = NOW() WHERE id = $1`
                : `UPDATE core_users SET password_hash = $2, updated_at = NOW() WHERE id = $1`,
              [params.userId, params.newPasswordHash]
            )
          }
          return { ok: true }
        })

        if (outcome !== null) {
          if (outcome.ok) {
            await this.revokeAllRefreshTokensForUser(params.userId)
          }
          return outcome
        }
      }
      return { ok: false, reason: 'expired_or_missing' }
    }

    const db = readDb()
    const tokens = Array.isArray(db.passwordResetTokens) ? db.passwordResetTokens : []
    let targetIdx = -1
    for (let i = tokens.length - 1; i >= 0; i -= 1) {
      if (tokens[i].userId === params.userId && !tokens[i].usedAt) {
        targetIdx = i
        break
      }
    }

    if (targetIdx === -1) {
      return { ok: false, reason: 'expired_or_missing' }
    }

    const now = new Date().toISOString()
    const current = tokens[targetIdx]
    const expMs = Date.parse(current.expiresAt)
    if (!Number.isFinite(expMs) || expMs <= Date.now() || current.attempts >= current.maxAttempts) {
      tokens[targetIdx] = { ...current, usedAt: now }
      db.passwordResetTokens = tokens
      persistDb(db)
      return { ok: false, reason: 'expired_or_missing' }
    }

    const expectedBuf = Buffer.from(current.codeHash, 'utf8')
    const submittedBuf = Buffer.from(params.submittedCodeHash, 'utf8')
    const matches =
      expectedBuf.length === submittedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, submittedBuf)

    if (!matches) {
      const nextAttempts = current.attempts + 1
      const exhausted = nextAttempts >= current.maxAttempts
      tokens[targetIdx] = {
        ...current,
        attempts: nextAttempts,
        usedAt: exhausted ? now : null,
      }
      db.passwordResetTokens = tokens
      persistDb(db)
      return {
        ok: false,
        reason: 'invalid_code',
        attemptsRemaining: Math.max(0, current.maxAttempts - nextAttempts),
      }
    }

    tokens[targetIdx] = { ...current, usedAt: now }
    db.passwordResetTokens = tokens
    if (params.newPasswordHash) {
      const uIdx = db.users.findIndex((u) => u.id === params.userId)
      if (uIdx !== -1) {
        db.users[uIdx] = {
          ...db.users[uIdx],
          passwordHash: params.newPasswordHash,
          passwordChangedAt: now,
          updatedAt: now,
        }
      }
    }
    persistDb(db)
    await this.revokeAllRefreshTokensForUser(params.userId)
    return { ok: true }
  }

  async resetUserMfaCredentials(
    organizationId: string,
    userId: string,
    opts?: {
      newEncryptedSecret?: string
      recoveryHashes?: string[]
    }
  ): Promise<void> {
    const now = new Date().toISOString()
    const nextCred: StoredMfaCredential = {
      encryptedSecret: opts?.newEncryptedSecret || '',
      totpVerified: false,
      recoveryHashes: opts?.recoveryHashes || [],
      fido2Credentials: [],
      pendingWebAuthnChallenge: null,
      pendingAt: opts?.newEncryptedSecret ? now : undefined,
    }

    if (isPostgresEnabled()) {
      await withPgTransaction(organizationId, async (client) => {
        const res = await client.query<{ security_settings: Record<string, unknown> | null }>(
          `
            SELECT security_settings
            FROM cfg_workspace_settings
            WHERE organization_id = $1 AND deleted_at IS NULL
            LIMIT 1
            FOR UPDATE
          `,
          [organizationId]
        )

        const currentSec =
          res.rows[0]?.security_settings && typeof res.rows[0].security_settings === 'object'
            ? { ...res.rows[0].security_settings }
            : {}
        const currentMap =
          currentSec._mfaCredentials && typeof currentSec._mfaCredentials === 'object'
            ? { ...(currentSec._mfaCredentials as Record<string, StoredMfaCredential>) }
            : {}
        currentMap[userId] = nextCred
        currentSec._mfaCredentials = currentMap

        if (res.rows.length > 0) {
          await client.query(
            `
              UPDATE cfg_workspace_settings
              SET security_settings = $2::jsonb,
                  updated_at = NOW()
              WHERE organization_id = $1
            `,
            [organizationId, JSON.stringify(currentSec)]
          )
        } else {
          await client.query(
            `
              INSERT INTO cfg_workspace_settings (organization_id, security_settings)
              VALUES ($1, $2::jsonb)
            `,
            [organizationId, JSON.stringify(currentSec)]
          )
        }

        await client.query(
          `
            UPDATE core_users
            SET mfa_enrolled = FALSE,
                updated_at = NOW()
            WHERE id = $1
          `,
          [userId]
        )
      })
      await this.revokeAllRefreshTokensForUser(userId)
      return
    }

    const db = readDb()
    const wsIdx = db.workspaceSettings.findIndex((s) => s.organizationId === organizationId && !s.deletedAt)
    if (wsIdx !== -1) {
      const sec = { ...db.workspaceSettings[wsIdx].securitySettings }
      const map = {
        ...((sec._mfaCredentials as Record<string, StoredMfaCredential> | undefined) || {}),
      }
      map[userId] = nextCred
      sec._mfaCredentials = map
      db.workspaceSettings[wsIdx] = {
        ...db.workspaceSettings[wsIdx],
        securitySettings: sec,
        updatedAt: now,
      }
    }
    const uIdx = db.users.findIndex((u) => u.id === userId)
    if (uIdx !== -1) {
      db.users[uIdx] = { ...db.users[uIdx], mfaEnrolled: false, updatedAt: now }
    }
    persistDb(db)
    await this.revokeAllRefreshTokensForUser(userId)
  }

  async getAccountGeneralAdminSummary(organizationId: string): Promise<{
    userId: string | null
    email: string | null
    fullName: string | null
  }> {
    if (isPostgresEnabled()) {
      const wsRes = await queryPg<{ owner_id: string | null }>(
        `
          SELECT security_settings->>'_accountOwnerUserId' AS owner_id
          FROM cfg_workspace_settings
          WHERE organization_id = $1 AND deleted_at IS NULL
          LIMIT 1
        `,
        [organizationId]
      )
      const pinnedOwnerId = wsRes.rows[0]?.owner_id?.trim() || null
      if (pinnedOwnerId) {
        const pinnedRes = await queryPg<{ id: string; email: string; full_name: string }>(
          `
            SELECT u.id, u.email, u.full_name
            FROM core_users u
            JOIN core_organization_memberships m ON m.user_id = u.id
            WHERE m.organization_id = $1
              AND u.id = $2
              AND u.deleted_at IS NULL
              AND u.status = 'active'
              AND m.deleted_at IS NULL
              AND m.status = 'active'
              AND 'Administrador' = ANY(m.role_ids)
            LIMIT 1
          `,
          [organizationId, pinnedOwnerId]
        )
        if (pinnedRes.rows[0]) {
          return {
            userId: pinnedRes.rows[0].id,
            email: pinnedRes.rows[0].email,
            fullName: pinnedRes.rows[0].full_name,
          }
        }
      }

      const fallbackRes = await queryPg<{ id: string; email: string; full_name: string }>(
        `
          SELECT u.id, u.email, u.full_name
          FROM core_users u
          JOIN core_organization_memberships m ON m.user_id = u.id
          WHERE m.organization_id = $1
            AND u.deleted_at IS NULL
            AND u.status = 'active'
            AND m.deleted_at IS NULL
            AND m.status = 'active'
            AND 'Administrador' = ANY(m.role_ids)
          ORDER BY COALESCE(m.created_at, u.created_at) ASC, u.id ASC
          LIMIT 1
        `,
        [organizationId]
      )
      if (fallbackRes.rows[0]) {
        return {
          userId: fallbackRes.rows[0].id,
          email: fallbackRes.rows[0].email,
          fullName: fallbackRes.rows[0].full_name,
        }
      }
      return { userId: null, email: null, fullName: null }
    }

    const db = readDb()
    const ws = db.workspaceSettings.find((s) => s.organizationId === organizationId && !s.deletedAt)
    const pinnedOwnerId =
      ws && typeof ws.securitySettings?._accountOwnerUserId === 'string'
        ? ws.securitySettings._accountOwnerUserId.trim()
        : null
    const orgAdmins = db.users
      .filter(
        (u) =>
          u.status === 'active' &&
          u.organizationIds.includes(organizationId) &&
          (u.rolesByOrg[organizationId] || []).includes('Administrador')
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))

    const match =
      (pinnedOwnerId ? orgAdmins.find((u) => u.id === pinnedOwnerId) : undefined) || orgAdmins[0]
    return match
      ? { userId: match.id, email: match.email, fullName: match.fullName }
      : { userId: null, email: null, fullName: null }
  }

  async getAccountGeneralAdminUserId(organizationId: string): Promise<string | null> {
    const summary = await this.getAccountGeneralAdminSummary(organizationId)
    return summary.userId
  }
}
