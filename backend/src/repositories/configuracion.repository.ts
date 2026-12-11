import crypto from 'node:crypto'
import type {
  CategoryStockThreshold,
  CommercialIntegration,
  Prisma,
  SupportTicket,
  WorkspaceSettings,
} from '@prisma/client'
import type { QueryResultRow } from 'pg'
import {
  hasUserPasswordChangedAtColumn,
  isPostgresEnabled,
  queryPg,
  toIsoString,
  toNullableIsoString,
  withPgTransaction,
} from '../db/postgres.ts'
import { getPrismaClientReady } from '../db/prisma.ts'
import {
  hashSecretSha256,
  paginateArray,
  persistDb,
  readDb,
  type CategoryStockThresholdEntity,
  type CommercialIntegrationEntity,
  type CoreUserRecord,
  type ExternalApiKeyRecord,
  type RoleDefinitionEntity,
  type SupportTicketEntity,
  type SupportTicketNoteEntity,
  type WorkspaceSettingsEntity,
} from '../db/storage.ts'
import type { PaginatedResult, PaginationQuery, RoleSectionPermissions } from '../types/common.ts'
import {
  STANDARD_SYSTEM_ROLES,
  getStandardRoleSortRank,
  hydrateMissingStandardRoleSections,
  isProtectedStandardRole,
  type BuiltInRoleKey,
} from '../constants/standardRoles.ts'
import { hashPassword } from '../utils/passwordHash.ts'

export interface PublicWorkspaceUser {
  id: string
  email: string
  fullName: string
  avatarInitials: string
  status: 'active' | 'suspended'
  mfaEnrolled: boolean
  role: string
  roles: string[]
  externalId: string | null
  externalSource: string | null
  externalSyncedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface PublicApiKeyView {
  id: string
  organizationId: string
  name: string
  externalSystem: string
  systemType: string
  description: string
  environment: 'production' | 'sandbox'
  roleId: string
  keyPrefix: string
  status: 'active' | 'paused' | 'revoked'
  webhookCallbackUrl: string
  ipAllowlist: string
  rateLimitPerMin: number
  requestsCount: number
  lastUsedAt: string | null
  recentLogs: Array<Record<string, unknown>>
  externalId: string | null
  externalSource: string | null
  externalSyncedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface PublicCommercialIntegration {
  id: string
  organizationId: string
  marketplaceId: string
  name: string
  vendor: string
  category: string
  description: string
  enabled: boolean
  environment: 'production' | 'sandbox'
  syncInterval: '5m' | '15m' | '30m' | '1h' | '6h' | '24h' | 'manual'
  endpointLabel: string
  endpointUrl: string
  apiKeyLabel: string
  apiKeyMasked: string
  apiSecretLabel: string
  secretMask: string
  dataSyncedLabel: string
  lastSyncAt: string | null
  lastSyncStatus: 'idle' | 'success' | 'error'
  recentLogs: Array<Record<string, unknown>>
  externalId: string | null
  externalSource: string | null
  externalSyncedAt: string | null
  createdAt: string
  updatedAt: string
}

interface PgUserJoinRow extends QueryResultRow {
  id: string
  email: string
  full_name: string
  avatar_initials: string
  status: 'active' | 'suspended'
  mfa_enrolled: boolean | null
  primary_role_id: string
  role_ids: string[] | null
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
}

interface PgRoleRow extends QueryResultRow {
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

interface PgApiKeyRow extends QueryResultRow {
  id: string
  organization_id: string
  name: string
  system_type: string
  description: string
  environment: 'production' | 'sandbox'
  role_id: string
  api_key_prefix: string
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

function maskKeyPreview(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (trimmed.length <= 6) return '••••••'
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-3)}`
}

function createDefaultWorkspaceSettings(organizationId: string, now = new Date().toISOString()): WorkspaceSettingsEntity {
  return {
    id: crypto.randomUUID(),
    organizationId,
    generalSettings: {
      companyDisplayName: 'Brújula Estudio S.A. de C.V.',
      supportEmail: 'soporte@brujulaestudio.mx',
      fiscalYearStartMonth: 'Enero',
      enforceStrictFolios: true,
    },
    organizationSettings: {
      legalName: 'Brújula Estudio S.A. de C.V.',
      taxId: 'BES1904128A1',
      country: 'México',
      currency: 'MXN',
      timezone: 'America/Mexico_City',
      fiscalRegime: '601 · General de Ley Personas Morales',
    },
    localeSettings: {
      language: 'es',
      countryCode: 'MX',
      dateFormat: 'DD/MM/YYYY',
      numberFormat: '1,234.56',
      folioPrefixScheme: 'es',
    },
    securitySettings: {
      requireMfaForAdmins: false,
      sessionTimeoutMinutes: 480,
      enforceIpAllowlist: false,
      passwordMinLength: 8,
    },
    appearanceSettings: {
      theme: 'light',
      density: 'comfortable',
      accentPreset: 'cobalt',
    },
    notificationSettings: {
      lowStockAlerts: true,
      budgetThresholdAlerts: true,
      overdueInvoicesAlerts: true,
      dailyDigestEmail: true,
    },
    planSettings: {
      tier: 'Enterprise',
      billingCycle: 'annual',
      autoRenew: true,
      storageUsedGb: 18.4,
      addons: { extraWarehouses: false, speiH2H: true, auditArchive: false },
    },
    marginAlertSettings: {
      minGrossMarginPct: 25,
      minOperatingMarginPct: 10,
      minNetMarginPct: 5,
      alertsEnabled: true,
    },
    defaultNewUserRole: 'Operaciones',
    externalId: null,
    externalSource: null,
    externalSyncedAt: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  }
}

function sanitizeSecuritySettings(raw: Record<string, unknown> | null | undefined): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {}
  const {
    _mfaCredentials: _ignored,
    _passwordResetTokens: _ignoredReset,
    _passwordChangedAt: _ignoredPwChanged,
    ...rest
  } = raw
  return rest
}

function mapPrismaWorkspaceSettings(r: WorkspaceSettings): WorkspaceSettingsEntity {
  return {
    id: r.id,
    organizationId: r.organizationId,
    generalSettings: (r.generalSettings as Record<string, unknown>) || {},
    organizationSettings: (r.organizationSettings as Record<string, unknown>) || {},
    localeSettings: (r.localeSettings as Record<string, unknown>) || {},
    securitySettings: sanitizeSecuritySettings(r.securitySettings as Record<string, unknown>),
    appearanceSettings: (r.appearanceSettings as Record<string, unknown>) || {},
    notificationSettings: (r.notificationSettings as Record<string, unknown>) || {},
    planSettings: (r.planSettings as Record<string, unknown>) || {},
    marginAlertSettings: (r.marginAlertSettings as Record<string, unknown>) || {},
    defaultNewUserRole: r.defaultNewUserRole,
    externalId: r.externalId,
    externalSource: r.externalSource,
    externalSyncedAt: r.externalSyncedAt ? r.externalSyncedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    deletedAt: r.deletedAt ? r.deletedAt.toISOString() : null,
  }
}

function mapPrismaThreshold(r: CategoryStockThreshold): CategoryStockThresholdEntity {
  return {
    id: r.id,
    organizationId: r.organizationId,
    category: r.category,
    minStock: r.minStock,
    enabled: r.enabled,
    mode: r.mode as 'inherit_default' | 'override_sku',
    notes: r.notes,
    isCustom: r.isCustom,
    externalId: r.externalId,
    externalSource: r.externalSource,
    externalSyncedAt: r.externalSyncedAt ? r.externalSyncedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    deletedAt: r.deletedAt ? r.deletedAt.toISOString() : null,
  }
}

function mapPrismaCommercialIntegration(r: CommercialIntegration): PublicCommercialIntegration {
  return {
    id: r.id,
    organizationId: r.organizationId,
    marketplaceId: r.marketplaceId,
    name: r.name,
    vendor: r.vendor,
    category: r.category,
    description: r.description,
    enabled: r.enabled,
    environment: r.environment as 'production' | 'sandbox',
    syncInterval: r.syncInterval as PublicCommercialIntegration['syncInterval'],
    endpointLabel: r.endpointLabel,
    endpointUrl: r.endpointUrl,
    apiKeyLabel: r.apiKeyLabel,
    apiKeyMasked: maskKeyPreview(r.apiKeyEncrypted),
    apiSecretLabel: r.apiSecretLabel,
    secretMask: r.secretMask,
    dataSyncedLabel: r.dataSyncedLabel,
    lastSyncAt: r.lastSyncAt ? r.lastSyncAt.toISOString() : null,
    lastSyncStatus: r.lastSyncStatus as 'idle' | 'success' | 'error',
    recentLogs: Array.isArray(r.recentLogs) ? (r.recentLogs as Array<Record<string, unknown>>) : [],
    externalId: r.externalId,
    externalSource: r.externalSource,
    externalSyncedAt: r.externalSyncedAt ? r.externalSyncedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }
}

function mapJsonCommercialIntegration(r: CommercialIntegrationEntity): PublicCommercialIntegration {
  return {
    id: r.id,
    organizationId: r.organizationId,
    marketplaceId: r.marketplaceId,
    name: r.name,
    vendor: r.vendor,
    category: r.category,
    description: r.description,
    enabled: r.enabled,
    environment: r.environment,
    syncInterval: r.syncInterval,
    endpointLabel: r.endpointLabel,
    endpointUrl: r.endpointUrl,
    apiKeyLabel: r.apiKeyLabel,
    apiKeyMasked: maskKeyPreview(r.apiKeyEncrypted),
    apiSecretLabel: r.apiSecretLabel,
    secretMask: r.secretMask,
    dataSyncedLabel: r.dataSyncedLabel,
    lastSyncAt: r.lastSyncAt,
    lastSyncStatus: r.lastSyncStatus,
    recentLogs: r.recentLogs,
    externalId: r.externalId,
    externalSource: r.externalSource,
    externalSyncedAt: r.externalSyncedAt,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }
}

function mapPgApiKeyRow(r: PgApiKeyRow): PublicApiKeyView {
  return {
    id: r.id,
    organizationId: r.organization_id,
    name: r.name,
    externalSystem: r.system_type,
    systemType: r.system_type,
    description: r.description || '',
    environment: r.environment === 'sandbox' ? 'sandbox' : 'production',
    roleId: r.role_id,
    keyPrefix: r.api_key_prefix,
    status: r.status,
    webhookCallbackUrl: r.webhook_callback_url || '',
    ipAllowlist: r.ip_allowlist || '',
    rateLimitPerMin: Number(r.rate_limit_per_min) || 120,
    requestsCount: Number(r.requests_count) || 0,
    lastUsedAt: toNullableIsoString(r.last_used_at),
    recentLogs: Array.isArray(r.recent_logs) ? r.recent_logs : [],
    externalId: r.external_id,
    externalSource: r.external_source,
    externalSyncedAt: toNullableIsoString(r.external_synced_at),
    createdAt: toIsoString(r.created_at),
    updatedAt: toIsoString(r.updated_at ?? r.created_at),
  }
}

function mapJsonApiKey(k: ExternalApiKeyRecord): PublicApiKeyView {
  return {
    id: k.id,
    organizationId: k.organizationId,
    name: k.name,
    externalSystem: k.externalSystem,
    systemType: k.externalSystem,
    description: k.description || '',
    environment: k.environment === 'sandbox' ? 'sandbox' : 'production',
    roleId: k.roleId,
    keyPrefix: k.keyPrefix,
    status: k.status,
    webhookCallbackUrl: k.webhookCallbackUrl || '',
    ipAllowlist: k.ipAllowlist || '',
    rateLimitPerMin: Number(k.rateLimitPerMin) || 120,
    requestsCount: Number(k.requestsCount) || 0,
    lastUsedAt: k.lastUsedAt ?? null,
    recentLogs: Array.isArray(k.recentLogs) ? k.recentLogs : [],
    externalId: k.externalId,
    externalSource: k.externalSource,
    externalSyncedAt: k.externalSyncedAt,
    createdAt: k.createdAt,
    updatedAt: k.updatedAt || k.createdAt,
  }
}

function mapPrismaTicket(r: SupportTicket): SupportTicketEntity {
  return {
    id: r.id,
    organizationId: r.organizationId,
    code: r.code,
    subject: r.subject,
    moduleName: r.moduleName,
    priority: r.priority as 'Baja' | 'Media' | 'Alta',
    status: r.status as 'Abierto' | 'En revisión' | 'Resuelto',
    requesterName: r.requesterName,
    requesterUserId: r.requesterUserId,
    description: r.description,
    notes: Array.isArray(r.notes) ? (r.notes as unknown as SupportTicketNoteEntity[]) : [],
    externalId: r.externalId,
    externalSource: r.externalSource,
    externalSyncedAt: r.externalSyncedAt ? r.externalSyncedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    deletedAt: r.deletedAt ? r.deletedAt.toISOString() : null,
  }
}

function toPublicUser(u: CoreUserRecord, orgId: string): PublicWorkspaceUser {
  const roles = u.rolesByOrg[orgId] || []
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    avatarInitials: u.avatarInitials,
    status: u.status,
    mfaEnrolled: Boolean(u.mfaEnrolled),
    role: roles[0] || 'Operaciones',
    roles,
    externalId: u.externalId,
    externalSource: u.externalSource,
    externalSyncedAt: u.externalSyncedAt,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  }
}

export class ConfiguracionRepository {
  // --------------------------------------------------------------------------
  // Workspace Settings
  // --------------------------------------------------------------------------
  async getOrCreateSettings(organizationId: string): Promise<WorkspaceSettingsEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      let row = await prisma.workspaceSettings.findUnique({ where: { organizationId } })
      if (!row) {
        const def = createDefaultWorkspaceSettings(organizationId)
        row = await prisma.workspaceSettings.create({
          data: {
            organizationId,
            generalSettings: def.generalSettings as Prisma.InputJsonValue,
            organizationSettings: def.organizationSettings as Prisma.InputJsonValue,
            localeSettings: def.localeSettings as Prisma.InputJsonValue,
            securitySettings: def.securitySettings as Prisma.InputJsonValue,
            appearanceSettings: def.appearanceSettings as Prisma.InputJsonValue,
            notificationSettings: def.notificationSettings as Prisma.InputJsonValue,
            planSettings: def.planSettings as Prisma.InputJsonValue,
            marginAlertSettings: def.marginAlertSettings as Prisma.InputJsonValue,
            defaultNewUserRole: def.defaultNewUserRole,
          },
        })
      }
      return mapPrismaWorkspaceSettings(row)
    }

    const db = readDb()
    let found = db.workspaceSettings.find((s) => s.organizationId === organizationId && !s.deletedAt)
    if (!found) {
      found = createDefaultWorkspaceSettings(organizationId)
      db.workspaceSettings.push(found)
      persistDb(db)
    }
    return {
      ...found,
      securitySettings: sanitizeSecuritySettings(found.securitySettings),
    }
  }

  async updateSettingsSection(
    organizationId: string,
    section:
      | 'generalSettings'
      | 'organizationSettings'
      | 'localeSettings'
      | 'securitySettings'
      | 'appearanceSettings'
      | 'notificationSettings'
      | 'planSettings'
      | 'marginAlertSettings',
    patch: Record<string, unknown>
  ): Promise<WorkspaceSettingsEntity> {
    const current = await this.getOrCreateSettings(organizationId)
    const safePatch =
      section === 'securitySettings' ? sanitizeSecuritySettings(patch) : patch

    const prisma = await getPrismaClientReady()
    if (prisma) {
      let baseSection = current[section] || {}
      if (section === 'securitySettings') {
        const rawRow = await prisma.workspaceSettings.findUnique({ where: { organizationId } })
        if (rawRow?.securitySettings && typeof rawRow.securitySettings === 'object') {
          baseSection = rawRow.securitySettings as Record<string, unknown>
        }
      }
      const merged = { ...baseSection, ...safePatch }
      const updated = await prisma.workspaceSettings.update({
        where: { organizationId },
        data: { [section]: merged as Prisma.InputJsonValue },
      })
      return mapPrismaWorkspaceSettings(updated)
    }

    const db = readDb()
    const idx = db.workspaceSettings.findIndex((s) => s.organizationId === organizationId && !s.deletedAt)
    const rawCurrent = db.workspaceSettings[idx]
    const merged = { ...((rawCurrent[section] as Record<string, unknown>) || {}), ...safePatch }
    const updated: WorkspaceSettingsEntity = {
      ...rawCurrent,
      [section]: merged,
      updatedAt: new Date().toISOString(),
    }
    db.workspaceSettings[idx] = updated
    persistDb(db)
    return {
      ...updated,
      securitySettings: sanitizeSecuritySettings(updated.securitySettings),
    }
  }

  async updateDefaultNewUserRole(organizationId: string, roleId: string): Promise<WorkspaceSettingsEntity> {
    await this.getOrCreateSettings(organizationId)
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const updated = await prisma.workspaceSettings.update({
        where: { organizationId },
        data: { defaultNewUserRole: roleId },
      })
      return mapPrismaWorkspaceSettings(updated)
    }
    const db = readDb()
    const idx = db.workspaceSettings.findIndex((s) => s.organizationId === organizationId && !s.deletedAt)
    const updated: WorkspaceSettingsEntity = {
      ...db.workspaceSettings[idx],
      defaultNewUserRole: roleId,
      updatedAt: new Date().toISOString(),
    }
    db.workspaceSettings[idx] = updated
    persistDb(db)
    return updated
  }

  async getOrganizationReportingCurrency(organizationId: string): Promise<string> {
    if (isPostgresEnabled()) {
      const res = await queryPg<{ reporting_currency: string | null }>(
        `SELECT reporting_currency FROM core_organizations WHERE id = $1 LIMIT 1`,
        [organizationId]
      )
      const code = String(res.rows[0]?.reporting_currency || 'MXN').trim().toUpperCase()
      return /^[A-Z]{3}$/.test(code) ? code : 'MXN'
    }
    const db = readDb()
    const org = db.organizations.find((o) => o.id === organizationId)
    const code = String(org?.reportingCurrency || 'MXN').trim().toUpperCase()
    return /^[A-Z]{3}$/.test(code) ? code : 'MXN'
  }

  async syncOrganizationReportingCurrency(organizationId: string, reportingCurrency: string): Promise<void> {
    const clean = reportingCurrency.trim().toUpperCase()
    if (!/^[A-Z]{3}$/.test(clean)) return
    if (isPostgresEnabled()) {
      await queryPg(
        `UPDATE core_organizations SET reporting_currency = $2, updated_at = NOW() WHERE id = $1`,
        [organizationId, clean]
      )
      return
    }
    const db = readDb()
    const idx = db.organizations.findIndex((o) => o.id === organizationId)
    if (idx !== -1) {
      db.organizations[idx] = {
        ...db.organizations[idx],
        reportingCurrency: clean,
        updatedAt: new Date().toISOString(),
      }
      persistDb(db)
    }
  }

  // --------------------------------------------------------------------------
  // Workspace Users (scoped strictly by organizationId, NEVER exposing passwordHash)
  // --------------------------------------------------------------------------
  async listUsers(organizationId: string): Promise<PublicWorkspaceUser[]> {
    if (isPostgresEnabled()) {
      const res = await queryPg<PgUserJoinRow>(
        `
          SELECT u.id, u.email, u.full_name, u.avatar_initials, m.status,
                 u.mfa_enrolled, m.primary_role_id, m.role_ids,
                 u.external_id, u.external_source, u.external_synced_at,
                 u.created_at, u.updated_at
          FROM core_users u
          INNER JOIN core_organization_memberships m
            ON m.user_id = u.id AND m.organization_id = $1 AND m.deleted_at IS NULL
          WHERE u.deleted_at IS NULL
          ORDER BY u.created_at ASC
        `,
        [organizationId]
      )
      return res.rows.map((r) => {
        const roles = Array.isArray(r.role_ids) && r.role_ids.length > 0 ? r.role_ids : [r.primary_role_id]
        return {
          id: r.id,
          email: r.email,
          fullName: r.full_name,
          avatarInitials: r.avatar_initials,
          status: r.status,
          mfaEnrolled: Boolean(r.mfa_enrolled),
          role: r.primary_role_id,
          roles,
          externalId: r.external_id,
          externalSource: r.external_source,
          externalSyncedAt: toNullableIsoString(r.external_synced_at),
          createdAt: toIsoString(r.created_at),
          updatedAt: toIsoString(r.updated_at),
        }
      })
    }

    const db = readDb()
    return db.users
      .filter((u) => u.organizationIds.includes(organizationId))
      .map((u) => toPublicUser(u, organizationId))
  }

  async findUserInOrg(organizationId: string, userId: string): Promise<PublicWorkspaceUser | undefined> {
    const all = await this.listUsers(organizationId)
    return all.find((u) => u.id === userId)
  }

  async findUserByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<{ id: string; externalSyncedAt: string | null } | undefined> {
    const all = await this.listUsers(organizationId)
    const found = all.find((u) => u.externalSource === externalSource && u.externalId === externalId)
    return found ? { id: found.id, externalSyncedAt: found.externalSyncedAt } : undefined
  }

  async createUserInOrg(
    organizationId: string,
    input: {
      email: string
      fullName: string
      password: string
      roles: string[]
      status?: 'active' | 'suspended'
      externalId: string | null
      externalSource: string | null
      externalSyncedAt: string | null
    }
  ): Promise<PublicWorkspaceUser> {
    const email = input.email.trim().toLowerCase()
    const fullName = input.fullName.trim()
    const initials =
      fullName
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('') || 'US'
    const passwordHash = await hashPassword(input.password)
    const roles = input.roles
    const primaryRole = roles[0]

    if (isPostgresEnabled()) {
      const hasPwCol = await hasUserPasswordChangedAtColumn()
      return withPgTransaction(organizationId, async (client) => {
        const userId = crypto.randomUUID()
        await client.query(
          hasPwCol
            ? `
                INSERT INTO core_users (
                  id, oidc_subject, email, full_name, avatar_initials, password_hash, password_changed_at, status,
                  external_id, external_source, external_synced_at
                )
                VALUES ($1, $2, $3, $4, $5, $6, NOW(), $7, $8, $9, $10)
              `
            : `
                INSERT INTO core_users (
                  id, oidc_subject, email, full_name, avatar_initials, password_hash, status,
                  external_id, external_source, external_synced_at
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
              `,
          [
            userId,
            `local:${email}`,
            email,
            fullName,
            initials,
            passwordHash,
            input.status || 'active',
            input.externalId,
            input.externalSource,
            input.externalSyncedAt,
          ]
        )

        if (!hasPwCol) {
          const nowIso = new Date().toISOString()
          await client.query(
            `
              INSERT INTO cfg_workspace_settings (organization_id, security_settings)
              VALUES ($1, jsonb_build_object('_passwordChangedAt', jsonb_build_object($2::text, $3::text)))
              ON CONFLICT (organization_id) DO UPDATE
                SET security_settings = jsonb_set(
                      COALESCE(cfg_workspace_settings.security_settings, '{}'::jsonb),
                      '{_passwordChangedAt}',
                      COALESCE(cfg_workspace_settings.security_settings->'_passwordChangedAt', '{}'::jsonb) || jsonb_build_object($2::text, $3::text),
                      true
                    ),
                    updated_at = NOW()
            `,
            [organizationId, userId, nowIso]
          )
        }

        await client.query(
          `
            INSERT INTO core_organization_memberships (
              organization_id, user_id, status, primary_role_id, role_ids,
              external_id, external_source, external_synced_at
            )
            VALUES ($1, $2, $3, $4, $5::text[], $6, $7, $8)
          `,
          [
            organizationId,
            userId,
            input.status || 'active',
            primaryRole,
            roles,
            input.externalId,
            input.externalSource,
            input.externalSyncedAt,
          ]
        )

        const created = await this.findUserInOrg(organizationId, userId)
        return created!
      })
    }

    const db = readDb()
    const now = new Date().toISOString()
    const record: CoreUserRecord = {
      id: crypto.randomUUID(),
      email,
      fullName,
      avatarInitials: initials,
      passwordHash,
      passwordChangedAt: now,
      status: input.status || 'active',
      organizationIds: [organizationId],
      rolesByOrg: { [organizationId]: roles },
      externalId: input.externalId,
      externalSource: input.externalSource,
      externalSyncedAt: input.externalSyncedAt,
      createdAt: now,
      updatedAt: now,
    }
    db.users.push(record)
    persistDb(db)
    return toPublicUser(record, organizationId)
  }

  async updateUserInOrg(
    organizationId: string,
    userId: string,
    patch: {
      fullName?: string
      password?: string
      roles?: string[]
      status?: 'active' | 'suspended'
    }
  ): Promise<PublicWorkspaceUser | undefined> {
    if (isPostgresEnabled()) {
      const hasPwCol = await hasUserPasswordChangedAtColumn()
      await withPgTransaction(organizationId, async (client) => {
        if (patch.fullName !== undefined || patch.password !== undefined) {
          const passwordHash = patch.password ? await hashPassword(patch.password) : undefined
          const initials = patch.fullName
            ? patch.fullName
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .map((p) => p[0]?.toUpperCase() || '')
                .join('') || 'US'
            : undefined
          await client.query(
            hasPwCol
              ? `
                  UPDATE core_users
                  SET full_name = COALESCE($2, full_name),
                      avatar_initials = COALESCE($3, avatar_initials),
                      password_hash = COALESCE($4, password_hash),
                      password_changed_at = CASE WHEN $4::text IS NOT NULL THEN NOW() ELSE password_changed_at END,
                      updated_at = NOW()
                  WHERE id = $1
                `
              : `
                  UPDATE core_users
                  SET full_name = COALESCE($2, full_name),
                      avatar_initials = COALESCE($3, avatar_initials),
                      password_hash = COALESCE($4, password_hash),
                      updated_at = NOW()
                  WHERE id = $1
                `,
            [userId, patch.fullName?.trim() || null, initials || null, passwordHash || null]
          )
          if (!hasPwCol && passwordHash) {
            const nowIso = new Date().toISOString()
            await client.query(
              `
                INSERT INTO cfg_workspace_settings (organization_id, security_settings)
                VALUES ($1, jsonb_build_object('_passwordChangedAt', jsonb_build_object($2::text, $3::text)))
                ON CONFLICT (organization_id) DO UPDATE
                  SET security_settings = jsonb_set(
                        COALESCE(cfg_workspace_settings.security_settings, '{}'::jsonb),
                        '{_passwordChangedAt}',
                        COALESCE(cfg_workspace_settings.security_settings->'_passwordChangedAt', '{}'::jsonb) || jsonb_build_object($2::text, $3::text),
                        true
                      ),
                      updated_at = NOW()
              `,
              [organizationId, userId, nowIso]
            )
          }
        }
        if (patch.roles !== undefined || patch.status !== undefined) {
          await client.query(
            `
              UPDATE core_organization_memberships
              SET role_ids = COALESCE($3::text[], role_ids),
                  primary_role_id = COALESCE($4, primary_role_id),
                  status = COALESCE($5, status),
                  updated_at = NOW()
              WHERE organization_id = $1 AND user_id = $2 AND deleted_at IS NULL
            `,
            [
              organizationId,
              userId,
              patch.roles || null,
              patch.roles?.[0] || null,
              patch.status || null,
            ]
          )
        }
      })
      return this.findUserInOrg(organizationId, userId)
    }

    const db = readDb()
    const idx = db.users.findIndex((u) => u.id === userId && u.organizationIds.includes(organizationId))
    if (idx === -1) return undefined
    const curr = db.users[idx]
    const fullName = patch.fullName?.trim() || curr.fullName
    const avatarInitials = patch.fullName
      ? fullName
          .split(/\s+/)
          .slice(0, 2)
          .map((p) => p[0]?.toUpperCase() || '')
          .join('') || curr.avatarInitials
      : curr.avatarInitials

    db.users[idx] = {
      ...curr,
      fullName,
      avatarInitials,
      passwordHash: patch.password ? await hashPassword(patch.password) : curr.passwordHash,
      passwordChangedAt: patch.password ? new Date().toISOString() : curr.passwordChangedAt,
      status: patch.status ?? curr.status,
      rolesByOrg: patch.roles
        ? { ...curr.rolesByOrg, [organizationId]: patch.roles }
        : curr.rolesByOrg,
      updatedAt: new Date().toISOString(),
    }
    persistDb(db)
    return toPublicUser(db.users[idx], organizationId)
  }

  // --------------------------------------------------------------------------
  // Roles RBAC (with automatic idempotent provisioning of standard system roles)
  // --------------------------------------------------------------------------
  async ensureStandardRolesForOrganization(organizationId: string): Promise<void> {
    if (isPostgresEnabled()) {
      for (const role of STANDARD_SYSTEM_ROLES) {
        await queryPg(
          `
            INSERT INTO cfg_roles (
              id, organization_id, name, description, capabilities, section_permissions, built_in_key, for_api_integration
            )
            VALUES ($1, $2, $3, $4, '{}', $5::jsonb, $6, FALSE)
            ON CONFLICT (organization_id, id) DO UPDATE
              SET built_in_key = COALESCE(cfg_roles.built_in_key, EXCLUDED.built_in_key),
                  for_api_integration = FALSE,
                  deleted_at = NULL
              WHERE cfg_roles.deleted_at IS NOT NULL
                 OR cfg_roles.built_in_key IS NULL
                 OR cfg_roles.for_api_integration = TRUE
          `,
          [
            role.id,
            organizationId,
            role.name,
            role.description,
            JSON.stringify(role.sectionPermissions),
            role.builtInKey,
          ]
        )
      }
      return
    }

    const db = readDb()
    const now = new Date().toISOString()
    let dirty = false
    for (const role of STANDARD_SYSTEM_ROLES) {
      const idx = db.roles.findIndex((r) => r.organizationId === organizationId && r.id === role.id)
      if (idx === -1) {
        db.roles.push({
          id: role.id,
          organizationId,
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
        dirty = true
      } else {
        const curr = db.roles[idx]
        if (curr.deletedAt || !curr.builtInKey || curr.forApiIntegration) {
          db.roles[idx] = {
            ...curr,
            builtInKey: curr.builtInKey || role.builtInKey,
            forApiIntegration: false,
            deletedAt: null,
            updatedAt: now,
          }
          dirty = true
        }
      }
    }
    if (dirty) persistDb(db)
  }

  private sortRolesCanonically(roles: RoleDefinitionEntity[]): RoleDefinitionEntity[] {
    return [...roles].sort((a, b) => {
      const rankA = getStandardRoleSortRank(a.id)
      const rankB = getStandardRoleSortRank(b.id)
      if (rankA !== rankB) return rankA - rankB
      return a.createdAt.localeCompare(b.createdAt)
    })
  }

  async listRoles(organizationId: string): Promise<RoleDefinitionEntity[]> {
    if (isPostgresEnabled()) {
      const fetchActive = () =>
        queryPg<PgRoleRow>(
          `
            SELECT id, organization_id, name, description, section_permissions, built_in_key,
                   for_api_integration, external_id, external_source, external_synced_at,
                   created_at, updated_at, deleted_at
            FROM cfg_roles
            WHERE organization_id = $1 AND deleted_at IS NULL
            ORDER BY created_at ASC
          `,
          [organizationId]
        )

      let res = await fetchActive()
      const missingOrIncomplete = STANDARD_SYSTEM_ROLES.some((std) => {
        const found = res.rows.find((r) => r.id === std.id)
        return !found || found.built_in_key !== std.builtInKey || found.for_api_integration
      })
      if (missingOrIncomplete) {
        await this.ensureStandardRolesForOrganization(organizationId)
        res = await fetchActive()
      }

      const mapped = res.rows.map((r) => ({
        id: r.id,
        organizationId: r.organization_id,
        name: r.name,
        description: r.description,
        sectionPermissions: hydrateMissingStandardRoleSections(r.id, r.built_in_key, r.section_permissions),
        builtInKey: r.built_in_key ?? undefined,
        forApiIntegration: Boolean(r.for_api_integration),
        externalId: r.external_id,
        externalSource: r.external_source,
        externalSyncedAt: toNullableIsoString(r.external_synced_at),
        createdAt: toIsoString(r.created_at),
        updatedAt: toIsoString(r.updated_at),
        deletedAt: toNullableIsoString(r.deleted_at),
      }))
      return this.sortRolesCanonically(mapped)
    }

    await this.ensureStandardRolesForOrganization(organizationId)
    const db = readDb()
    return this.sortRolesCanonically(
      db.roles
        .filter((r) => r.organizationId === organizationId && !r.deletedAt)
        .map((r) => ({
          ...r,
          sectionPermissions: hydrateMissingStandardRoleSections(r.id, r.builtInKey, r.sectionPermissions),
        }))
    )
  }

  async findRoleById(organizationId: string, roleId: string): Promise<RoleDefinitionEntity | undefined> {
    const roles = await this.listRoles(organizationId)
    return roles.find((r) => r.id === roleId)
  }

  async findRoleByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<RoleDefinitionEntity | undefined> {
    const roles = await this.listRoles(organizationId)
    return roles.find((r) => r.externalSource === externalSource && r.externalId === externalId)
  }

  async createRole(
    organizationId: string,
    data: Omit<RoleDefinitionEntity, 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<RoleDefinitionEntity> {
    if (isPostgresEnabled()) {
      const res = await queryPg<PgRoleRow>(
        `
          INSERT INTO cfg_roles (
            id, organization_id, name, description, section_permissions, built_in_key,
            for_api_integration, external_id, external_source, external_synced_at
          )
          VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10)
          RETURNING id, organization_id, name, description, section_permissions, built_in_key,
                    for_api_integration, external_id, external_source, external_synced_at,
                    created_at, updated_at, deleted_at
        `,
        [
          data.id,
          organizationId,
          data.name,
          data.description,
          JSON.stringify(data.sectionPermissions),
          data.builtInKey ?? null,
          data.forApiIntegration,
          data.externalId,
          data.externalSource,
          data.externalSyncedAt,
        ]
      )
      const r = res.rows[0]
      return {
        id: r.id,
        organizationId: r.organization_id,
        name: r.name,
        description: r.description,
        sectionPermissions: r.section_permissions || {},
        builtInKey: r.built_in_key ?? undefined,
        forApiIntegration: Boolean(r.for_api_integration),
        externalId: r.external_id,
        externalSource: r.external_source,
        externalSyncedAt: toNullableIsoString(r.external_synced_at),
        createdAt: toIsoString(r.created_at),
        updatedAt: toIsoString(r.updated_at),
        deletedAt: toNullableIsoString(r.deleted_at),
      }
    }

    const db = readDb()
    const now = new Date().toISOString()
    const entity: RoleDefinitionEntity = {
      ...data,
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.roles.push(entity)
    persistDb(db)
    return entity
  }

  async updateRole(
    organizationId: string,
    roleId: string,
    patch: Partial<RoleDefinitionEntity>
  ): Promise<RoleDefinitionEntity | undefined> {
    if (isPostgresEnabled()) {
      const existing = await this.findRoleById(organizationId, roleId)
      if (!existing) return undefined
      const res = await queryPg<PgRoleRow>(
        `
          UPDATE cfg_roles
          SET name = COALESCE($3, name),
              description = COALESCE($4, description),
              section_permissions = COALESCE($5::jsonb, section_permissions),
              for_api_integration = COALESCE($6, for_api_integration),
              updated_at = NOW()
          WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL
          RETURNING id, organization_id, name, description, section_permissions, built_in_key,
                    for_api_integration, external_id, external_source, external_synced_at,
                    created_at, updated_at, deleted_at
        `,
        [
          organizationId,
          roleId,
          patch.name ?? null,
          patch.description ?? null,
          patch.sectionPermissions ? JSON.stringify(patch.sectionPermissions) : null,
          patch.forApiIntegration ?? null,
        ]
      )
      const r = res.rows[0]
      return r
        ? {
            id: r.id,
            organizationId: r.organization_id,
            name: r.name,
            description: r.description,
            sectionPermissions: r.section_permissions || {},
            builtInKey: r.built_in_key ?? undefined,
            forApiIntegration: Boolean(r.for_api_integration),
            externalId: r.external_id,
            externalSource: r.external_source,
            externalSyncedAt: toNullableIsoString(r.external_synced_at),
            createdAt: toIsoString(r.created_at),
            updatedAt: toIsoString(r.updated_at),
            deletedAt: toNullableIsoString(r.deleted_at),
          }
        : undefined
    }

    const db = readDb()
    const idx = db.roles.findIndex((r) => r.organizationId === organizationId && r.id === roleId && !r.deletedAt)
    if (idx === -1) return undefined
    const updated: RoleDefinitionEntity = {
      ...db.roles[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    }
    db.roles[idx] = updated
    persistDb(db)
    return updated
  }

  async softDeleteRole(organizationId: string, roleId: string): Promise<boolean> {
    if (isProtectedStandardRole({ id: roleId })) {
      return false
    }
    if (isPostgresEnabled()) {
      const res = await queryPg(
        `UPDATE cfg_roles SET deleted_at = NOW() WHERE organization_id = $1 AND id = $2 AND built_in_key IS NULL AND deleted_at IS NULL`,
        [organizationId, roleId]
      )
      return (res.rowCount || 0) > 0
    }
    const db = readDb()
    const idx = db.roles.findIndex(
      (r) =>
        r.organizationId === organizationId &&
        r.id === roleId &&
        !r.deletedAt &&
        !isProtectedStandardRole(r)
    )
    if (idx === -1) return false
    db.roles[idx] = { ...db.roles[idx], deletedAt: new Date().toISOString() }
    persistDb(db)
    return true
  }

  // --------------------------------------------------------------------------
  // Category Stock Thresholds
  // --------------------------------------------------------------------------
  async listThresholds(organizationId: string): Promise<CategoryStockThresholdEntity[]> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const rows = await prisma.categoryStockThreshold.findMany({
        where: { organizationId, deletedAt: null },
        orderBy: { category: 'asc' },
      })
      return rows.map(mapPrismaThreshold)
    }
    const db = readDb()
    return db.categoryStockThresholds.filter((t) => t.organizationId === organizationId && !t.deletedAt)
  }

  async findThresholdById(organizationId: string, id: string): Promise<CategoryStockThresholdEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.categoryStockThreshold.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaThreshold(row) : undefined
    }
    const db = readDb()
    return db.categoryStockThresholds.find((t) => t.organizationId === organizationId && t.id === id && !t.deletedAt)
  }

  async findThresholdByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<CategoryStockThresholdEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.categoryStockThreshold.findFirst({
        where: { organizationId, externalSource, externalId, deletedAt: null },
      })
      return row ? mapPrismaThreshold(row) : undefined
    }
    const db = readDb()
    return db.categoryStockThresholds.find(
      (t) =>
        t.organizationId === organizationId &&
        t.externalSource === externalSource &&
        t.externalId === externalId &&
        !t.deletedAt
    )
  }

  async createThreshold(
    organizationId: string,
    data: Omit<CategoryStockThresholdEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<CategoryStockThresholdEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.categoryStockThreshold.create({
        data: {
          organizationId,
          category: data.category,
          minStock: data.minStock,
          enabled: data.enabled,
          mode: data.mode,
          notes: data.notes,
          isCustom: data.isCustom,
          externalId: data.externalId,
          externalSource: data.externalSource,
          externalSyncedAt: data.externalSyncedAt ? new Date(data.externalSyncedAt) : null,
        },
      })
      return mapPrismaThreshold(created)
    }
    const db = readDb()
    const now = new Date().toISOString()
    const entity: CategoryStockThresholdEntity = {
      id: crypto.randomUUID(),
      organizationId,
      ...data,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.categoryStockThresholds.push(entity)
    persistDb(db)
    return entity
  }

  async updateThreshold(
    organizationId: string,
    id: string,
    patch: Partial<CategoryStockThresholdEntity>
  ): Promise<CategoryStockThresholdEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.categoryStockThreshold.findFirst({ where: { id, organizationId, deletedAt: null } })
      if (!existing) return undefined
      const updated = await prisma.categoryStockThreshold.update({
        where: { id },
        data: {
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.minStock !== undefined ? { minStock: patch.minStock } : {}),
          ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
          ...(patch.mode !== undefined ? { mode: patch.mode } : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        },
      })
      return mapPrismaThreshold(updated)
    }
    const db = readDb()
    const idx = db.categoryStockThresholds.findIndex(
      (t) => t.organizationId === organizationId && t.id === id && !t.deletedAt
    )
    if (idx === -1) return undefined
    const updated: CategoryStockThresholdEntity = {
      ...db.categoryStockThresholds[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    }
    db.categoryStockThresholds[idx] = updated
    persistDb(db)
    return updated
  }

  async softDeleteThreshold(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.categoryStockThreshold.findFirst({ where: { id, organizationId, deletedAt: null } })
      if (!existing) return false
      await prisma.categoryStockThreshold.update({ where: { id }, data: { deletedAt: new Date() } })
      return true
    }
    const db = readDb()
    const idx = db.categoryStockThresholds.findIndex(
      (t) => t.organizationId === organizationId && t.id === id && !t.deletedAt
    )
    if (idx === -1) return false
    db.categoryStockThresholds[idx] = { ...db.categoryStockThresholds[idx], deletedAt: new Date().toISOString() }
    persistDb(db)
    return true
  }

  // --------------------------------------------------------------------------
  // Commercial Integrations & API Keys
  // --------------------------------------------------------------------------
  async listCommercialIntegrations(organizationId: string): Promise<PublicCommercialIntegration[]> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const rows = await prisma.commercialIntegration.findMany({
        where: { organizationId, deletedAt: null },
        orderBy: { createdAt: 'asc' },
      })
      return rows.map(mapPrismaCommercialIntegration)
    }
    const db = readDb()
    return db.commercialIntegrations
      .filter((c) => c.organizationId === organizationId && !c.deletedAt)
      .map(mapJsonCommercialIntegration)
  }

  async findCommercialIntegrationById(
    organizationId: string,
    id: string
  ): Promise<PublicCommercialIntegration | undefined> {
    const all = await this.listCommercialIntegrations(organizationId)
    return all.find((c) => c.id === id)
  }

  async getCommercialIntegrationSigningKey(
    organizationId: string,
    id: string
  ): Promise<string | null> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.commercialIntegration.findFirst({
        where: { organizationId, id, deletedAt: null },
        select: { apiSecretHash: true },
      })
      return row?.apiSecretHash || null
    }
    const db = readDb()
    const row = db.commercialIntegrations.find(
      (c) => c.organizationId === organizationId && c.id === id && !c.deletedAt
    )
    return row?.apiSecretHash || null
  }

  async listActiveOrganizationIds(): Promise<string[]> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const rows = await prisma.organization.findMany({
        where: { status: 'active', deletedAt: null },
        select: { id: true },
      })
      return rows.map((r) => r.id)
    }
    const db = readDb()
    return db.organizations.filter((o) => o.status === 'active').map((o) => o.id)
  }

  async createCommercialIntegration(
    organizationId: string,
    input: {
      marketplaceId: string
      name: string
      vendor: string
      category: string
      description: string
      enabled: boolean
      environment: 'production' | 'sandbox'
      syncInterval: '5m' | '15m' | '30m' | '1h' | '6h' | '24h' | 'manual'
      endpointLabel: string
      endpointUrl: string
      apiKeyLabel: string
      apiKey: string
      apiSecretLabel: string
      apiSecret: string
      dataSyncedLabel: string
    }
  ): Promise<PublicCommercialIntegration> {
    const secretMask = input.apiSecret
      ? `${input.apiSecret.slice(0, 4)}••••••••${input.apiSecret.slice(-3)}`
      : '••••••••'
    const apiSecretHash = input.apiSecret ? hashSecretSha256(input.apiSecret) : ''
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.commercialIntegration.create({
        data: {
          organizationId,
          marketplaceId: input.marketplaceId,
          name: input.name,
          vendor: input.vendor,
          category: input.category,
          description: input.description,
          enabled: input.enabled,
          environment: input.environment,
          syncInterval: input.syncInterval,
          endpointLabel: input.endpointLabel,
          endpointUrl: input.endpointUrl,
          apiKeyLabel: input.apiKeyLabel,
          apiKeyEncrypted: input.apiKey,
          apiSecretLabel: input.apiSecretLabel,
          apiSecretHash,
          secretMask,
          dataSyncedLabel: input.dataSyncedLabel,
          lastSyncStatus: 'idle',
          recentLogs: [],
        },
      })
      return mapPrismaCommercialIntegration(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const entity: CommercialIntegrationEntity = {
      id: crypto.randomUUID(),
      organizationId,
      marketplaceId: input.marketplaceId,
      name: input.name,
      vendor: input.vendor,
      category: input.category,
      description: input.description,
      enabled: input.enabled,
      environment: input.environment,
      syncInterval: input.syncInterval,
      endpointLabel: input.endpointLabel,
      endpointUrl: input.endpointUrl,
      apiKeyLabel: input.apiKeyLabel,
      apiKeyEncrypted: input.apiKey,
      apiSecretLabel: input.apiSecretLabel,
      apiSecretHash,
      secretMask,
      dataSyncedLabel: input.dataSyncedLabel,
      lastSyncAt: null,
      lastSyncStatus: 'idle',
      recentLogs: [],
      externalId: null,
      externalSource: null,
      externalSyncedAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.commercialIntegrations.push(entity)
    persistDb(db)
    return mapJsonCommercialIntegration(entity)
  }

  async updateCommercialIntegration(
    organizationId: string,
    id: string,
    patch: {
      enabled?: boolean
      environment?: 'production' | 'sandbox'
      syncInterval?: '5m' | '15m' | '30m' | '1h' | '6h' | '24h' | 'manual'
      endpointUrl?: string
      apiKey?: string
      apiSecret?: string
      lastSyncAt?: string | null
      lastSyncStatus?: 'idle' | 'success' | 'error'
      recentLogs?: Array<Record<string, unknown>>
    }
  ): Promise<PublicCommercialIntegration | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.commercialIntegration.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined
      const updated = await prisma.commercialIntegration.update({
        where: { id },
        data: {
          ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
          ...(patch.environment !== undefined ? { environment: patch.environment } : {}),
          ...(patch.syncInterval !== undefined ? { syncInterval: patch.syncInterval } : {}),
          ...(patch.endpointUrl !== undefined ? { endpointUrl: patch.endpointUrl } : {}),
          ...(patch.apiKey !== undefined ? { apiKeyEncrypted: patch.apiKey } : {}),
          ...(patch.apiSecret !== undefined
            ? {
                apiSecretHash: hashSecretSha256(patch.apiSecret),
                secretMask: `${patch.apiSecret.slice(0, 4)}••••••••${patch.apiSecret.slice(-3)}`,
              }
            : {}),
          ...(patch.lastSyncAt !== undefined
            ? { lastSyncAt: patch.lastSyncAt ? new Date(patch.lastSyncAt) : null }
            : {}),
          ...(patch.lastSyncStatus !== undefined ? { lastSyncStatus: patch.lastSyncStatus } : {}),
          ...(patch.recentLogs !== undefined
            ? { recentLogs: patch.recentLogs as Prisma.InputJsonValue }
            : {}),
        },
      })
      return mapPrismaCommercialIntegration(updated)
    }

    const db = readDb()
    const idx = db.commercialIntegrations.findIndex(
      (c) => c.organizationId === organizationId && c.id === id && !c.deletedAt
    )
    if (idx === -1) return undefined
    const curr = db.commercialIntegrations[idx]
    const updated: CommercialIntegrationEntity = {
      ...curr,
      enabled: patch.enabled ?? curr.enabled,
      environment: patch.environment ?? curr.environment,
      syncInterval: patch.syncInterval ?? curr.syncInterval,
      endpointUrl: patch.endpointUrl ?? curr.endpointUrl,
      apiKeyEncrypted: patch.apiKey ?? curr.apiKeyEncrypted,
      apiSecretHash: patch.apiSecret ? hashSecretSha256(patch.apiSecret) : curr.apiSecretHash,
      secretMask: patch.apiSecret
        ? `${patch.apiSecret.slice(0, 4)}••••••••${patch.apiSecret.slice(-3)}`
        : curr.secretMask,
      lastSyncAt: patch.lastSyncAt !== undefined ? patch.lastSyncAt : curr.lastSyncAt,
      lastSyncStatus: patch.lastSyncStatus ?? curr.lastSyncStatus,
      recentLogs: patch.recentLogs ?? curr.recentLogs,
      updatedAt: new Date().toISOString(),
    }
    db.commercialIntegrations[idx] = updated
    persistDb(db)
    return mapJsonCommercialIntegration(updated)
  }

  async softDeleteCommercialIntegration(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.commercialIntegration.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return false
      await prisma.commercialIntegration.update({ where: { id }, data: { deletedAt: new Date() } })
      return true
    }
    const db = readDb()
    const idx = db.commercialIntegrations.findIndex(
      (c) => c.organizationId === organizationId && c.id === id && !c.deletedAt
    )
    if (idx === -1) return false
    db.commercialIntegrations[idx] = { ...db.commercialIntegrations[idx], deletedAt: new Date().toISOString() }
    persistDb(db)
    return true
  }

  async listApiKeys(organizationId: string): Promise<PublicApiKeyView[]> {
    if (isPostgresEnabled()) {
      const res = await queryPg<PgApiKeyRow>(
        `
          SELECT id, organization_id, name, system_type, description, environment, role_id,
                 api_key_prefix, status, webhook_callback_url, ip_allowlist,
                 rate_limit_per_min, requests_count, last_used_at, recent_logs,
                 external_id, external_source, external_synced_at, created_at, updated_at
          FROM cfg_external_integrations
          WHERE organization_id = $1
          ORDER BY created_at DESC
        `,
        [organizationId]
      )
      return res.rows.map(mapPgApiKeyRow)
    }
    const db = readDb()
    return db.apiKeys
      .filter((k) => k.organizationId === organizationId)
      .map(mapJsonApiKey)
  }

  async findApiKeyById(organizationId: string, id: string): Promise<PublicApiKeyView | undefined> {
    if (isPostgresEnabled()) {
      const res = await queryPg<PgApiKeyRow>(
        `
          SELECT id, organization_id, name, system_type, description, environment, role_id,
                 api_key_prefix, status, webhook_callback_url, ip_allowlist,
                 rate_limit_per_min, requests_count, last_used_at, recent_logs,
                 external_id, external_source, external_synced_at, created_at, updated_at
          FROM cfg_external_integrations
          WHERE organization_id = $1 AND id = $2
          LIMIT 1
        `,
        [organizationId, id]
      )
      return res.rows[0] ? mapPgApiKeyRow(res.rows[0]) : undefined
    }
    const db = readDb()
    const found = db.apiKeys.find((k) => k.organizationId === organizationId && k.id === id)
    return found ? mapJsonApiKey(found) : undefined
  }

  async createCustomApiKey(
    organizationId: string,
    input: {
      name: string
      systemType: string
      description?: string
      environment: 'production' | 'sandbox'
      status?: 'active' | 'paused' | 'revoked'
      roleId: string
      webhookCallbackUrl?: string
      ipAllowlist?: string
      rateLimitPerMin: number
      externalId?: string | null
      externalSource?: string | null
    }
  ): Promise<{ record: PublicApiKeyView; plainSecret: string }> {
    const prefixTag = input.environment === 'production' ? 'live' : 'sbx'
    const token = crypto.randomBytes(20).toString('hex')
    const plainSecret = `nexus_${prefixTag}_${token}`
    const keyPrefix = plainSecret.slice(0, 16)
    const keyHash = hashSecretSha256(plainSecret)
    const cleanName = input.name.trim().slice(0, 140)
    const cleanSystem = input.systemType.trim().slice(0, 40)
    const cleanDesc = (input.description || '').trim().slice(0, 400)
    const status = input.status || 'active'
    const cleanWebhook = (input.webhookCallbackUrl || '').trim().slice(0, 300)
    const cleanIp = (input.ipAllowlist || '').trim().slice(0, 300)
    const externalId = input.externalId?.trim() || null
    const externalSource = externalId ? (input.externalSource?.trim() || cleanSystem.toLowerCase()) : null
    const externalSyncedAt = externalId ? new Date().toISOString() : null

    if (isPostgresEnabled()) {
      const id = crypto.randomUUID()
      const res = await queryPg<PgApiKeyRow>(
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
                    api_key_prefix, status, webhook_callback_url, ip_allowlist,
                    rate_limit_per_min, requests_count, last_used_at, recent_logs,
                    external_id, external_source, external_synced_at, created_at, updated_at
        `,
        [
          id,
          organizationId,
          cleanName,
          cleanSystem,
          cleanDesc,
          input.environment,
          status,
          input.roleId,
          keyPrefix,
          keyHash,
          cleanWebhook,
          cleanIp,
          input.rateLimitPerMin,
          externalId,
          externalSource,
          externalSyncedAt,
        ]
      )
      return { record: mapPgApiKeyRow(res.rows[0]), plainSecret }
    }

    const db = readDb()
    const now = new Date().toISOString()
    const entity: ExternalApiKeyRecord = {
      id: crypto.randomUUID(),
      organizationId,
      name: cleanName,
      externalSystem: cleanSystem,
      description: cleanDesc,
      environment: input.environment,
      roleId: input.roleId,
      keyPrefix,
      keyHash,
      status,
      webhookCallbackUrl: cleanWebhook,
      ipAllowlist: cleanIp,
      rateLimitPerMin: input.rateLimitPerMin,
      requestsCount: 0,
      lastUsedAt: null,
      recentLogs: [],
      externalId,
      externalSource,
      externalSyncedAt,
      createdAt: now,
      updatedAt: now,
    }
    db.apiKeys.unshift(entity)
    persistDb(db)
    return { record: mapJsonApiKey(entity), plainSecret }
  }

  async updateCustomApiKey(
    organizationId: string,
    id: string,
    patch: {
      name?: string
      systemType?: string
      description?: string
      environment?: 'production' | 'sandbox'
      status?: 'active' | 'paused' | 'revoked'
      roleId?: string
      webhookCallbackUrl?: string
      ipAllowlist?: string
      rateLimitPerMin?: number
    }
  ): Promise<PublicApiKeyView | undefined> {
    if (isPostgresEnabled()) {
      const existingRes = await queryPg<PgApiKeyRow>(
        `
          SELECT id, organization_id, name, system_type, description, environment, role_id,
                 api_key_prefix, status, webhook_callback_url, ip_allowlist,
                 rate_limit_per_min, requests_count, last_used_at, recent_logs,
                 external_id, external_source, external_synced_at, created_at, updated_at
          FROM cfg_external_integrations
          WHERE organization_id = $1 AND id = $2
          LIMIT 1
        `,
        [organizationId, id]
      )
      const existing = existingRes.rows[0]
      if (!existing) return undefined

      const res = await queryPg<PgApiKeyRow>(
        `
          UPDATE cfg_external_integrations
          SET name = $3,
              system_type = $4,
              description = $5,
              environment = $6,
              status = $7,
              role_id = $8,
              webhook_callback_url = $9,
              ip_allowlist = $10,
              rate_limit_per_min = $11,
              updated_at = NOW()
          WHERE organization_id = $1 AND id = $2
          RETURNING id, organization_id, name, system_type, description, environment, role_id,
                    api_key_prefix, status, webhook_callback_url, ip_allowlist,
                    rate_limit_per_min, requests_count, last_used_at, recent_logs,
                    external_id, external_source, external_synced_at, created_at, updated_at
        `,
        [
          organizationId,
          id,
          patch.name !== undefined ? patch.name.trim().slice(0, 140) : existing.name,
          patch.systemType !== undefined ? patch.systemType.trim().slice(0, 40) : existing.system_type,
          patch.description !== undefined ? patch.description.trim().slice(0, 400) : existing.description,
          patch.environment ?? existing.environment,
          patch.status ?? existing.status,
          patch.roleId ?? existing.role_id,
          patch.webhookCallbackUrl !== undefined
            ? patch.webhookCallbackUrl.trim().slice(0, 300)
            : existing.webhook_callback_url,
          patch.ipAllowlist !== undefined ? patch.ipAllowlist.trim().slice(0, 300) : existing.ip_allowlist,
          patch.rateLimitPerMin ?? existing.rate_limit_per_min,
        ]
      )
      return res.rows[0] ? mapPgApiKeyRow(res.rows[0]) : undefined
    }

    const db = readDb()
    const idx = db.apiKeys.findIndex((k) => k.organizationId === organizationId && k.id === id)
    if (idx === -1) return undefined
    const curr = db.apiKeys[idx]
    const updated: ExternalApiKeyRecord = {
      ...curr,
      name: patch.name !== undefined ? patch.name.trim().slice(0, 140) : curr.name,
      externalSystem: patch.systemType !== undefined ? patch.systemType.trim().slice(0, 40) : curr.externalSystem,
      description: patch.description !== undefined ? patch.description.trim().slice(0, 400) : curr.description,
      environment: patch.environment ?? curr.environment,
      status: patch.status ?? curr.status,
      roleId: patch.roleId ?? curr.roleId,
      webhookCallbackUrl:
        patch.webhookCallbackUrl !== undefined
          ? patch.webhookCallbackUrl.trim().slice(0, 300)
          : curr.webhookCallbackUrl,
      ipAllowlist: patch.ipAllowlist !== undefined ? patch.ipAllowlist.trim().slice(0, 300) : curr.ipAllowlist,
      rateLimitPerMin: patch.rateLimitPerMin ?? curr.rateLimitPerMin,
      updatedAt: new Date().toISOString(),
    }
    db.apiKeys[idx] = updated
    persistDb(db)
    return mapJsonApiKey(updated)
  }

  async rotateCustomApiKey(
    organizationId: string,
    id: string
  ): Promise<{ record: PublicApiKeyView; plainSecret: string } | undefined> {
    const existing = await this.findApiKeyById(organizationId, id)
    if (!existing) return undefined

    const prefixTag = existing.environment === 'production' ? 'live' : 'sbx'
    const token = crypto.randomBytes(20).toString('hex')
    const plainSecret = `nexus_${prefixTag}_${token}`
    const keyPrefix = plainSecret.slice(0, 16)
    const keyHash = hashSecretSha256(plainSecret)
    const nextStatus: 'active' | 'paused' | 'revoked' =
      existing.status === 'revoked' ? 'active' : existing.status

    if (isPostgresEnabled()) {
      const res = await queryPg<PgApiKeyRow>(
        `
          UPDATE cfg_external_integrations
          SET api_key_prefix = $3,
              api_key_hash = $4,
              status = $5,
              updated_at = NOW()
          WHERE organization_id = $1 AND id = $2
          RETURNING id, organization_id, name, system_type, description, environment, role_id,
                    api_key_prefix, status, webhook_callback_url, ip_allowlist,
                    rate_limit_per_min, requests_count, last_used_at, recent_logs,
                    external_id, external_source, external_synced_at, created_at, updated_at
        `,
        [organizationId, id, keyPrefix, keyHash, nextStatus]
      )
      return res.rows[0] ? { record: mapPgApiKeyRow(res.rows[0]), plainSecret } : undefined
    }

    const db = readDb()
    const idx = db.apiKeys.findIndex((k) => k.organizationId === organizationId && k.id === id)
    if (idx === -1) return undefined
    const updated: ExternalApiKeyRecord = {
      ...db.apiKeys[idx],
      keyPrefix,
      keyHash,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    }
    db.apiKeys[idx] = updated
    persistDb(db)
    return { record: mapJsonApiKey(updated), plainSecret }
  }

  async deleteCustomApiKey(organizationId: string, id: string): Promise<boolean> {
    if (isPostgresEnabled()) {
      const res = await queryPg(
        `DELETE FROM cfg_external_integrations WHERE organization_id = $1 AND id = $2`,
        [organizationId, id]
      )
      return (res.rowCount ?? 0) > 0
    }
    const db = readDb()
    const before = db.apiKeys.length
    db.apiKeys = db.apiKeys.filter((k) => !(k.organizationId === organizationId && k.id === id))
    if (db.apiKeys.length === before) return false
    persistDb(db)
    return true
  }

  async appendCustomApiKeyLog(
    organizationId: string,
    id: string,
    logEntry: Record<string, unknown>,
    incrementCount = true
  ): Promise<PublicApiKeyView | undefined> {
    const now = new Date().toISOString()
    if (isPostgresEnabled()) {
      const res = await queryPg<PgApiKeyRow>(
        `
          UPDATE cfg_external_integrations
          SET requests_count = requests_count + $4,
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
          RETURNING id, organization_id, name, system_type, description, environment, role_id,
                    api_key_prefix, status, webhook_callback_url, ip_allowlist,
                    rate_limit_per_min, requests_count, last_used_at, recent_logs,
                    external_id, external_source, external_synced_at, created_at, updated_at
        `,
        [organizationId, id, JSON.stringify(logEntry), incrementCount ? 1 : 0]
      )
      return res.rows[0] ? mapPgApiKeyRow(res.rows[0]) : undefined
    }

    const db = readDb()
    const idx = db.apiKeys.findIndex((k) => k.organizationId === organizationId && k.id === id)
    if (idx === -1) return undefined
    const curr = db.apiKeys[idx]
    const prevLogs = Array.isArray(curr.recentLogs) ? curr.recentLogs : []
    const updated: ExternalApiKeyRecord = {
      ...curr,
      requestsCount: (curr.requestsCount ?? 0) + (incrementCount ? 1 : 0),
      lastUsedAt: now,
      recentLogs: [logEntry, ...prevLogs].slice(0, 25),
      updatedAt: now,
    }
    db.apiKeys[idx] = updated
    persistDb(db)
    return mapJsonApiKey(updated)
  }

  async clearIntegrationLogs(organizationId: string, integrationId: string | 'all'): Promise<void> {
    if (integrationId === 'all') {
      if (isPostgresEnabled()) {
        await queryPg(
          `UPDATE cfg_external_integrations SET recent_logs = '[]'::jsonb, updated_at = NOW() WHERE organization_id = $1`,
          [organizationId]
        )
      } else {
        const db = readDb()
        const now = new Date().toISOString()
        db.apiKeys = db.apiKeys.map((k) =>
          k.organizationId === organizationId ? { ...k, recentLogs: [], updatedAt: now } : k
        )
        persistDb(db)
      }

      const prisma = await getPrismaClientReady()
      if (prisma) {
        await prisma.commercialIntegration.updateMany({
          where: { organizationId, deletedAt: null },
          data: { recentLogs: [] },
        })
      } else {
        const db = readDb()
        const now = new Date().toISOString()
        db.commercialIntegrations = db.commercialIntegrations.map((c) =>
          c.organizationId === organizationId && !c.deletedAt
            ? { ...c, recentLogs: [], updatedAt: now }
            : c
        )
        persistDb(db)
      }
      return
    }

    if (isPostgresEnabled()) {
      await queryPg(
        `UPDATE cfg_external_integrations SET recent_logs = '[]'::jsonb, updated_at = NOW() WHERE organization_id = $1 AND id = $2`,
        [organizationId, integrationId]
      )
    } else {
      const db = readDb()
      const idx = db.apiKeys.findIndex(
        (k) => k.organizationId === organizationId && k.id === integrationId
      )
      if (idx !== -1) {
        db.apiKeys[idx] = { ...db.apiKeys[idx], recentLogs: [], updatedAt: new Date().toISOString() }
        persistDb(db)
      }
    }

    const prisma = await getPrismaClientReady()
    if (prisma) {
      await prisma.commercialIntegration.updateMany({
        where: { organizationId, id: integrationId, deletedAt: null },
        data: { recentLogs: [] },
      })
    } else {
      const db = readDb()
      const idx = db.commercialIntegrations.findIndex(
        (c) => c.organizationId === organizationId && c.id === integrationId && !c.deletedAt
      )
      if (idx !== -1) {
        db.commercialIntegrations[idx] = {
          ...db.commercialIntegrations[idx],
          recentLogs: [],
          updatedAt: new Date().toISOString(),
        }
        persistDb(db)
      }
    }
  }

  async updateApiKeyStatus(
    organizationId: string,
    id: string,
    status: 'active' | 'paused' | 'revoked'
  ): Promise<PublicApiKeyView | undefined> {
    if (isPostgresEnabled()) {
      const res = await queryPg<PgApiKeyRow>(
        `
          UPDATE cfg_external_integrations
          SET status = $3, updated_at = NOW()
          WHERE organization_id = $1 AND id = $2
          RETURNING id, organization_id, name, system_type, description, environment, role_id,
                    api_key_prefix, status, webhook_callback_url, ip_allowlist,
                    rate_limit_per_min, requests_count, last_used_at, recent_logs,
                    external_id, external_source, external_synced_at, created_at, updated_at
        `,
        [organizationId, id, status]
      )
      return res.rows[0] ? mapPgApiKeyRow(res.rows[0]) : undefined
    }
    const db = readDb()
    const idx = db.apiKeys.findIndex((k) => k.organizationId === organizationId && k.id === id)
    if (idx === -1) return undefined
    db.apiKeys[idx] = { ...db.apiKeys[idx], status, updatedAt: new Date().toISOString() }
    persistDb(db)
    return mapJsonApiKey(db.apiKeys[idx])
  }

  // --------------------------------------------------------------------------
  // Support Tickets
  // --------------------------------------------------------------------------
  async listTickets(
    organizationId: string,
    query: PaginationQuery,
    filters: { status?: string; priority?: string }
  ): Promise<PaginatedResult<SupportTicketEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const where: Prisma.SupportTicketWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource } : {}),
        ...(query.externalId ? { externalId: query.externalId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.priority ? { priority: filters.priority } : {}),
        ...(query.search.trim()
          ? {
              OR: [
                { code: { contains: query.search.trim(), mode: 'insensitive' } },
                { subject: { contains: query.search.trim(), mode: 'insensitive' } },
                { moduleName: { contains: query.search.trim(), mode: 'insensitive' } },
                { requesterName: { contains: query.search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      }
      const [totalItems, rows] = await Promise.all([
        prisma.supportTicket.count({ where }),
        prisma.supportTicket.findMany({
          where,
          orderBy: { createdAt: query.sortDir },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ])
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      return {
        data: rows.map(mapPrismaTicket),
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: query.page < totalPages,
          hasPrev: query.page > 1,
          requestId: '',
        },
      }
    }

    const db = readDb()
    let rows = db.supportTickets.filter((t) => t.organizationId === organizationId)
    if (filters.status) rows = rows.filter((t) => t.status === filters.status)
    if (filters.priority) rows = rows.filter((t) => t.priority === filters.priority)

    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      '',
      ['code', 'subject', 'moduleName', 'requesterName']
    ) as unknown as PaginatedResult<SupportTicketEntity>
  }

  async findTicketById(organizationId: string, id: string): Promise<SupportTicketEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.supportTicket.findFirst({ where: { id, organizationId, deletedAt: null } })
      return row ? mapPrismaTicket(row) : undefined
    }
    const db = readDb()
    return db.supportTickets.find((t) => t.organizationId === organizationId && t.id === id && !t.deletedAt)
  }

  async findTicketByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<SupportTicketEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.supportTicket.findFirst({
        where: { organizationId, externalSource, externalId, deletedAt: null },
      })
      return row ? mapPrismaTicket(row) : undefined
    }
    const db = readDb()
    return db.supportTickets.find(
      (t) =>
        t.organizationId === organizationId &&
        t.externalSource === externalSource &&
        t.externalId === externalId &&
        !t.deletedAt
    )
  }

  async createTicket(
    organizationId: string,
    data: Omit<SupportTicketEntity, 'id' | 'organizationId' | 'code' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<SupportTicketEntity> {
    const year = new Date().getUTCFullYear()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx) => {
        const seqRows = await tx.$queryRaw<Array<{ current_value: number }>>`
          INSERT INTO sys_folio_sequences (organization_id, prefix, fiscal_year, current_value)
          VALUES (${organizationId}::uuid, 'SOP', ${year}, 105)
          ON CONFLICT (organization_id, prefix, fiscal_year)
          DO UPDATE SET current_value = GREATEST(sys_folio_sequences.current_value + 1, 105)
          RETURNING current_value
        `
        const code = `SOP-${year}-${String(seqRows[0]?.current_value ?? 105).padStart(3, '0')}`
        return tx.supportTicket.create({
          data: {
            organizationId,
            code,
            subject: data.subject,
            moduleName: data.moduleName,
            priority: data.priority,
            status: data.status,
            requesterName: data.requesterName,
            requesterUserId: data.requesterUserId,
            description: data.description,
            notes: data.notes as unknown as Prisma.InputJsonValue,
            externalId: data.externalId,
            externalSource: data.externalSource,
            externalSyncedAt: data.externalSyncedAt ? new Date(data.externalSyncedAt) : null,
          },
        })
      })
      return mapPrismaTicket(created)
    }

    const db = readDb()
    const seqKey = `${organizationId}:SOP:${year}`
    const nextSeq = Math.max((db.folioSequences[seqKey] || 104) + 1, 105)
    db.folioSequences[seqKey] = nextSeq
    const code = `SOP-${year}-${String(nextSeq).padStart(3, '0')}`
    const now = new Date().toISOString()
    const entity: SupportTicketEntity = {
      id: crypto.randomUUID(),
      organizationId,
      code,
      ...data,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.supportTickets.unshift(entity)
    persistDb(db)
    return entity
  }

  async updateTicket(
    organizationId: string,
    id: string,
    patch: Partial<SupportTicketEntity>
  ): Promise<SupportTicketEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.supportTicket.findFirst({ where: { id, organizationId, deletedAt: null } })
      if (!existing) return undefined
      const updated = await prisma.supportTicket.update({
        where: { id },
        data: {
          ...(patch.subject !== undefined ? { subject: patch.subject } : {}),
          ...(patch.moduleName !== undefined ? { moduleName: patch.moduleName } : {}),
          ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes as unknown as Prisma.InputJsonValue } : {}),
        },
      })
      return mapPrismaTicket(updated)
    }
    const db = readDb()
    const idx = db.supportTickets.findIndex(
      (t) => t.organizationId === organizationId && t.id === id && !t.deletedAt
    )
    if (idx === -1) return undefined
    const updated: SupportTicketEntity = {
      ...db.supportTickets[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    }
    db.supportTickets[idx] = updated
    persistDb(db)
    return updated
  }

  async softDeleteTicket(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.supportTicket.findFirst({ where: { id, organizationId, deletedAt: null } })
      if (!existing) return false
      await prisma.supportTicket.update({ where: { id }, data: { deletedAt: new Date() } })
      return true
    }
    const db = readDb()
    const idx = db.supportTickets.findIndex(
      (t) => t.organizationId === organizationId && t.id === id && !t.deletedAt
    )
    if (idx === -1) return false
    db.supportTickets[idx] = { ...db.supportTickets[idx], deletedAt: new Date().toISOString() }
    persistDb(db)
    return true
  }

  // --------------------------------------------------------------------------
  // Account Refresh / Formateo de Cuenta (Preserva Datos Maestros)
  // --------------------------------------------------------------------------
  static readonly TRANSACTIONAL_ENTITY_TYPES: readonly string[] = [
    'payroll_run',
    'opportunity',
    'activity',
    'quote',
    'sales_order',
    'sales_invoice',
    'customer_return',
    'purchase_requisition',
    'purchase_order',
    'reception',
    'supplier_bill',
    'supplier_return',
    'inventory_item',
    'stock_movement',
    'inventory_transfer',
    'shipment',
    'receivable',
    'payable',
    'payment_transaction',
    'ebp_batch',
    'expense',
    'expense_budget',
    'recurring_expense',
    'support_ticket',
  ]

  static readonly TRANSACTIONAL_FOLIO_PREFIXES: readonly string[] = [
    'COT',
    'PED',
    'FAC',
    'DCL',
    'REQ',
    'OC',
    'REC',
    'FPR',
    'DPR',
    'MOV',
    'TRS',
    'ENV',
    'CXC',
    'CXP',
    'PAG',
    'COB',
    'EBP',
    'GAS',
    'NOM',
    'SOP',
    'OPP',
    'ACT',
  ]

  async getAccountRefreshSnapshot(organizationId: string): Promise<{
    wipedSections: Array<{
      key: string
      label: string
      description: string
      totalCount: number
      recordTypes: Array<{ id: string; label: string; count: number }>
    }>
    preservedMasterSections: Array<{
      key: string
      label: string
      description: string
      totalCount: number
      recordTypes: Array<{ id: string; label: string; count: number }>
    }>
    totalTransactionalRecords: number
    totalMasterRecords: number
  }> {
    let counts: Record<string, number> = {}

    if (isPostgresEnabled()) {
      const res = await queryPg<{
        crm_opportunities: number
        crm_activities: number
        sal_quotes: number
        sal_orders: number
        sal_invoices: number
        sal_customer_returns: number
        pur_requisitions: number
        pur_orders: number
        pur_receptions: number
        pur_supplier_bills: number
        pur_supplier_returns: number
        ops_inventory: number
        ops_stock_movements: number
        ops_transfers: number
        ops_shipments: number
        crm_payroll_runs: number
        fin_receivables: number
        fin_payables: number
        fin_ebp_batches: number
        fin_payment_transactions: number
        exp_expenses: number
        exp_budgets: number
        exp_recurring_templates: number
        sup_tickets: number
        ntf_delivery_logs: number
        obj_attachments_tx: number
        int_external_mappings_tx: number
        audit_logs: number
        sys_idempotency_keys: number
        sys_folio_sequences_tx: number
        core_users: number
        cfg_roles: number
        admin_subsidiaries: number
        admin_departments: number
        admin_locations: number
        ops_warehouses: number
        crm_clients: number
        crm_suppliers: number
        crm_employees: number
        sal_catalog_items: number
        fin_chart_accounts: number
        fin_bank_accounts: number
        fin_bank_format_packs: number
        cfg_commercial_integrations: number
        cfg_external_integrations: number
      }>(
        `
          SELECT
            (SELECT COUNT(*)::int FROM crm_opportunities WHERE organization_id = $1 AND deleted_at IS NULL) AS crm_opportunities,
            (SELECT COUNT(*)::int FROM crm_activities WHERE organization_id = $1 AND deleted_at IS NULL) AS crm_activities,
            (SELECT COUNT(*)::int FROM sal_quotes WHERE organization_id = $1 AND deleted_at IS NULL) AS sal_quotes,
            (SELECT COUNT(*)::int FROM sal_orders WHERE organization_id = $1 AND deleted_at IS NULL) AS sal_orders,
            (SELECT COUNT(*)::int FROM sal_invoices WHERE organization_id = $1 AND deleted_at IS NULL) AS sal_invoices,
            (SELECT COUNT(*)::int FROM sal_customer_returns WHERE organization_id = $1 AND deleted_at IS NULL) AS sal_customer_returns,
            (SELECT COUNT(*)::int FROM pur_requisitions WHERE organization_id = $1 AND deleted_at IS NULL) AS pur_requisitions,
            (SELECT COUNT(*)::int FROM pur_orders WHERE organization_id = $1 AND deleted_at IS NULL) AS pur_orders,
            (SELECT COUNT(*)::int FROM pur_receptions WHERE organization_id = $1) AS pur_receptions,
            (SELECT COUNT(*)::int FROM pur_supplier_bills WHERE organization_id = $1 AND deleted_at IS NULL) AS pur_supplier_bills,
            (SELECT COUNT(*)::int FROM pur_supplier_returns WHERE organization_id = $1 AND deleted_at IS NULL) AS pur_supplier_returns,
            (SELECT COUNT(*)::int FROM ops_inventory WHERE organization_id = $1 AND deleted_at IS NULL) AS ops_inventory,
            (SELECT COUNT(*)::int FROM ops_stock_movements WHERE organization_id = $1) AS ops_stock_movements,
            (SELECT COUNT(*)::int FROM ops_transfers WHERE organization_id = $1 AND deleted_at IS NULL) AS ops_transfers,
            (SELECT COUNT(*)::int FROM ops_shipments WHERE organization_id = $1 AND deleted_at IS NULL) AS ops_shipments,
            (SELECT COUNT(*)::int FROM crm_payroll_runs WHERE organization_id = $1 AND deleted_at IS NULL) AS crm_payroll_runs,
            (SELECT COUNT(*)::int FROM fin_receivables WHERE organization_id = $1 AND deleted_at IS NULL) AS fin_receivables,
            (SELECT COUNT(*)::int FROM fin_payables WHERE organization_id = $1 AND deleted_at IS NULL) AS fin_payables,
            (SELECT COUNT(*)::int FROM fin_ebp_batches WHERE organization_id = $1 AND deleted_at IS NULL) AS fin_ebp_batches,
            (SELECT COUNT(*)::int FROM fin_payment_transactions WHERE organization_id = $1 AND deleted_at IS NULL) AS fin_payment_transactions,
            (SELECT COUNT(*)::int FROM exp_expenses WHERE organization_id = $1 AND deleted_at IS NULL) AS exp_expenses,
            (SELECT COUNT(*)::int FROM exp_budgets WHERE organization_id = $1 AND deleted_at IS NULL) AS exp_budgets,
            (SELECT COUNT(*)::int FROM exp_recurring_templates WHERE organization_id = $1 AND deleted_at IS NULL) AS exp_recurring_templates,
            (SELECT COUNT(*)::int FROM sup_tickets WHERE organization_id = $1 AND deleted_at IS NULL) AS sup_tickets,
            (SELECT COUNT(*)::int FROM ntf_delivery_logs WHERE organization_id = $1) AS ntf_delivery_logs,
            (SELECT COUNT(*)::int FROM obj_attachments WHERE organization_id = $1 AND entity_type = ANY($2::text[])) AS obj_attachments_tx,
            (SELECT COUNT(*)::int FROM int_external_id_mappings WHERE organization_id = $1 AND entity_type = ANY($2::text[])) AS int_external_mappings_tx,
            (SELECT COUNT(*)::int FROM audit_logs WHERE organization_id = $1) AS audit_logs,
            (SELECT COUNT(*)::int FROM sys_idempotency_keys WHERE organization_id = $1) AS sys_idempotency_keys,
            (SELECT COUNT(*)::int FROM sys_folio_sequences WHERE organization_id = $1 AND prefix = ANY($3::text[])) AS sys_folio_sequences_tx,
            (SELECT COUNT(*)::int FROM core_organization_memberships WHERE organization_id = $1 AND deleted_at IS NULL) AS core_users,
            (SELECT COUNT(*)::int FROM cfg_roles WHERE organization_id = $1 AND deleted_at IS NULL) AS cfg_roles,
            (SELECT COUNT(*)::int FROM admin_subsidiaries WHERE organization_id = $1 AND deleted_at IS NULL) AS admin_subsidiaries,
            (SELECT COUNT(*)::int FROM admin_departments WHERE organization_id = $1 AND deleted_at IS NULL) AS admin_departments,
            (SELECT COUNT(*)::int FROM admin_locations WHERE organization_id = $1 AND deleted_at IS NULL) AS admin_locations,
            (SELECT COUNT(*)::int FROM ops_warehouses WHERE organization_id = $1 AND deleted_at IS NULL) AS ops_warehouses,
            (SELECT COUNT(*)::int FROM crm_clients WHERE organization_id = $1 AND deleted_at IS NULL) AS crm_clients,
            (SELECT COUNT(*)::int FROM crm_suppliers WHERE organization_id = $1 AND deleted_at IS NULL) AS crm_suppliers,
            (SELECT COUNT(*)::int FROM crm_employees WHERE organization_id = $1 AND deleted_at IS NULL) AS crm_employees,
            (SELECT COUNT(*)::int FROM sal_catalog_items WHERE organization_id = $1 AND deleted_at IS NULL) AS sal_catalog_items,
            (SELECT COUNT(*)::int FROM fin_chart_accounts WHERE organization_id = $1 AND deleted_at IS NULL) AS fin_chart_accounts,
            (SELECT COUNT(*)::int FROM fin_bank_accounts WHERE organization_id = $1 AND deleted_at IS NULL) AS fin_bank_accounts,
            (SELECT COUNT(*)::int FROM fin_bank_format_packs WHERE organization_id = $1 AND deleted_at IS NULL) AS fin_bank_format_packs,
            (SELECT COUNT(*)::int FROM cfg_commercial_integrations WHERE organization_id = $1 AND deleted_at IS NULL) AS cfg_commercial_integrations,
            (SELECT COUNT(*)::int FROM cfg_external_integrations WHERE organization_id = $1) AS cfg_external_integrations
        `,
        [
          organizationId,
          ConfiguracionRepository.TRANSACTIONAL_ENTITY_TYPES,
          ConfiguracionRepository.TRANSACTIONAL_FOLIO_PREFIXES,
        ]
      )
      counts = (res.rows[0] || {}) as unknown as Record<string, number>
    } else {
      const db = readDb()
      const txEntitySet = new Set(ConfiguracionRepository.TRANSACTIONAL_ENTITY_TYPES)
      const txPrefixSet = new Set(ConfiguracionRepository.TRANSACTIONAL_FOLIO_PREFIXES)
      const countActive = <T extends { organizationId: string; deletedAt?: string | null }>(list: T[]) =>
        list.filter((r) => r.organizationId === organizationId && !r.deletedAt).length
      const countOrg = <T extends { organizationId: string }>(list: T[]) =>
        list.filter((r) => r.organizationId === organizationId).length

      counts = {
        crm_opportunities: countActive(db.opportunities),
        crm_activities: countActive(db.crmActivities),
        sal_quotes: countActive(db.quotes),
        sal_orders: countActive(db.orders),
        sal_invoices: countActive(db.salesInvoices),
        sal_customer_returns: countActive(db.customerReturns),
        pur_requisitions: countActive(db.purchaseRequisitions),
        pur_orders: countActive(db.purchaseOrders),
        pur_receptions: countOrg(db.purchaseReceptions),
        pur_supplier_bills: countActive(db.supplierBills),
        pur_supplier_returns: countActive(db.supplierReturns),
        ops_inventory: countActive(db.inventoryItems),
        ops_stock_movements: countOrg(db.stockMovements),
        ops_transfers: countActive(db.transfers),
        ops_shipments: countActive(db.shipments),
        crm_payroll_runs: countActive(db.payrollRuns),
        fin_receivables: countActive(db.receivables),
        fin_payables: countActive(db.payables),
        fin_ebp_batches: countActive(db.ebpBatches),
        fin_payment_transactions: countActive(db.paymentTransactions),
        exp_expenses: countActive(db.expenses),
        exp_budgets: countActive(db.expenseBudgets),
        exp_recurring_templates: countActive(db.recurringExpenses),
        sup_tickets: countActive(db.supportTickets),
        ntf_delivery_logs: countOrg(db.notificationDeliveryLogs),
        obj_attachments_tx: db.attachments.filter(
          (a) => a.organizationId === organizationId && txEntitySet.has(a.entityType)
        ).length,
        int_external_mappings_tx: db.externalMappings.filter(
          (m) => m.organizationId === organizationId && txEntitySet.has(m.entityType)
        ).length,
        audit_logs: countOrg(db.auditLogs),
        sys_idempotency_keys: countOrg(db.idempotencyKeys),
        sys_folio_sequences_tx: Object.keys(db.folioSequences).filter((k) => {
          const [orgPart, prefixPart] = k.split(':')
          return orgPart === organizationId && Boolean(prefixPart && txPrefixSet.has(prefixPart))
        }).length,
        core_users: db.users.filter((u) => u.organizationIds.includes(organizationId)).length,
        cfg_roles: countActive(db.roles),
        admin_subsidiaries: countActive(db.subsidiaries),
        admin_departments: countActive(db.departments),
        admin_locations: countActive(db.locations),
        ops_warehouses: countActive(db.warehouses),
        crm_clients: countActive(db.clients),
        crm_suppliers: countActive(db.vendors),
        crm_employees: countActive(db.employees),
        sal_catalog_items: countActive(db.catalogItems),
        fin_chart_accounts: countActive(db.chartAccounts),
        fin_bank_accounts: countActive(db.bankAccounts),
        fin_bank_format_packs: countActive(db.ebpFormatPacks),
        cfg_commercial_integrations: countActive(db.commercialIntegrations),
        cfg_external_integrations: countOrg(db.apiKeys),
      }
    }

    const n = (k: string) => Number(counts[k] || 0)
    const buildSection = (
      key: string,
      label: string,
      description: string,
      recordTypes: Array<{ id: string; label: string; count: number }>
    ) => ({
      key,
      label,
      description,
      recordTypes,
      totalCount: recordTypes.reduce((sum, item) => sum + item.count, 0),
    })

    const wipedSections = [
      buildSection(
        'crm_pipeline',
        'CRM Comercial y Seguimiento',
        'Embudo comercial, tratos en negociación y tareas de seguimiento.',
        [
          { id: 'crm_opportunities', label: 'Oportunidades CRM', count: n('crm_opportunities') },
          { id: 'crm_activities', label: 'Actividades y seguimientos', count: n('crm_activities') },
        ]
      ),
      buildSection(
        'sales',
        'Ventas y Facturación',
        'Todo el ciclo comercial de cotizaciones, pedidos, facturas emitidas y devoluciones.',
        [
          { id: 'sal_quotes', label: 'Cotizaciones', count: n('sal_quotes') },
          { id: 'sal_orders', label: 'Pedidos de venta', count: n('sal_orders') },
          { id: 'sal_invoices', label: 'Facturas de venta', count: n('sal_invoices') },
          { id: 'sal_customer_returns', label: 'Devoluciones de clientes', count: n('sal_customer_returns') },
        ]
      ),
      buildSection(
        'purchases',
        'Compras y Abastecimiento',
        'Requisiciones internas, órdenes de compra, recepciones, facturas y devoluciones a proveedor.',
        [
          { id: 'pur_requisitions', label: 'Requisiciones', count: n('pur_requisitions') },
          { id: 'pur_orders', label: 'Órdenes de compra', count: n('pur_orders') },
          { id: 'pur_receptions', label: 'Recepciones de mercancía', count: n('pur_receptions') },
          { id: 'pur_supplier_bills', label: 'Facturas de proveedores', count: n('pur_supplier_bills') },
          { id: 'pur_supplier_returns', label: 'Devoluciones a proveedores', count: n('pur_supplier_returns') },
        ]
      ),
      buildSection(
        'operations',
        'Operaciones e Inventario',
        'Existencias actuales por almacén, kardex de movimientos, traslados y embarques.',
        [
          { id: 'ops_inventory', label: 'Existencias de inventario por almacén', count: n('ops_inventory') },
          { id: 'ops_stock_movements', label: 'Movimientos / Kardex de inventario', count: n('ops_stock_movements') },
          { id: 'ops_transfers', label: 'Traslados entre almacenes', count: n('ops_transfers') },
          { id: 'ops_shipments', label: 'Entregas y embarques', count: n('ops_shipments') },
        ]
      ),
      buildSection(
        'payroll',
        'Nómina',
        'Corridas de nómina, cálculos y recibos emitidos (conservando empleados).',
        [{ id: 'crm_payroll_runs', label: 'Corridas y recibos de nómina', count: n('crm_payroll_runs') }]
      ),
      buildSection(
        'finance',
        'Finanzas y Tesorería Transaccional',
        'Cuentas por cobrar/pagar, movimientos bancarios y lotes EBP; reinicia saldos contables y bancarios a $0.00.',
        [
          { id: 'fin_receivables', label: 'Cuentas por cobrar (CxC)', count: n('fin_receivables') },
          { id: 'fin_payables', label: 'Cuentas por pagar (CxP)', count: n('fin_payables') },
          { id: 'fin_ebp_batches', label: 'Lotes de dispersión bancaria (EBP)', count: n('fin_ebp_batches') },
          { id: 'fin_payment_transactions', label: 'Cobros, pagos y movimientos bancarios', count: n('fin_payment_transactions') },
        ]
      ),
      buildSection(
        'expenses',
        'Gastos y Presupuestos',
        'Pólizas de gastos, límites presupuestales y plantillas de gastos recurrentes.',
        [
          { id: 'exp_expenses', label: 'Pólizas de gastos', count: n('exp_expenses') },
          { id: 'exp_budgets', label: 'Presupuestos mensuales', count: n('exp_budgets') },
          { id: 'exp_recurring_templates', label: 'Plantillas de gastos recurrentes', count: n('exp_recurring_templates') },
        ]
      ),
      buildSection(
        'support_and_logs',
        'Soporte, Bitácoras y Secuencias Operativas',
        'Tickets de soporte, historial de envíos, adjuntos operativos, auditoría previa y contadores de folios.',
        [
          { id: 'sup_tickets', label: 'Tickets de soporte', count: n('sup_tickets') },
          { id: 'ntf_delivery_logs', label: 'Historial de envíos (Email / Push)', count: n('ntf_delivery_logs') },
          { id: 'obj_attachments_tx', label: 'Adjuntos de documentos operativos', count: n('obj_attachments_tx') },
          { id: 'int_external_mappings_tx', label: 'Mapeos externos de transacciones', count: n('int_external_mappings_tx') },
          { id: 'audit_logs', label: 'Bitácora de auditoría previa', count: n('audit_logs') },
          { id: 'sys_folio_sequences_tx', label: 'Contadores de folios operativos', count: n('sys_folio_sequences_tx') },
          { id: 'sys_idempotency_keys', label: 'Llaves de idempotencia HTTP', count: n('sys_idempotency_keys') },
        ]
      ),
    ]

    const preservedMasterSections = [
      buildSection(
        'identity_and_settings',
        'Empresa, Usuarios, Seguridad y Roles',
        'Organización, credenciales 2FA/FIDO2, usuarios, perfiles RBAC e integraciones configuradas.',
        [
          { id: 'core_users', label: 'Usuarios y membresías', count: n('core_users') },
          { id: 'cfg_roles', label: 'Roles y permisos RBAC', count: n('cfg_roles') },
          {
            id: 'cfg_integrations',
            label: 'Integraciones y API keys',
            count: n('cfg_commercial_integrations') + n('cfg_external_integrations'),
          },
        ]
      ),
      buildSection(
        'org_structure',
        'Estructura Administrativa y Almacenes',
        'Subsidiarias, departamentos, ubicaciones físicas y almacenes.',
        [
          { id: 'admin_subsidiaries', label: 'Subsidiarias', count: n('admin_subsidiaries') },
          { id: 'admin_departments', label: 'Departamentos', count: n('admin_departments') },
          { id: 'admin_locations', label: 'Ubicaciones físicas', count: n('admin_locations') },
          { id: 'ops_warehouses', label: 'Almacenes', count: n('ops_warehouses') },
        ]
      ),
      buildSection(
        'master_catalogs',
        'Directorios y Catálogos Maestros',
        'Clientes, proveedores (con asignaciones multi-subsidiaria y cuentas), empleados, productos y catálogo base.',
        [
          { id: 'crm_clients', label: 'Clientes', count: n('crm_clients') },
          { id: 'crm_suppliers', label: 'Proveedores y cuentas bancarias', count: n('crm_suppliers') },
          { id: 'crm_employees', label: 'Empleados', count: n('crm_employees') },
          { id: 'sal_catalog_items', label: 'Productos y servicios', count: n('sal_catalog_items') },
          { id: 'fin_chart_accounts', label: 'Cuentas contables (saldo reiniciado a 0)', count: n('fin_chart_accounts') },
          { id: 'fin_bank_accounts', label: 'Cuentas bancarias (saldo reiniciado a 0)', count: n('fin_bank_accounts') },
          { id: 'fin_bank_format_packs', label: 'Formatos bancarios EBP', count: n('fin_bank_format_packs') },
        ]
      ),
    ]

    const totalTransactionalRecords = wipedSections.reduce((sum, s) => sum + s.totalCount, 0)
    const totalMasterRecords = preservedMasterSections.reduce((sum, s) => sum + s.totalCount, 0)

    return {
      wipedSections,
      preservedMasterSections,
      totalTransactionalRecords,
      totalMasterRecords,
    }
  }

  async executeAccountRefreshWipe(
    organizationId: string,
    params: {
      actorUserId: string
      actorName: string
      actorEmail: string
    }
  ): Promise<{
    wipedAt: string
    totalDeletedRecords: number
    deletedByTable: Record<string, number>
    resetMasterBalances: { bankAccounts: number; chartAccounts: number }
  }> {
    const wipedAt = new Date().toISOString()
    const deletedByTable: Record<string, number> = {}
    let bankAccountsReset = 0
    let chartAccountsReset = 0

    if (isPostgresEnabled()) {
      await withPgTransaction(organizationId, async (client) => {
        const del = async (key: string, sql: string, values: unknown[] = [organizationId]) => {
          const r = await client.query(sql, values)
          deletedByTable[key] = r.rowCount ?? 0
        }

        // Strict FK-safe transactional wipe order
        await del('fin_payment_transactions', `DELETE FROM fin_payment_transactions WHERE organization_id = $1`)
        await del('fin_ebp_batches', `DELETE FROM fin_ebp_batches WHERE organization_id = $1`)
        await del('fin_receivables', `DELETE FROM fin_receivables WHERE organization_id = $1`)
        await del('fin_payables', `DELETE FROM fin_payables WHERE organization_id = $1`)
        await del('sal_customer_returns', `DELETE FROM sal_customer_returns WHERE organization_id = $1`)
        await del('sal_invoices', `DELETE FROM sal_invoices WHERE organization_id = $1`)
        await del('ops_shipments', `DELETE FROM ops_shipments WHERE organization_id = $1`)
        await del('sal_orders', `DELETE FROM sal_orders WHERE organization_id = $1`)
        await del('sal_quotes', `DELETE FROM sal_quotes WHERE organization_id = $1`)
        await del('pur_supplier_returns', `DELETE FROM pur_supplier_returns WHERE organization_id = $1`)
        // pur_receptions has ON DELETE RESTRICT on purchase_order_id -> pur_orders(id)
        await del('pur_receptions', `DELETE FROM pur_receptions WHERE organization_id = $1`)
        await del('pur_supplier_bills', `DELETE FROM pur_supplier_bills WHERE organization_id = $1`)
        await del('pur_orders', `DELETE FROM pur_orders WHERE organization_id = $1`)
        await del('pur_requisitions', `DELETE FROM pur_requisitions WHERE organization_id = $1`)
        await del('ops_stock_movements', `DELETE FROM ops_stock_movements WHERE organization_id = $1`)
        await del('ops_transfers', `DELETE FROM ops_transfers WHERE organization_id = $1`)
        await del('ops_inventory', `DELETE FROM ops_inventory WHERE organization_id = $1`)
        await del('crm_payroll_runs', `DELETE FROM crm_payroll_runs WHERE organization_id = $1`)
        await del('exp_expenses', `DELETE FROM exp_expenses WHERE organization_id = $1`)
        await del('exp_budgets', `DELETE FROM exp_budgets WHERE organization_id = $1`)
        await del('exp_recurring_templates', `DELETE FROM exp_recurring_templates WHERE organization_id = $1`)
        await del('crm_activities', `DELETE FROM crm_activities WHERE organization_id = $1`)
        await del('crm_opportunities', `DELETE FROM crm_opportunities WHERE organization_id = $1`)
        await del('sup_tickets', `DELETE FROM sup_tickets WHERE organization_id = $1`)
        await del('ntf_delivery_logs', `DELETE FROM ntf_delivery_logs WHERE organization_id = $1`)
        await del(
          'obj_attachments_tx',
          `DELETE FROM obj_attachments WHERE organization_id = $1 AND entity_type = ANY($2::text[])`,
          [organizationId, ConfiguracionRepository.TRANSACTIONAL_ENTITY_TYPES]
        )
        await del(
          'int_external_mappings_tx',
          `DELETE FROM int_external_id_mappings WHERE organization_id = $1 AND entity_type = ANY($2::text[])`,
          [organizationId, ConfiguracionRepository.TRANSACTIONAL_ENTITY_TYPES]
        )
        await del('sys_idempotency_keys', `DELETE FROM sys_idempotency_keys WHERE organization_id = $1`)
        await del(
          'sys_folio_sequences_tx',
          `DELETE FROM sys_folio_sequences WHERE organization_id = $1 AND prefix = ANY($2::text[])`,
          [organizationId, ConfiguracionRepository.TRANSACTIONAL_FOLIO_PREFIXES]
        )
        await del('audit_logs', `DELETE FROM audit_logs WHERE organization_id = $1`)

        const bankRes = await client.query(
          `UPDATE fin_bank_accounts SET balance = 0, updated_at = NOW() WHERE organization_id = $1 AND deleted_at IS NULL`,
          [organizationId]
        )
        bankAccountsReset = bankRes.rowCount ?? 0

        const chartRes = await client.query(
          `UPDATE fin_chart_accounts SET balance = 0, updated_at = NOW() WHERE organization_id = $1 AND deleted_at IS NULL`,
          [organizationId]
        )
        chartAccountsReset = chartRes.rowCount ?? 0

        const totalDeletedInTx = Object.values(deletedByTable).reduce((acc, v) => acc + v, 0)
        await client.query(
          `
            INSERT INTO audit_logs (
              id, organization_id, category, operation, actor_name, entity_type, entity_id, summary
            )
            VALUES ($1, $2, 'security', 'delete', $3, 'Formateo de Cuenta (Refresh)', $4, $5)
          `,
          [
            crypto.randomUUID(),
            organizationId,
            params.actorName,
            params.actorUserId,
            `Formateo de cuenta ejecutado por ${params.actorEmail}. Se eliminaron ${totalDeletedInTx} registros transaccionales preservando datos maestros y configuraciones.`,
          ]
        )
      })
    } else {
      const db = readDb()
      const txEntitySet = new Set(ConfiguracionRepository.TRANSACTIONAL_ENTITY_TYPES)
      const txPrefixSet = new Set(ConfiguracionRepository.TRANSACTIONAL_FOLIO_PREFIXES)
      const prune = <T extends { organizationId: string }>(key: string, items: T[]): T[] => {
        const kept: T[] = []
        let removed = 0
        for (const item of items) {
          if (item.organizationId === organizationId) {
            removed += 1
          } else {
            kept.push(item)
          }
        }
        deletedByTable[key] = removed
        return kept
      }

      db.paymentTransactions = prune('fin_payment_transactions', db.paymentTransactions)
      db.ebpBatches = prune('fin_ebp_batches', db.ebpBatches)
      db.receivables = prune('fin_receivables', db.receivables)
      db.payables = prune('fin_payables', db.payables)
      db.customerReturns = prune('sal_customer_returns', db.customerReturns)
      db.salesInvoices = prune('sal_invoices', db.salesInvoices)
      db.shipments = prune('ops_shipments', db.shipments)
      db.orders = prune('sal_orders', db.orders)
      db.quotes = prune('sal_quotes', db.quotes)
      db.supplierReturns = prune('pur_supplier_returns', db.supplierReturns)
      db.purchaseReceptions = prune('pur_receptions', db.purchaseReceptions)
      db.supplierBills = prune('pur_supplier_bills', db.supplierBills)
      db.purchaseOrders = prune('pur_orders', db.purchaseOrders)
      db.purchaseRequisitions = prune('pur_requisitions', db.purchaseRequisitions)
      db.stockMovements = prune('ops_stock_movements', db.stockMovements)
      db.transfers = prune('ops_transfers', db.transfers)
      db.inventoryItems = prune('ops_inventory', db.inventoryItems)
      db.payrollRuns = prune('crm_payroll_runs', db.payrollRuns)
      db.expenses = prune('exp_expenses', db.expenses)
      db.expenseBudgets = prune('exp_budgets', db.expenseBudgets)
      db.recurringExpenses = prune('exp_recurring_templates', db.recurringExpenses)
      db.crmActivities = prune('crm_activities', db.crmActivities)
      db.opportunities = prune('crm_opportunities', db.opportunities)
      db.supportTickets = prune('sup_tickets', db.supportTickets)
      db.notificationDeliveryLogs = prune('ntf_delivery_logs', db.notificationDeliveryLogs)
      db.idempotencyKeys = prune('sys_idempotency_keys', db.idempotencyKeys)
      db.auditLogs = prune('audit_logs', db.auditLogs)

      let attRemoved = 0
      db.attachments = db.attachments.filter((a) => {
        if (a.organizationId === organizationId && txEntitySet.has(a.entityType)) {
          attRemoved += 1
          return false
        }
        return true
      })
      deletedByTable.obj_attachments_tx = attRemoved

      let mapRemoved = 0
      db.externalMappings = db.externalMappings.filter((m) => {
        if (m.organizationId === organizationId && txEntitySet.has(m.entityType)) {
          mapRemoved += 1
          return false
        }
        return true
      })
      deletedByTable.int_external_mappings_tx = mapRemoved

      let seqRemoved = 0
      for (const k of Object.keys(db.folioSequences)) {
        const [orgPart, prefixPart] = k.split(':')
        if (orgPart === organizationId && prefixPart && txPrefixSet.has(prefixPart)) {
          delete db.folioSequences[k]
          seqRemoved += 1
        }
      }
      deletedByTable.sys_folio_sequences_tx = seqRemoved

      db.bankAccounts = db.bankAccounts.map((b) => {
        if (b.organizationId === organizationId && !b.deletedAt) {
          bankAccountsReset += 1
          return { ...b, balance: 0, updatedAt: wipedAt }
        }
        return b
      })
      db.chartAccounts = db.chartAccounts.map((c) => {
        if (c.organizationId === organizationId && !c.deletedAt) {
          chartAccountsReset += 1
          return { ...c, balance: 0, updatedAt: wipedAt }
        }
        return c
      })

      const totalDeletedInMem = Object.values(deletedByTable).reduce((acc, v) => acc + v, 0)
      db.auditLogs.unshift({
        id: crypto.randomUUID(),
        organizationId,
        category: 'security',
        operation: 'delete',
        actorName: params.actorName,
        entityType: 'Formateo de Cuenta (Refresh)',
        entityId: params.actorUserId,
        summary: `Formateo de cuenta ejecutado por ${params.actorEmail}. Se eliminaron ${totalDeletedInMem} registros transaccionales preservando datos maestros y configuraciones.`,
        timestampIso: wipedAt,
      })

      persistDb(db)
    }

    await this.ensureStandardRolesForOrganization(organizationId)

    const totalDeletedRecords = Object.values(deletedByTable).reduce((acc, v) => acc + v, 0)
    return {
      wipedAt,
      totalDeletedRecords,
      deletedByTable,
      resetMasterBalances: {
        bankAccounts: bankAccountsReset,
        chartAccounts: chartAccountsReset,
      },
    }
  }
}
