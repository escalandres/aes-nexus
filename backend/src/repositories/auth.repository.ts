import crypto from 'node:crypto'
import type { QueryResultRow } from 'pg'
import {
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
  type RefreshTokenRecord,
  type RoleDefinitionEntity,
} from '../db/storage.ts'
import type { RoleSectionPermissions } from '../types/common.ts'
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
  status: 'active' | 'suspended'
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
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
  built_in_key: 'admin' | 'ops' | 'sales' | 'fin' | null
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
    sectionPermissions: row.section_permissions || {},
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

async function hydratePgUser(userRow: UserRow): Promise<CoreUserRecord> {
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

  return {
    id: userRow.id,
    email: userRow.email,
    fullName: userRow.full_name,
    avatarInitials: userRow.avatar_initials,
    passwordHash: userRow.password_hash || '',
    status: userRow.status,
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

  async findUserByEmail(email: string): Promise<CoreUserRecord | undefined> {
    const normalized = email.trim().toLowerCase()
    if (isPostgresEnabled()) {
      const res = await queryPg<UserRow>(
        `
          SELECT id, email, full_name, avatar_initials, password_hash, status,
                 external_id, external_source, external_synced_at, created_at, updated_at
          FROM core_users
          WHERE LOWER(email) = $1 AND deleted_at IS NULL
          LIMIT 1
        `,
        [normalized]
      )
      return res.rows[0] ? hydratePgUser(res.rows[0]) : undefined
    }

    const db = readDb()
    return db.users.find((u) => u.email.toLowerCase() === normalized)
  }

  async findUserById(userId: string): Promise<CoreUserRecord | undefined> {
    if (isPostgresEnabled()) {
      const res = await queryPg<UserRow>(
        `
          SELECT id, email, full_name, avatar_initials, password_hash, status,
                 external_id, external_source, external_synced_at, created_at, updated_at
          FROM core_users
          WHERE id = $1 AND deleted_at IS NULL
          LIMIT 1
        `,
        [userId]
      )
      return res.rows[0] ? hydratePgUser(res.rows[0]) : undefined
    }

    const db = readDb()
    return db.users.find((u) => u.id === userId)
  }

  async findUserByExternal(externalSource: string, externalId: string): Promise<CoreUserRecord | undefined> {
    const src = externalSource.trim().toLowerCase()
    if (isPostgresEnabled()) {
      const res = await queryPg<UserRow>(
        `
          SELECT id, email, full_name, avatar_initials, password_hash, status,
                 external_id, external_source, external_synced_at, created_at, updated_at
          FROM core_users
          WHERE external_source = $1 AND external_id = $2 AND deleted_at IS NULL
          LIMIT 1
        `,
        [src, externalId]
      )
      return res.rows[0] ? hydratePgUser(res.rows[0]) : undefined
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
    return db.roles.filter(
      (r) => r.organizationId === organizationId && !r.deletedAt && roleIds.includes(r.id)
    )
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
      return withPgTransaction(DEFAULT_ORG_ID, async (client) => {
        const userId = crypto.randomUUID()
        const userRes = await client.query<UserRow>(
          `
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

        const u = userRes.rows[0]
        return {
          id: u.id,
          email: u.email,
          fullName: u.full_name,
          avatarInitials: u.avatar_initials,
          passwordHash: u.password_hash || '',
          status: u.status,
          organizationIds: [DEFAULT_ORG_ID],
          rolesByOrg: { [DEFAULT_ORG_ID]: ['Administrador'] },
          externalId: u.external_id,
          externalSource: u.external_source,
          externalSyncedAt: toNullableIsoString(u.external_synced_at),
          createdAt: toIsoString(u.created_at),
          updatedAt: toIsoString(u.updated_at),
        }
      })
    }

    const db = readDb()
    const now = new Date().toISOString()
    const user: CoreUserRecord = {
      id: crypto.randomUUID(),
      email,
      fullName,
      avatarInitials: initials,
      passwordHash,
      status: 'active',
      organizationIds: [DEFAULT_ORG_ID],
      rolesByOrg: { [DEFAULT_ORG_ID]: ['Administrador'] },
      externalId,
      externalSource,
      externalSyncedAt,
      createdAt: now,
      updatedAt: now,
    }
    db.users.push(user)
    persistDb(db)
    return user
  }

  async updateUserPasswordHash(userId: string, passwordHash: string): Promise<void> {
    if (isPostgresEnabled()) {
      await queryPg(
        `
          UPDATE core_users
          SET password_hash = $2,
              updated_at = NOW()
          WHERE id = $1
        `,
        [userId, passwordHash]
      )
      return
    }

    const db = readDb()
    const idx = db.users.findIndex((u) => u.id === userId)
    if (idx !== -1) {
      db.users[idx] = {
        ...db.users[idx],
        passwordHash,
        updatedAt: new Date().toISOString(),
      }
      persistDb(db)
    }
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
}
