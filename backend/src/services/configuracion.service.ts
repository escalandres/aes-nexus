import crypto from 'node:crypto'
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
} from '@simplewebauthn/server'
import { env } from '../config/env.ts'
import { AppError } from '../errors/AppError.ts'
import { AuditRepository } from '../repositories/audit.repository.ts'
import {
  AuthRepository,
  type StoredMfaCredential,
} from '../repositories/auth.repository.ts'
import { ConfiguracionRepository } from '../repositories/configuracion.repository.ts'
import type {
  PaginationQuery,
  RoleSectionPermissions,
  SectionAccessLevel,
  TenantContext,
} from '../types/common.ts'
import {
  STANDARD_SYSTEM_ROLES,
  isGeneralAdminRole,
  isProtectedStandardRole,
} from '../constants/standardRoles.ts'
import { normalizeFolioPrefixScheme } from '../constants/folioSchemes.ts'
import { validateIpAllowlist } from '../utils/ipAllowlist.ts'
import { verifyPassword } from '../utils/passwordHash.ts'
import { decryptMfaSecret, hashRecoveryCode, verifyTotpCode } from '../utils/totp.ts'
import { assertSafeExternalUrl } from '../utils/urlSecurity.ts'
import { base64UrlToUint8Array, type WebAuthnContext } from '../utils/webauthn.ts'
import { resolveExternalFields } from './integrations.service.ts'
import { notificacionesService } from './notificaciones.service.ts'
import { dispatchCommercialIntegrationSync, schedulerService } from './scheduler.service.ts'

export { assertSafeExternalUrl }

const ACCOUNT_REFRESH_MAX_FAILURES = 5
const ACCOUNT_REFRESH_LOCKOUT_MS = 15 * 60_000
const WEBAUTHN_STEPUP_TTL_MS = 5 * 60_000
const accountRefreshFailures = new Map<string, { count: number; lockedUntil: number }>()

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

function maskEmailHint(email: string | null): string | null {
  if (!email || !email.includes('@')) return null
  const [local, domain] = email.split('@')
  if (!local || !domain) return null
  const prefix = local.slice(0, Math.min(2, local.length))
  return `${prefix}***@${domain}`
}

export class ConfiguracionService {
  private readonly repo = new ConfiguracionRepository()
  private readonly authRepo = new AuthRepository()
  private readonly auditRepo = new AuditRepository()

  // --- Workspace Settings ---
  async getAllSettings(ctx: TenantContext) {
    const [settings, usersCount, rolesCount, thresholdsCount, commercialIntegrations, apiKeys] =
      await Promise.all([
        this.repo.getOrCreateSettings(ctx.organizationId),
        this.repo.listUsers(ctx.organizationId).then((r) => r.length),
        this.repo.listRoles(ctx.organizationId).then((r) => r.length),
        this.repo.listThresholds(ctx.organizationId).then((r) => r.length),
        this.repo.listCommercialIntegrations(ctx.organizationId),
        this.repo.listApiKeys(ctx.organizationId),
      ])

    return {
      settings,
      counts: {
        usersCount,
        rolesCount,
        thresholdsCount,
        commercialIntegrationsCount: commercialIntegrations.length,
        apiKeysCount: apiKeys.length,
      },
    }
  }

  async getSectionSettings(
    ctx: TenantContext,
    section:
      | 'generalSettings'
      | 'organizationSettings'
      | 'localeSettings'
      | 'securitySettings'
      | 'appearanceSettings'
      | 'notificationSettings'
      | 'planSettings'
      | 'marginAlertSettings'
  ) {
    const all = await this.repo.getOrCreateSettings(ctx.organizationId)
    return {
      organizationId: all.organizationId,
      section,
      data: all[section],
      updatedAt: all.updatedAt,
    }
  }

  async updateSectionSettings(
    ctx: TenantContext,
    section:
      | 'generalSettings'
      | 'organizationSettings'
      | 'localeSettings'
      | 'securitySettings'
      | 'appearanceSettings'
      | 'notificationSettings'
      | 'planSettings'
      | 'marginAlertSettings',
    sectionLabel: string,
    patch: Record<string, unknown>
  ) {
    let normalizedPatch = { ...patch }
    if (section === 'generalSettings') {
      const existing = await this.repo.getOrCreateSettings(ctx.organizationId)
      const isConstituted = existing.generalSettings?.setupCompleted === true
      const currentMainCountry =
        typeof existing.generalSettings?.mainCountry === 'string'
          ? existing.generalSettings.mainCountry.trim()
          : undefined
      const currentReportingCurrency =
        typeof existing.generalSettings?.reportingCurrency === 'string' &&
        /^[A-Z]{3}$/.test(existing.generalSettings.reportingCurrency.trim().toUpperCase())
          ? existing.generalSettings.reportingCurrency.trim().toUpperCase()
          : await this.repo.getOrganizationReportingCurrency(ctx.organizationId)

      const incomingCountry =
        typeof patch.mainCountry === 'string' ? patch.mainCountry.trim() : undefined
      if (
        isConstituted &&
        incomingCountry &&
        currentMainCountry &&
        incomingCountry.toLowerCase() !== currentMainCountry.toLowerCase()
      ) {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          'El país principal de operación no puede modificarse una vez constituida la empresa.'
        )
      }

      const rawRep =
        typeof patch.reportingCurrency === 'string'
          ? patch.reportingCurrency.trim().toUpperCase()
          : undefined
      if (isConstituted && rawRep && rawRep !== currentReportingCurrency) {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          'La moneda de reporte consolidado no puede modificarse una vez constituida la empresa.'
        )
      }

      if (rawRep && !isConstituted) {
        if (!/^[A-Z]{3}$/.test(rawRep)) {
          throw new AppError(400, 'VALIDATION_ERROR', 'La moneda principal debe ser un código ISO-4217 de 3 letras.')
        }
        normalizedPatch.reportingCurrency = rawRep
        await this.repo.syncOrganizationReportingCurrency(ctx.organizationId, rawRep)
      }
      const effectiveRep = isConstituted ? currentReportingCurrency : rawRep || currentReportingCurrency
      const rawCurrenciesCfg =
        patch.currenciesConfig !== undefined
          ? patch.currenciesConfig
          : existing.generalSettings?.currenciesConfig
      if (rawCurrenciesCfg !== undefined) {
        normalizedPatch.currenciesConfig = this.normalizeCurrenciesConfig(rawCurrenciesCfg, effectiveRep)
      }
    }

    if (section === 'localeSettings' && 'folioPrefixScheme' in patch) {
      const rawScheme =
        typeof patch.folioPrefixScheme === 'string'
          ? patch.folioPrefixScheme.trim().toLowerCase()
          : ''
      if (rawScheme !== 'es' && rawScheme !== 'en') {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          "El esquema de folios transaccionales debe ser 'es' (Español) o 'en' (Inglés)."
        )
      }
      normalizedPatch.folioPrefixScheme = normalizeFolioPrefixScheme(rawScheme)
    }

    const updated = await this.repo.updateSettingsSection(ctx.organizationId, section, normalizedPatch)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: `Configuración · ${sectionLabel}`,
      entityId: updated.id,
      summary: `Actualización de configuración '${sectionLabel}'.`,
    })
    return {
      organizationId: updated.organizationId,
      section,
      data: updated[section],
      updatedAt: updated.updatedAt,
    }
  }

  private static readonly BASE_CURRENCY_CATALOG: ReadonlyArray<{
    code: string
    name: string
    symbol: string
    rateToMxn: number
    decimals: 0 | 2 | 4
    defaultEnabled: boolean
  }> = [
    { code: 'MXN', name: 'Peso mexicano', symbol: '$', rateToMxn: 1, decimals: 2, defaultEnabled: true },
    { code: 'USD', name: 'Dólar estadounidense', symbol: 'US$', rateToMxn: 17.5, decimals: 2, defaultEnabled: true },
    { code: 'EUR', name: 'Euro', symbol: '€', rateToMxn: 19.1, decimals: 2, defaultEnabled: true },
    { code: 'VES', name: 'Bolívar venezolano', symbol: 'Bs.', rateToMxn: 0.39, decimals: 2, defaultEnabled: false },
    { code: 'COP', name: 'Peso colombiano', symbol: 'COL$', rateToMxn: 0.0042, decimals: 0, defaultEnabled: false },
    { code: 'BRL', name: 'Real brasileño', symbol: 'R$', rateToMxn: 3.05, decimals: 2, defaultEnabled: false },
    { code: 'GBP', name: 'Libra esterlina', symbol: '£', rateToMxn: 22.15, decimals: 2, defaultEnabled: false },
    { code: 'CAD', name: 'Dólar canadiense', symbol: 'CA$', rateToMxn: 12.65, decimals: 2, defaultEnabled: false },
    { code: 'ARS', name: 'Peso argentino', symbol: 'ARS$', rateToMxn: 0.017, decimals: 2, defaultEnabled: false },
    { code: 'CLP', name: 'Peso chileno', symbol: 'CLP$', rateToMxn: 0.018, decimals: 0, defaultEnabled: false },
    { code: 'PEN', name: 'Sol peruano', symbol: 'S/', rateToMxn: 4.65, decimals: 2, defaultEnabled: false },
    { code: 'GTQ', name: 'Quetzal guatemalteco', symbol: 'Q', rateToMxn: 2.26, decimals: 2, defaultEnabled: false },
    { code: 'CRC', name: 'Colón costarricense', symbol: '₡', rateToMxn: 0.034, decimals: 2, defaultEnabled: false },
    { code: 'DOP', name: 'Peso dominicano', symbol: 'RD$', rateToMxn: 0.29, decimals: 2, defaultEnabled: false },
    { code: 'PAB', name: 'Balboa panameño', symbol: 'B/.', rateToMxn: 17.5, decimals: 2, defaultEnabled: false },
    { code: 'UYU', name: 'Peso uruguayo', symbol: '$U', rateToMxn: 0.41, decimals: 2, defaultEnabled: false },
    { code: 'PYG', name: 'Guaraní paraguayo', symbol: '₲', rateToMxn: 0.0023, decimals: 0, defaultEnabled: false },
    { code: 'BOB', name: 'Boliviano', symbol: 'Bs', rateToMxn: 2.53, decimals: 2, defaultEnabled: false },
    { code: 'HNL', name: 'Lempira hondureño', symbol: 'L', rateToMxn: 0.7, decimals: 2, defaultEnabled: false },
    { code: 'NIO', name: 'Córdoba nicaragüense', symbol: 'C$', rateToMxn: 0.47, decimals: 2, defaultEnabled: false },
    { code: 'JMD', name: 'Dólar jamaiquino', symbol: 'J$', rateToMxn: 0.11, decimals: 2, defaultEnabled: false },
    { code: 'TTD', name: 'Dólar de Trinidad y Tobago', symbol: 'TT$', rateToMxn: 2.58, decimals: 2, defaultEnabled: false },
    { code: 'CHF', name: 'Franco suizo', symbol: 'CHF', rateToMxn: 19.9, decimals: 2, defaultEnabled: false },
    { code: 'SEK', name: 'Corona sueca', symbol: 'kr', rateToMxn: 1.66, decimals: 2, defaultEnabled: false },
    { code: 'NOK', name: 'Corona noruega', symbol: 'kr', rateToMxn: 1.61, decimals: 2, defaultEnabled: false },
    { code: 'DKK', name: 'Corona danesa', symbol: 'kr', rateToMxn: 2.56, decimals: 2, defaultEnabled: false },
    { code: 'PLN', name: 'Złoty polaco', symbol: 'zł', rateToMxn: 4.42, decimals: 2, defaultEnabled: false },
    { code: 'CZK', name: 'Corona checa', symbol: 'Kč', rateToMxn: 0.75, decimals: 2, defaultEnabled: false },
    { code: 'HUF', name: 'Forinto húngaro', symbol: 'Ft', rateToMxn: 0.047, decimals: 2, defaultEnabled: false },
    { code: 'RON', name: 'Leu rumano', symbol: 'lei', rateToMxn: 3.84, decimals: 2, defaultEnabled: false },
    { code: 'TRY', name: 'Lira turca', symbol: '₺', rateToMxn: 0.5, decimals: 2, defaultEnabled: false },
    { code: 'JPY', name: 'Yen japonés', symbol: '¥', rateToMxn: 0.115, decimals: 0, defaultEnabled: false },
    { code: 'CNY', name: 'Yuan chino', symbol: '¥', rateToMxn: 2.42, decimals: 2, defaultEnabled: false },
    { code: 'HKD', name: 'Dólar de Hong Kong', symbol: 'HK$', rateToMxn: 2.25, decimals: 2, defaultEnabled: false },
    { code: 'SGD', name: 'Dólar de Singapur', symbol: 'S$', rateToMxn: 13.05, decimals: 2, defaultEnabled: false },
    { code: 'KRW', name: 'Won surcoreano', symbol: '₩', rateToMxn: 0.0126, decimals: 0, defaultEnabled: false },
    { code: 'TWD', name: 'Nuevo dólar taiwanés', symbol: 'NT$', rateToMxn: 0.54, decimals: 2, defaultEnabled: false },
    { code: 'INR', name: 'Rupia india', symbol: '₹', rateToMxn: 0.207, decimals: 2, defaultEnabled: false },
    { code: 'IDR', name: 'Rupia indonesia', symbol: 'Rp', rateToMxn: 0.0011, decimals: 0, defaultEnabled: false },
    { code: 'THB', name: 'Baht tailandés', symbol: '฿', rateToMxn: 0.51, decimals: 2, defaultEnabled: false },
    { code: 'PHP', name: 'Peso filipino', symbol: '₱', rateToMxn: 0.3, decimals: 2, defaultEnabled: false },
    { code: 'MYR', name: 'Ringgit malayo', symbol: 'RM', rateToMxn: 3.95, decimals: 2, defaultEnabled: false },
    { code: 'VND', name: 'Dong vietnamita', symbol: '₫', rateToMxn: 0.0007, decimals: 0, defaultEnabled: false },
    { code: 'AUD', name: 'Dólar australiano', symbol: 'A$', rateToMxn: 11.45, decimals: 2, defaultEnabled: false },
    { code: 'NZD', name: 'Dólar neozelandés', symbol: 'NZ$', rateToMxn: 10.35, decimals: 2, defaultEnabled: false },
    { code: 'AED', name: 'Dírham de Emiratos Árabes', symbol: 'AED', rateToMxn: 4.76, decimals: 2, defaultEnabled: false },
    { code: 'SAR', name: 'Riyal saudí', symbol: 'SAR', rateToMxn: 4.66, decimals: 2, defaultEnabled: false },
    { code: 'ILS', name: 'Nuevo séquel israelí', symbol: '₪', rateToMxn: 4.78, decimals: 2, defaultEnabled: false },
    { code: 'ZAR', name: 'Rand sudafricano', symbol: 'R', rateToMxn: 0.97, decimals: 2, defaultEnabled: false },
  ]

  private normalizeCurrenciesConfig(
    raw: unknown,
    reportingCurrency: string
  ): {
    allowMultiCurrency: boolean
    autoConvertReports: boolean
    currencies: Array<{
      code: string
      name: string
      symbol: string
      rateToMxn: number
      decimals: 0 | 2 | 4
      enabled: boolean
      isCustom: boolean
      notes?: string
    }>
  } {
    const primaryCode = /^[A-Z]{3}$/.test(reportingCurrency) ? reportingCurrency : 'MXN'
    const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
    const allowMultiCurrency = typeof obj.allowMultiCurrency === 'boolean' ? obj.allowMultiCurrency : true
    const autoConvertReports = typeof obj.autoConvertReports === 'boolean' ? obj.autoConvertReports : true

    const rawList = Array.isArray(obj.currencies) ? obj.currencies : []
    const byCode = new Map<
      string,
      {
        code: string
        name: string
        symbol: string
        rateToMxn: number
        decimals: 0 | 2 | 4
        enabled: boolean
        isCustom: boolean
        notes?: string
      }
    >()

    if (rawList.length > 0) {
      for (const item of rawList) {
        if (!item || typeof item !== 'object') continue
        const rec = item as Record<string, unknown>
        const code = String(rec.code || '').trim().toUpperCase()
        if (!/^[A-Z]{3}$/.test(code) || byCode.has(code)) continue
        const catalogMatch = ConfiguracionService.BASE_CURRENCY_CATALOG.find((c) => c.code === code)
        const name = String(rec.name || catalogMatch?.name || code).trim().slice(0, 80) || code
        const symbol = String(rec.symbol || catalogMatch?.symbol || code).trim().slice(0, 8) || code
        const rawRate = Number(rec.rateToMxn)
        const rateToMxn =
          code === 'MXN'
            ? 1
            : Number.isFinite(rawRate) && rawRate > 0 && rawRate <= 1_000_000
            ? Number(rawRate.toFixed(6))
            : catalogMatch?.rateToMxn || 1
        const decimalsRaw = Number(rec.decimals)
        const decimals: 0 | 2 | 4 =
          decimalsRaw === 0 || decimalsRaw === 4 ? decimalsRaw : 2
        const enabled = code === primaryCode ? true : Boolean(rec.enabled)
        const isCustom = typeof rec.isCustom === 'boolean' ? rec.isCustom : !catalogMatch
        const notes = typeof rec.notes === 'string' && rec.notes.trim() ? rec.notes.trim().slice(0, 240) : undefined
        byCode.set(code, {
          code,
          name,
          symbol,
          rateToMxn,
          decimals,
          enabled,
          isCustom,
          ...(notes ? { notes } : {}),
        })
      }
    } else {
      for (const base of ConfiguracionService.BASE_CURRENCY_CATALOG) {
        if (!base.defaultEnabled && base.code !== primaryCode) continue
        byCode.set(base.code, {
          code: base.code,
          name: base.name,
          symbol: base.symbol,
          rateToMxn: base.rateToMxn,
          decimals: base.decimals,
          enabled: true,
          isCustom: false,
        })
      }
    }

    if (!byCode.has(primaryCode)) {
      const catalogMatch = ConfiguracionService.BASE_CURRENCY_CATALOG.find((c) => c.code === primaryCode)
      byCode.set(primaryCode, {
        code: primaryCode,
        name: catalogMatch?.name || primaryCode,
        symbol: catalogMatch?.symbol || primaryCode,
        rateToMxn: catalogMatch?.rateToMxn || 1,
        decimals: catalogMatch?.decimals || 2,
        enabled: true,
        isCustom: !catalogMatch,
      })
    } else {
      const primaryEntry = byCode.get(primaryCode)!
      byCode.set(primaryCode, { ...primaryEntry, enabled: true })
    }

    const ordered = Array.from(byCode.values()).sort((a, b) => {
      if (a.code === primaryCode) return -1
      if (b.code === primaryCode) return 1
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1
      return a.code.localeCompare(b.code)
    })

    return {
      allowMultiCurrency,
      autoConvertReports,
      currencies: ordered,
    }
  }

  async getOperatingCurrencies(ctx: TenantContext) {
    const [settings, orgCurrency] = await Promise.all([
      this.repo.getOrCreateSettings(ctx.organizationId),
      this.repo.getOrganizationReportingCurrency(ctx.organizationId),
    ])
    const general = settings.generalSettings || {}
    const rawRep =
      typeof general.reportingCurrency === 'string' && /^[A-Z]{3}$/.test(general.reportingCurrency.trim().toUpperCase())
        ? general.reportingCurrency.trim().toUpperCase()
        : orgCurrency
    const normalized = this.normalizeCurrenciesConfig(general.currenciesConfig, rawRep)
    return {
      organizationId: settings.organizationId,
      reportingCurrency: rawRep,
      ...normalized,
      updatedAt: settings.updatedAt,
    }
  }

  async updateOperatingCurrencies(
    ctx: TenantContext,
    input: {
      allowMultiCurrency?: boolean
      autoConvertReports?: boolean
      currencies: Array<{
        code: string
        name: string
        symbol: string
        rateToMxn: number
        decimals: 0 | 2 | 4
        enabled: boolean
        isCustom?: boolean
        notes?: string
      }>
    }
  ) {
    const seen = new Set<string>()
    for (const item of input.currencies) {
      const code = item.code.trim().toUpperCase()
      if (seen.has(code)) {
        throw new AppError(400, 'VALIDATION_ERROR', `La moneda '${code}' está duplicada en la lista.`)
      }
      seen.add(code)
    }

    const [existing, orgCurrency] = await Promise.all([
      this.repo.getOrCreateSettings(ctx.organizationId),
      this.repo.getOrganizationReportingCurrency(ctx.organizationId),
    ])
    const general = existing.generalSettings || {}
    const reportingCurrency =
      typeof general.reportingCurrency === 'string' && /^[A-Z]{3}$/.test(general.reportingCurrency.trim().toUpperCase())
        ? general.reportingCurrency.trim().toUpperCase()
        : orgCurrency

    const normalized = this.normalizeCurrenciesConfig(input, reportingCurrency)
    const updated = await this.repo.updateSettingsSection(ctx.organizationId, 'generalSettings', {
      currenciesConfig: normalized,
    })

    const activeCodes = normalized.currencies.filter((c) => c.enabled).map((c) => c.code)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Configuración · Monedas',
      entityId: updated.id,
      summary: `Monedas operativas actualizadas (${activeCodes.join(', ')}; principal: ${reportingCurrency}).`,
    })

    return {
      organizationId: updated.organizationId,
      reportingCurrency,
      ...normalized,
      updatedAt: updated.updatedAt,
    }
  }

  async updateDefaultNewUserRole(ctx: TenantContext, roleId: string) {
    const role = await this.repo.findRoleById(ctx.organizationId, roleId)
    if (!role) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', `El rol '${roleId}' no existe en la organización.`)
    }
    const updated = await this.repo.updateDefaultNewUserRole(ctx.organizationId, roleId)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Rol Predeterminado de Alta',
      entityId: updated.id,
      summary: `Rol predeterminado para nuevos usuarios cambiado a '${role.name}'.`,
    })
    return { defaultNewUserRole: updated.defaultNewUserRole }
  }

  // --- Users ---
  async listUsers(ctx: TenantContext) {
    const [users, settings] = await Promise.all([
      this.repo.listUsers(ctx.organizationId),
      this.repo.getOrCreateSettings(ctx.organizationId),
    ])
    return {
      data: users,
      defaultNewUserRole: settings.defaultNewUserRole,
    }
  }

  async getUser(ctx: TenantContext, userId: string) {
    const user = await this.repo.findUserInOrg(ctx.organizationId, userId)
    if (!user) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Usuario no encontrado en la organización.')
    return user
  }

  async createUser(
    ctx: TenantContext,
    input: {
      email: string
      fullName: string
      password: string
      roles?: string[]
      status?: 'active' | 'suspended'
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const ext = resolveExternalFields(ctx, input)
    const existingUsers = await this.repo.listUsers(ctx.organizationId)
    const normEmail = input.email.trim().toLowerCase()
    if (existingUsers.some((u) => u.email.toLowerCase() === normEmail)) {
      throw new AppError(409, 'DUPLICATE_FOLIO', `Ya existe un usuario con el correo '${normEmail}'.`)
    }
    if (ext.externalId && ext.externalSource) {
      const dupExt = await this.repo.findUserByExternal(ctx.organizationId, ext.externalSource, ext.externalId)
      if (dupExt) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe un usuario vinculado a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const orgRoles = await this.repo.listRoles(ctx.organizationId)
    const validIds = new Set(orgRoles.map((r) => r.id))
    const settings = await this.repo.getOrCreateSettings(ctx.organizationId)
    const targetRoles =
      input.roles && input.roles.length > 0
        ? input.roles
        : [validIds.has(settings.defaultNewUserRole) ? settings.defaultNewUserRole : 'Operaciones']

    for (const rId of targetRoles) {
      if (!validIds.has(rId)) {
        throw new AppError(422, 'VALIDATION_ERROR', `El rol '${rId}' no existe en esta organización.`)
      }
    }

    const created = await this.repo.createUserInOrg(ctx.organizationId, {
      email: normEmail,
      fullName: input.fullName,
      password: input.password,
      roles: targetRoles,
      status: input.status || 'active',
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'security',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Usuario del Workspace',
      entityId: created.id,
      summary: `Alta de usuario ${created.fullName} (${created.email}) con roles [${created.roles.join(', ')}].`,
      externalId: created.externalId,
      externalSource: created.externalSource,
      externalSyncedAt: created.externalSyncedAt,
    })

    return created
  }

  async updateUser(
    ctx: TenantContext,
    userId: string,
    input: {
      fullName?: string
      password?: string
      roles?: string[]
      status?: 'active' | 'suspended'
    }
  ) {
    const existing = await this.getUser(ctx, userId)
    const allUsers = await this.repo.listUsers(ctx.organizationId)

    if (input.roles) {
      if (input.roles.length === 0) {
        throw new AppError(422, 'VALIDATION_ERROR', 'El usuario debe conservar al menos un rol asignado.')
      }
      const orgRoles = await this.repo.listRoles(ctx.organizationId)
      const validIds = new Set(orgRoles.map((r) => r.id))
      for (const rId of input.roles) {
        if (!validIds.has(rId)) {
          throw new AppError(422, 'VALIDATION_ERROR', `El rol '${rId}' no existe en esta organización.`)
        }
      }
    }

    const wasAdmin = existing.roles.includes('Administrador')
    const willBeAdmin = input.roles ? input.roles.includes('Administrador') : wasAdmin
    const willBeActive = (input.status ?? existing.status) === 'active'

    if (wasAdmin && (!willBeAdmin || !willBeActive)) {
      const otherActiveAdmins = allUsers.filter(
        (u) => u.id !== userId && u.status === 'active' && u.roles.includes('Administrador')
      )
      if (otherActiveAdmins.length === 0) {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          'No se puede suspender ni retirar el rol Administrador al último administrador activo.'
        )
      }
    }

    const updated = await this.repo.updateUserInOrg(ctx.organizationId, userId, input)
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Usuario no encontrado.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'security',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Usuario del Workspace',
      entityId: updated.id,
      summary: `Actualización de usuario ${updated.email} (estado: ${updated.status}, roles: ${updated.roles.join(', ')}).`,
    })

    return updated
  }

  async resetUserTwoFactor(ctx: TenantContext, targetUserId: string, adminPassword: string) {
    if (ctx.actorType !== 'user') {
      throw new AppError(403, 'UNAUTHORIZED', 'Solo un Administrador autenticado puede restablecer 2FA.')
    }

    const actor = await this.authRepo.findUserById(ctx.actorId)
    if (!actor || actor.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Sesión de administrador inválida.')
    }

    const actorOrgRoles = actor.rolesByOrg[ctx.organizationId] || []
    if (!actorOrgRoles.includes('Administrador')) {
      throw new AppError(
        403,
        'UNAUTHORIZED',
        'Solo usuarios con el rol Administrador pueden restablecer el 2FA de otro usuario.'
      )
    }

    if (targetUserId === actor.id) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Para administrar o regenerar tu propio 2FA, utiliza Configuración → Seguridad.'
      )
    }

    let passwordOk = false
    if (env.adminBootstrapPasscode) {
      const pBuf = Buffer.from(adminPassword, 'utf8')
      const eBuf = Buffer.from(env.adminBootstrapPasscode, 'utf8')
      passwordOk = pBuf.length === eBuf.length && crypto.timingSafeEqual(pBuf, eBuf)
    }
    if (!passwordOk) {
      const pwCheck = await verifyPassword(adminPassword, actor.passwordHash)
      passwordOk = pwCheck.valid
    }
    if (!passwordOk) {
      throw new AppError(401, 'UNAUTHORIZED', 'La contraseña de administrador es incorrecta.')
    }

    const target = await this.getUser(ctx, targetUserId)
    await this.authRepo.resetUserMfaCredentials(ctx.organizationId, target.id)
    const updatedUser = await this.getUser(ctx, target.id)

    if (env.resendApiKey) {
      const org = await this.authRepo.findActiveOrganization(ctx.organizationId)
      const orgName = org?.name || 'AES Nexus ERP'
      void notificacionesService
        .sendEmailViaResend(ctx.organizationId, {
          to: [target.email],
          subject: `Tu verificación 2FA fue restablecida · ${orgName}`,
          html: `<p>Hola <strong>${target.fullName.replace(/[<>&"]/g, '')}</strong>,</p><p>Un administrador de <strong>${orgName.replace(/[<>&"]/g, '')}</strong> restableció tu segundo factor de autenticación (2FA). En tu próximo inicio de sesión se te solicitará vincular una nueva app autenticadora o llave de seguridad.</p>`,
          text: `Hola ${target.fullName}, un administrador de ${orgName} restableció tu 2FA. En tu próximo inicio de sesión deberás vincular un nuevo 2FA.`,
          eventType: 'admin_reset_user_2fa',
          metadata: { userId: target.id, resetBy: actor.id },
        })
        .catch(() => {})
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'security',
      operation: 'update',
      actorName: actor.fullName,
      entityType: 'Restablecimiento 2FA de Usuario',
      entityId: target.id,
      summary: `El administrador ${actor.email} restableció el 2FA (TOTP/FIDO2/códigos) de ${target.email}.`,
    })

    return {
      ok: true,
      user: updatedUser,
      message: `Se restableció el 2FA de ${target.fullName}. Deberá vincular un nuevo método 2FA en su próximo inicio de sesión.`,
    }
  }

  // --- Roles RBAC ---
  async listRoles(ctx: TenantContext) {
    return { data: await this.repo.listRoles(ctx.organizationId) }
  }

  async getRole(ctx: TenantContext, roleId: string) {
    const found = await this.repo.findRoleById(ctx.organizationId, roleId)
    if (!found) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Rol no encontrado.')
    return found
  }

  async createRole(
    ctx: TenantContext,
    input: {
      id?: string
      name: string
      description: string
      sectionPermissions: RoleSectionPermissions
      forApiIntegration?: boolean
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const ext = resolveExternalFields(ctx, input)
    const slugId =
      input.id?.trim() ||
      `role_${input.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')}_${crypto.randomBytes(2).toString('hex')}`

    const cleanNameNorm = input.name.trim().toLowerCase()
    const cleanIdNorm = slugId.toLowerCase()
    if (
      STANDARD_SYSTEM_ROLES.some(
        (std) => std.id.toLowerCase() === cleanIdNorm || std.name.toLowerCase() === cleanNameNorm
      )
    ) {
      throw new AppError(
        409,
        'DUPLICATE_FOLIO',
        `El nombre o identificador '${input.name.trim()}' está reservado para los roles estándar del sistema.`
      )
    }

    const existing = await this.repo.findRoleById(ctx.organizationId, slugId)
    if (existing) {
      throw new AppError(409, 'DUPLICATE_FOLIO', `Ya existe un rol con identificador '${slugId}'.`)
    }
    if (ext.externalId && ext.externalSource) {
      const dupExt = await this.repo.findRoleByExternal(ctx.organizationId, ext.externalSource, ext.externalId)
      if (dupExt) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe un rol vinculado a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const created = await this.repo.createRole(ctx.organizationId, {
      id: slugId,
      name: input.name.trim(),
      description: input.description.trim(),
      sectionPermissions: input.sectionPermissions,
      forApiIntegration: Boolean(input.forApiIntegration),
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'security',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Rol RBAC',
      entityId: created.id,
      summary: `Creación de rol '${created.name}' (${created.id}).`,
      externalId: created.externalId,
      externalSource: created.externalSource,
      externalSyncedAt: created.externalSyncedAt,
    })

    return created
  }

  async updateRole(
    ctx: TenantContext,
    roleId: string,
    input: {
      name?: string
      description?: string
      sectionPermissions?: RoleSectionPermissions
      forApiIntegration?: boolean
    }
  ) {
    const existing = await this.getRole(ctx, roleId)
    if (isGeneralAdminRole(existing)) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'El rol nativo Administrador General es inmutable por seguridad.'
      )
    }

    const isStandard = isProtectedStandardRole(existing)
    const updated = await this.repo.updateRole(ctx.organizationId, roleId, {
      ...(!isStandard && input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(!isStandard && input.description !== undefined ? { description: input.description.trim() } : {}),
      ...(input.sectionPermissions !== undefined ? { sectionPermissions: input.sectionPermissions } : {}),
      ...(isStandard
        ? { forApiIntegration: false }
        : input.forApiIntegration !== undefined
        ? { forApiIntegration: input.forApiIntegration }
        : {}),
    })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Rol no encontrado.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'security',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Rol RBAC',
      entityId: updated.id,
      summary: `Actualización de permisos del rol '${updated.name}'.`,
    })

    return updated
  }

  async deleteRole(ctx: TenantContext, roleId: string) {
    const existing = await this.getRole(ctx, roleId)
    if (isProtectedStandardRole(existing)) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Los roles estándar del sistema son obligatorios para todas las empresas y no pueden eliminarse.'
      )
    }
    const users = await this.repo.listUsers(ctx.organizationId)
    if (users.some((u) => u.roles.includes(roleId))) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No se puede eliminar un rol que está asignado a usuarios activos.'
      )
    }
    await this.repo.softDeleteRole(ctx.organizationId, roleId)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'security',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Rol RBAC',
      entityId: existing.id,
      summary: `Eliminación de rol '${existing.name}'.`,
    })
  }

  // --- Stock Thresholds ---
  async listThresholds(ctx: TenantContext) {
    return { data: await this.repo.listThresholds(ctx.organizationId) }
  }

  async getThreshold(ctx: TenantContext, id: string) {
    const found = await this.repo.findThresholdById(ctx.organizationId, id)
    if (!found) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Regla de umbral de stock no encontrada.')
    return found
  }

  async createThreshold(
    ctx: TenantContext,
    input: {
      category: string
      minStock: number
      enabled?: boolean
      mode?: 'inherit_default' | 'override_sku'
      notes?: string | null
      isCustom?: boolean
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const ext = resolveExternalFields(ctx, input)
    const all = await this.repo.listThresholds(ctx.organizationId)
    if (all.some((t) => t.category.trim().toLowerCase() === input.category.trim().toLowerCase())) {
      throw new AppError(409, 'DUPLICATE_FOLIO', `Ya existe una regla de umbral para '${input.category}'.`)
    }
    if (ext.externalId && ext.externalSource) {
      const dup = await this.repo.findThresholdByExternal(ctx.organizationId, ext.externalSource, ext.externalId)
      if (dup) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe un umbral vinculado a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const created = await this.repo.createThreshold(ctx.organizationId, {
      category: input.category.trim(),
      minStock: Math.max(0, Math.round(input.minStock)),
      enabled: input.enabled ?? true,
      mode: input.mode || 'inherit_default',
      notes: input.notes?.trim() || null,
      isCustom: input.isCustom ?? true,
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Umbral de Stock por Categoría',
      entityId: created.id,
      summary: `Umbral configurado para '${created.category}': mínimo ${created.minStock} (${created.mode}).`,
      externalId: created.externalId,
      externalSource: created.externalSource,
      externalSyncedAt: created.externalSyncedAt,
    })

    return created
  }

  async updateThreshold(
    ctx: TenantContext,
    id: string,
    input: Partial<{
      category: string
      minStock: number
      enabled: boolean
      mode: 'inherit_default' | 'override_sku'
      notes: string | null
    }>
  ) {
    await this.getThreshold(ctx, id)
    const updated = await this.repo.updateThreshold(ctx.organizationId, id, {
      ...(input.category !== undefined ? { category: input.category.trim() } : {}),
      ...(input.minStock !== undefined ? { minStock: Math.max(0, Math.round(input.minStock)) } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      ...(input.mode !== undefined ? { mode: input.mode } : {}),
      ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
    })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Umbral no encontrado.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Umbral de Stock por Categoría',
      entityId: updated.id,
      summary: `Umbral actualizado para '${updated.category}': mínimo ${updated.minStock}.`,
    })
    return updated
  }

  async deleteThreshold(ctx: TenantContext, id: string) {
    const existing = await this.getThreshold(ctx, id)
    if (!existing.isCustom) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Las reglas base del sistema no pueden eliminarse; puedes desactivarlas con enabled=false.'
      )
    }
    await this.repo.softDeleteThreshold(ctx.organizationId, id)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Umbral de Stock por Categoría',
      entityId: existing.id,
      summary: `Eliminación de umbral personalizado '${existing.category}'.`,
    })
  }

  // --- Commercial Integrations & API Keys ---
  async listIntegrations(ctx: TenantContext) {
    const [commercialIntegrations, apiKeys] = await Promise.all([
      this.repo.listCommercialIntegrations(ctx.organizationId),
      this.repo.listApiKeys(ctx.organizationId),
    ])
    return { commercialIntegrations, apiKeys }
  }

  async createCommercialIntegration(
    ctx: TenantContext,
    input: {
      marketplaceId: string
      name: string
      vendor: string
      category: string
      description?: string
      enabled?: boolean
      environment?: 'production' | 'sandbox'
      syncInterval?: '5m' | '15m' | '30m' | '1h' | '6h' | '24h' | 'manual'
      endpointLabel?: string
      endpointUrl?: string
      apiKeyLabel?: string
      apiKey?: string
      apiSecretLabel?: string
      apiSecret?: string
      dataSyncedLabel?: string
    }
  ) {
    const safeUrl = input.endpointUrl?.trim() ? assertSafeExternalUrl(input.endpointUrl) : ''
    const existing = await this.repo.listCommercialIntegrations(ctx.organizationId)
    if (existing.some((c) => c.marketplaceId === input.marketplaceId.trim())) {
      throw new AppError(
        409,
        'DUPLICATE_FOLIO',
        `El conector '${input.marketplaceId}' ya está instalado en la organización.`
      )
    }

    const created = await this.repo.createCommercialIntegration(ctx.organizationId, {
      marketplaceId: input.marketplaceId.trim(),
      name: input.name.trim(),
      vendor: input.vendor.trim(),
      category: input.category.trim(),
      description: input.description?.trim() || '',
      enabled: input.enabled ?? true,
      environment: input.environment || 'production',
      syncInterval: input.syncInterval || '15m',
      endpointLabel: input.endpointLabel?.trim() || 'Endpoint API',
      endpointUrl: safeUrl,
      apiKeyLabel: input.apiKeyLabel?.trim() || 'API Key',
      apiKey: input.apiKey?.trim() || '',
      apiSecretLabel: input.apiSecretLabel?.trim() || 'API Secret',
      apiSecret: input.apiSecret?.trim() || '',
      dataSyncedLabel: input.dataSyncedLabel?.trim() || '',
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Conector Comercial',
      entityId: created.id,
      summary: `Instalación de conector comercial '${created.name}' (${created.environment}).`,
    })

    return created
  }

  async updateCommercialIntegration(
    ctx: TenantContext,
    id: string,
    input: {
      enabled?: boolean
      environment?: 'production' | 'sandbox'
      syncInterval?: '5m' | '15m' | '30m' | '1h' | '6h' | '24h' | 'manual'
      endpointUrl?: string
      apiKey?: string
      apiSecret?: string
    }
  ) {
    const existing = await this.repo.findCommercialIntegrationById(ctx.organizationId, id)
    if (!existing) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Conector comercial no encontrado.')

    const safeUrl = input.endpointUrl ? assertSafeExternalUrl(input.endpointUrl) : undefined
    const updated = await this.repo.updateCommercialIntegration(ctx.organizationId, id, {
      enabled: input.enabled,
      environment: input.environment,
      syncInterval: input.syncInterval,
      endpointUrl: safeUrl,
      apiKey: input.apiKey,
      apiSecret: input.apiSecret,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Conector Comercial',
      entityId: existing.id,
      summary: `Actualización de conector '${existing.name}'.`,
    })
    return updated!
  }

  async syncCommercialIntegration(ctx: TenantContext, id: string) {
    const result = await dispatchCommercialIntegrationSync(
      ctx.organizationId,
      id,
      ctx.actorName,
      'manual'
    )
    return result.integration
  }

  async getSchedulerStatus() {
    return schedulerService.getStatus()
  }

  async runSchedulerForOrg(ctx: TenantContext) {
    return schedulerService.runDueJobs({
      organizationId: ctx.organizationId,
      actorName: ctx.actorName,
    })
  }

  async deleteCommercialIntegration(ctx: TenantContext, id: string) {
    const existing = await this.repo.findCommercialIntegrationById(ctx.organizationId, id)
    if (!existing) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Conector comercial no encontrado.')
    await this.repo.softDeleteCommercialIntegration(ctx.organizationId, id)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Conector Comercial',
      entityId: existing.id,
      summary: `Desinstalación de conector comercial '${existing.name}'.`,
    })
  }

  async updateApiKeyStatus(ctx: TenantContext, id: string, status: 'active' | 'paused' | 'revoked') {
    const updated = await this.repo.updateApiKeyStatus(ctx.organizationId, id, status)
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'API Key no encontrada.')
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'security',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'API Key Externa',
      entityId: updated.id,
      summary: `API Key '${updated.name}' (${updated.keyPrefix}...) cambiada a estado '${status}'.`,
    })
    return updated
  }

  // --- Custom Integrations (API Keys CRUD, Rotate, Test, Logs) ---
  async getCustomIntegration(ctx: TenantContext, id: string) {
    const found = await this.repo.findApiKeyById(ctx.organizationId, id)
    if (!found) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Integración personalizada no encontrada.')
    return found
  }

  async createCustomIntegration(
    ctx: TenantContext,
    input: {
      name: string
      systemType: string
      description?: string
      environment?: 'production' | 'sandbox'
      status?: 'active' | 'paused' | 'revoked'
      roleId: string
      webhookCallbackUrl?: string
      ipAllowlist?: string
      rateLimitPerMin?: number
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const role = await this.repo.findRoleById(ctx.organizationId, input.roleId)
    if (!role) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', `El rol '${input.roleId}' no existe en la organización.`)
    }

    const cleanWebhook = input.webhookCallbackUrl?.trim()
      ? assertSafeExternalUrl(input.webhookCallbackUrl)
      : ''
    const cleanIpAllowlist = validateIpAllowlist(input.ipAllowlist)

    const { record, plainSecret } = await this.repo.createCustomApiKey(ctx.organizationId, {
      name: input.name.trim(),
      systemType: input.systemType.trim(),
      description: input.description?.trim() || '',
      environment: input.environment || 'production',
      status: input.status || 'active',
      roleId: role.id,
      webhookCallbackUrl: cleanWebhook,
      ipAllowlist: cleanIpAllowlist,
      rateLimitPerMin: input.rateLimitPerMin ?? 120,
      externalId: input.externalId ?? null,
      externalSource: input.externalSource ?? null,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'security',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Integración Personalizada',
      entityId: record.id,
      summary: `Creación de integración '${record.name}' (${record.systemType}) vinculada al rol '${role.name}'.`,
    })

    return {
      ...record,
      apiKeySecret: plainSecret,
    }
  }

  async updateCustomIntegration(
    ctx: TenantContext,
    id: string,
    input: {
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
  ) {
    const existing = await this.getCustomIntegration(ctx, id)

    let nextRoleId = input.roleId
    if (nextRoleId !== undefined) {
      const role = await this.repo.findRoleById(ctx.organizationId, nextRoleId)
      if (!role) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', `El rol '${nextRoleId}' no existe en la organización.`)
      }
      nextRoleId = role.id
    }

    let nextWebhook: string | undefined = undefined
    if (input.webhookCallbackUrl !== undefined) {
      nextWebhook = input.webhookCallbackUrl.trim()
        ? assertSafeExternalUrl(input.webhookCallbackUrl)
        : ''
    }

    const nextIpAllowlist =
      input.ipAllowlist !== undefined ? validateIpAllowlist(input.ipAllowlist) : undefined

    const updated = await this.repo.updateCustomApiKey(ctx.organizationId, id, {
      name: input.name,
      systemType: input.systemType,
      description: input.description,
      environment: input.environment,
      status: input.status,
      roleId: nextRoleId,
      webhookCallbackUrl: nextWebhook,
      ipAllowlist: nextIpAllowlist,
      rateLimitPerMin: input.rateLimitPerMin,
    })

    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Integración personalizada no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'security',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Integración Personalizada',
      entityId: existing.id,
      summary: `Actualización de integración '${updated.name}' (estado: ${updated.status}).`,
    })

    return updated
  }

  async rotateCustomIntegrationKey(ctx: TenantContext, id: string) {
    const rotated = await this.repo.rotateCustomApiKey(ctx.organizationId, id)
    if (!rotated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Integración personalizada no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'security',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Integración Personalizada',
      entityId: rotated.record.id,
      summary: `Rotación de API Key para '${rotated.record.name}' (${rotated.record.keyPrefix}...).`,
    })

    return {
      ...rotated.record,
      apiKeySecret: rotated.plainSecret,
    }
  }

  async deleteCustomIntegration(ctx: TenantContext, id: string) {
    const existing = await this.getCustomIntegration(ctx, id)
    const deleted = await this.repo.deleteCustomApiKey(ctx.organizationId, id)
    if (!deleted) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Integración personalizada no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'security',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Integración Personalizada',
      entityId: existing.id,
      summary: `Eliminación de integración personalizada '${existing.name}' (${existing.keyPrefix}...).`,
    })
  }

  async testCustomIntegrationEndpoint(
    ctx: TenantContext,
    id: string,
    input: {
      moduleName: string
      sectionName: string
      method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
      payload?: unknown
    }
  ) {
    const integration = await this.getCustomIntegration(ctx, id)
    const role = await this.repo.findRoleById(ctx.organizationId, integration.roleId)

    const LEVEL_RANK: Record<SectionAccessLevel, number> = {
      none: 0,
      view: 1,
      create: 2,
      edit: 3,
      full: 4,
    }
    const METHOD_TO_LEVEL: Record<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', SectionAccessLevel> = {
      GET: 'view',
      POST: 'create',
      PUT: 'edit',
      PATCH: 'edit',
      DELETE: 'full',
    }

    const requiredLevel = METHOD_TO_LEVEL[input.method]
    const grantedLevel: SectionAccessLevel =
      role?.builtInKey === 'admin'
        ? 'full'
        : role?.sectionPermissions?.[input.moduleName]?.[input.sectionName] || 'none'

    const startedAt = Date.now()
    const slugSection = input.sectionName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
    const slugModule = input.moduleName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
    const endpoint = `/api/v1/${slugModule}/${slugSection}`

    let statusCode: number
    let summary: string
    let responseBody: Record<string, unknown>

    if (integration.status === 'revoked') {
      statusCode = 401
      summary = '401 Unauthorized · API Key revocada'
      responseBody = {
        ok: false,
        error: {
          code: 'UNAUTHORIZED',
          message: `La API Key '${integration.name}' está revocada. Rótala para reactivar el acceso.`,
        },
      }
    } else if (integration.status === 'paused') {
      statusCode = 403
      summary = '403 Forbidden · Integración pausada'
      responseBody = {
        ok: false,
        error: {
          code: 'RBAC_FORBIDDEN',
          message: `La integración '${integration.name}' está en estado paused y no acepta peticiones.`,
        },
      }
    } else if (!role || LEVEL_RANK[grantedLevel] < LEVEL_RANK[requiredLevel]) {
      statusCode = 403
      summary = `403 Forbidden · Sin permiso '${requiredLevel}' en ${input.moduleName} > ${input.sectionName}`
      responseBody = {
        ok: false,
        error: {
          code: 'RBAC_FORBIDDEN',
          message: `El rol '${role?.name || integration.roleId}' tiene nivel '${grantedLevel}' y requiere '${requiredLevel}' para ${input.method} ${endpoint}.`,
        },
      }
    } else {
      statusCode = input.method === 'POST' ? 201 : 200
      summary = `${statusCode} OK · Acceso autorizado (${grantedLevel}) en ${input.moduleName} > ${input.sectionName}`
      responseBody = {
        ok: true,
        status: statusCode,
        integration: integration.name,
        role: role.name,
        permissionGranted: grantedLevel,
        endpoint,
        method: input.method,
        simulatedAt: new Date().toISOString(),
        echoPayload: input.payload ?? null,
      }
    }

    const latencyMs = Math.max(8, Date.now() - startedAt + 14)
    const logEntry = {
      id: `ext-log-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: new Date().toISOString(),
      method: input.method,
      endpoint,
      module: input.moduleName,
      section: input.sectionName,
      statusCode,
      latencyMs,
      summary,
      source: 'simulator',
    }

    const updatedIntegration = await this.repo.appendCustomApiKeyLog(
      ctx.organizationId,
      id,
      logEntry,
      true
    )

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'security',
      operation: 'read',
      actorName: ctx.actorName,
      entityType: 'Prueba Endpoint API',
      entityId: integration.id,
      summary: `${input.method} ${endpoint} desde '${integration.name}' -> HTTP ${statusCode}.`,
    })

    return {
      statusCode,
      latencyMs,
      body: responseBody,
      log: logEntry,
      integration: updatedIntegration || integration,
    }
  }

  async clearIntegrationLogs(ctx: TenantContext, integrationId: string | 'all') {
    if (integrationId !== 'all') {
      const [custom, commercial] = await Promise.all([
        this.repo.findApiKeyById(ctx.organizationId, integrationId),
        this.repo.findCommercialIntegrationById(ctx.organizationId, integrationId),
      ])
      if (!custom && !commercial) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Integración no encontrada.')
      }
    }

    await this.repo.clearIntegrationLogs(ctx.organizationId, integrationId)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Bitácora de Integraciones',
      entityId: integrationId === 'all' ? ctx.organizationId : integrationId,
      summary:
        integrationId === 'all'
          ? 'Limpieza de logs de todas las integraciones.'
          : `Limpieza de logs de integración '${integrationId}'.`,
    })
  }

  // --- Support Tickets ---
  async listTickets(
    ctx: TenantContext,
    query: PaginationQuery,
    filters: { status?: string; priority?: string }
  ) {
    return this.repo.listTickets(ctx.organizationId, query, filters)
  }

  async getTicket(ctx: TenantContext, id: string) {
    const found = await this.repo.findTicketById(ctx.organizationId, id)
    if (!found) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Ticket de soporte no encontrado.')
    return found
  }

  async createTicket(
    ctx: TenantContext,
    input: {
      subject: string
      moduleName: string
      priority?: 'Baja' | 'Media' | 'Alta'
      description: string
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const dup = await this.repo.findTicketByExternal(ctx.organizationId, ext.externalSource, ext.externalId)
      if (dup) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe un ticket vinculado a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const created = await this.repo.createTicket(ctx.organizationId, {
      subject: input.subject.trim(),
      moduleName: input.moduleName.trim(),
      priority: input.priority || 'Media',
      status: 'Abierto',
      requesterName: ctx.actorName,
      requesterUserId: ctx.actorType === 'user' ? ctx.actorId : null,
      description: input.description.trim(),
      notes: [],
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Ticket de Soporte',
      entityId: created.id,
      summary: `Creación de ticket ${created.code} (${created.priority}): ${created.subject}.`,
      externalId: created.externalId,
      externalSource: created.externalSource,
      externalSyncedAt: created.externalSyncedAt,
    })

    return created
  }

  async updateTicket(
    ctx: TenantContext,
    id: string,
    input: {
      subject?: string
      moduleName?: string
      priority?: 'Baja' | 'Media' | 'Alta'
      status?: 'Abierto' | 'En revisión' | 'Resuelto'
      description?: string
    }
  ) {
    await this.getTicket(ctx, id)
    const updated = await this.repo.updateTicket(ctx.organizationId, id, {
      ...(input.subject !== undefined ? { subject: input.subject.trim() } : {}),
      ...(input.moduleName !== undefined ? { moduleName: input.moduleName.trim() } : {}),
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.description !== undefined ? { description: input.description.trim() } : {}),
    })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Ticket no encontrado.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Ticket de Soporte',
      entityId: updated.id,
      summary: `Actualización de ticket ${updated.code} (estado: ${updated.status}).`,
    })
    return updated
  }

  async addTicketNote(ctx: TenantContext, id: string, message: string) {
    const existing = await this.getTicket(ctx, id)
    const nextNote = {
      id: `tkt-note-${crypto.randomBytes(4).toString('hex')}`,
      author: ctx.actorName,
      date: new Date().toISOString(),
      message: message.trim(),
    }
    const updated = await this.repo.updateTicket(ctx.organizationId, id, {
      notes: [...existing.notes, nextNote],
      ...(existing.status === 'Abierto' ? { status: 'En revisión' as const } : {}),
    })
    return updated!
  }

  async deleteTicket(ctx: TenantContext, id: string) {
    const existing = await this.getTicket(ctx, id)
    if (!ctx.isFullAdmin && existing.requesterUserId !== ctx.actorId) {
      throw new AppError(403, 'RBAC_FORBIDDEN', 'Solo administradores o el autor pueden eliminar este ticket.')
    }
    await this.repo.softDeleteTicket(ctx.organizationId, id)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Ticket de Soporte',
      entityId: existing.id,
      summary: `Eliminación de ticket ${existing.code}.`,
    })
  }

  // --- Account Refresh / Formateo de Cuenta (Solo Administrador general de la cuenta) ---
  private async findMfaCredentialForUserInOrg(userId: string, orgIds: string[]) {
    let fallback: { organizationId: string; credential: StoredMfaCredential } | null = null
    for (const orgId of Array.from(new Set(orgIds.filter(Boolean)))) {
      const cred = await this.authRepo.getUserMfaCredential(orgId, userId)
      if (!cred) continue
      const totpReady = Boolean(
        cred.encryptedSecret &&
          (typeof cred.totpVerified === 'boolean' ? cred.totpVerified : Boolean(cred.enrolledAt))
      )
      if (totpReady || (cred.fido2Credentials && cred.fido2Credentials.length > 0)) {
        return { organizationId: orgId, credential: cred, totpReady }
      }
      if (!fallback) {
        fallback = { organizationId: orgId, credential: cred }
      }
    }
    return fallback ? { ...fallback, totpReady: false } : { organizationId: orgIds[0] || '', credential: null, totpReady: false }
  }

  private async assertAccountGeneralAdmin(ctx: TenantContext) {
    if (ctx.actorType !== 'user') {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN',
        'Las llaves de API externas no pueden ejecutar ni autorizar el formateo (Refresh) de la cuenta.'
      )
    }

    const [actor, ownerSummary] = await Promise.all([
      this.authRepo.findUserById(ctx.actorId),
      this.authRepo.getAccountGeneralAdminSummary(ctx.organizationId),
    ])

    if (!actor || actor.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Sesión de usuario inválida o suspendida.')
    }

    const orgRoles = actor.rolesByOrg[ctx.organizationId] || []
    const isGeneralAdmin = Boolean(
      ownerSummary.userId &&
        actor.id === ownerSummary.userId &&
        orgRoles.includes('Administrador')
    )

    if (!isGeneralAdmin) {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN',
        'Solo el Administrador general titular de la cuenta puede ejecutar el formateo (Refresh) de la base de datos. Los demás administradores no tienen permiso para esta acción.'
      )
    }

    return { actor, ownerSummary }
  }

  async getAccountRefreshPreview(ctx: TenantContext) {
    const [snapshot, ownerSummary, currentUser] = await Promise.all([
      this.repo.getAccountRefreshSnapshot(ctx.organizationId),
      this.authRepo.getAccountGeneralAdminSummary(ctx.organizationId),
      ctx.actorType === 'user' ? this.authRepo.findUserById(ctx.actorId) : Promise.resolve(undefined),
    ])

    const isAccountGeneralAdmin = Boolean(
      ctx.actorType === 'user' &&
        currentUser &&
        currentUser.status === 'active' &&
        ownerSummary.userId &&
        currentUser.id === ownerSummary.userId &&
        (currentUser.rolesByOrg[ctx.organizationId] || []).includes('Administrador')
    )

    let hasTotp = false
    let fido2KeysCount = 0
    if (currentUser && isAccountGeneralAdmin) {
      const mfa = await this.findMfaCredentialForUserInOrg(currentUser.id, [
        ctx.organizationId,
        ...currentUser.organizationIds,
      ])
      hasTotp = mfa.totpReady
      fido2KeysCount = mfa.credential?.fido2Credentials?.length || 0
    }

    return {
      isAccountGeneralAdmin,
      generalAdminHolder: {
        fullName: ownerSummary.fullName,
        emailHint: maskEmailHint(ownerSummary.email),
      },
      securityRequirements: {
        requiresPasswordConsent: true,
        requiresSecondFactor: true,
        hasTotp,
        fido2KeysCount,
      },
      proposalFlow: [
        {
          step: 1,
          title: 'Revisión de alcance y control exclusivo',
          description:
            'El sistema audita los registros vivos en base de datos y verifica que el solicitante sea exclusivamente el Administrador general titular de la cuenta (otros administradores quedan bloqueados).',
        },
        {
          step: 2,
          title: 'Validación 1 · Contraseña de consentimiento',
          description:
            'Se exige la contraseña actual del Administrador general y la frase de confirmación FORMATEAR CUENTA como consentimiento explícito e irreversible.',
        },
        {
          step: 3,
          title: 'Validación 2 · Verificación criptográfica (TOTP y/o FIDO2)',
          description:
            'Antes de tocar la base de datos, el titular debe aprobar un desafío con su app autenticadora TOTP (o código de respaldo) y/o su llave física o Passkey FIDO2.',
        },
        {
          step: 4,
          title: 'Limpieza transaccional atómica y preservación maestra',
          description:
            'En una única transacción se eliminan todos los registros operativos/transaccionales en orden seguro, se reinician saldos bancarios y contables a $0.00 y se mantienen intactos todos los datos maestros y configuraciones.',
        },
      ],
      ...snapshot,
    }
  }

  async requestAccountRefreshFido2Options(ctx: TenantContext, webauthnCtx: WebAuthnContext) {
    const { actor } = await this.assertAccountGeneralAdmin(ctx)
    const { organizationId: credOrgId, credential } = await this.findMfaCredentialForUserInOrg(
      actor.id,
      [ctx.organizationId, ...actor.organizationIds]
    )
    const keys = credential?.fido2Credentials || []
    if (!credOrgId || keys.length === 0) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'No tienes llaves FIDO2 o Passkeys registradas en Seguridad. Utiliza tu código TOTP.'
      )
    }

    const options = await generateAuthenticationOptions({
      rpID: webauthnCtx.rpID,
      allowCredentials: keys.map((k) => ({
        id: k.id,
        transports: k.transports as AuthenticatorTransport[] | undefined,
      })),
      userVerification: 'preferred',
    })

    await this.authRepo.saveUserMfaCredential(credOrgId, actor.id, {
      pendingWebAuthnChallenge: {
        challenge: options.challenge,
        rpID: webauthnCtx.rpID,
        origin: webauthnCtx.expectedOrigin,
        expiresAt: new Date(Date.now() + WEBAUTHN_STEPUP_TTL_MS).toISOString(),
      },
    })

    return { options }
  }

  async executeAccountRefresh(
    ctx: TenantContext,
    input: {
      password: string
      confirmPhrase: string
      totpCode?: string
      fido2Credential?: Record<string, unknown>
    }
  ) {
    const { actor } = await this.assertAccountGeneralAdmin(ctx)

    const lockKey = `${ctx.organizationId}:${actor.id}`
    const lockRecord = accountRefreshFailures.get(lockKey)
    if (lockRecord && lockRecord.lockedUntil > Date.now()) {
      throw new AppError(
        429,
        'RATE_LIMIT_EXCEEDED',
        'Demasiados intentos fallidos al validar el formateo de cuenta. Espera 15 minutos antes de reintentar.'
      )
    }

    const recordFail = () => {
      const now = Date.now()
      const prev = accountRefreshFailures.get(lockKey)
      const nextCount = prev && prev.lockedUntil <= now ? prev.count + 1 : 1
      accountRefreshFailures.set(lockKey, {
        count: nextCount,
        lockedUntil: nextCount >= ACCOUNT_REFRESH_MAX_FAILURES ? now + ACCOUNT_REFRESH_LOCKOUT_MS : 0,
      })
    }

    if (input.confirmPhrase.trim().toUpperCase() !== 'FORMATEAR CUENTA') {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Debes escribir exactamente la frase de confirmación: FORMATEAR CUENTA.'
      )
    }

    // Validación 1: Contraseña del Administrador general para consentimiento
    let passwordOk = false
    if (env.adminBootstrapPasscode) {
      const pBuf = Buffer.from(input.password, 'utf8')
      const eBuf = Buffer.from(env.adminBootstrapPasscode, 'utf8')
      passwordOk = pBuf.length === eBuf.length && crypto.timingSafeEqual(pBuf, eBuf)
    }
    if (!passwordOk) {
      const pwCheck = await verifyPassword(input.password, actor.passwordHash)
      passwordOk = pwCheck.valid
    }
    if (!passwordOk) {
      recordFail()
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'Validación 1 fallida: la contraseña de consentimiento es incorrecta.'
      )
    }

    // Validación 2: TOTP y/o FIDO2
    const hasTotpInput = Boolean(input.totpCode && input.totpCode.trim())
    const hasFido2Input = Boolean(input.fido2Credential && typeof input.fido2Credential === 'object')
    if (!hasTotpInput && !hasFido2Input) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Se requiere la segunda validación mediante código TOTP y/o verificación biométrica/llave FIDO2.'
      )
    }

    const { organizationId: credOrgId, credential: cred, totpReady } =
      await this.findMfaCredentialForUserInOrg(actor.id, [
        ctx.organizationId,
        ...actor.organizationIds,
      ])

    if (!credOrgId || !cred) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Tu cuenta titular no tiene un segundo factor (TOTP o FIDO2) configurado. Configúralo en Seguridad antes de formatear.'
      )
    }

    const verifiedFactors: string[] = []

    if (hasTotpInput) {
      const rawCode = input.totpCode!.trim()
      let totpMatched = false
      if (totpReady && cred.encryptedSecret) {
        const plainSecret = decryptMfaSecret(cred.encryptedSecret)
        totpMatched = verifyTotpCode(plainSecret, rawCode)
      }
      if (!totpMatched && Array.isArray(cred.recoveryHashes) && cred.recoveryHashes.length > 0) {
        const submittedHash = hashRecoveryCode(rawCode)
        const matchIdx = cred.recoveryHashes.findIndex((h) => timingSafeHexEqual(h, submittedHash))
        if (matchIdx !== -1) {
          totpMatched = true
          const remaining = cred.recoveryHashes.filter((_, idx) => idx !== matchIdx)
          await this.authRepo.saveUserMfaCredential(credOrgId, actor.id, {
            recoveryHashes: remaining,
          })
        }
      }
      if (!totpMatched) {
        recordFail()
        throw new AppError(
          401,
          'UNAUTHORIZED',
          'Validación 2 fallida: el código TOTP o código de respaldo es inválido o expiró.'
        )
      }
      verifiedFactors.push('TOTP')
    }

    if (hasFido2Input) {
      const pending = cred.pendingWebAuthnChallenge
      if (!pending) {
        throw new AppError(
          401,
          'UNAUTHORIZED',
          'No hay un desafío FIDO2 activo para confirmar el formateo. Solicita la verificación FIDO2 nuevamente.'
        )
      }

      // Consume single-use challenge immediately before signature verification
      await this.authRepo.saveUserMfaCredential(credOrgId, actor.id, {
        pendingWebAuthnChallenge: null,
      })

      if (Date.parse(pending.expiresAt) < Date.now()) {
        recordFail()
        throw new AppError(401, 'UNAUTHORIZED', 'El desafío FIDO2 expiró. Intenta nuevamente.')
      }

      const assertion = input.fido2Credential as unknown as AuthenticationResponseJSON
      const keys = cred.fido2Credentials || []
      const matchedKey = keys.find((k) => k.id === assertion.id)
      if (!matchedKey) {
        recordFail()
        throw new AppError(
          401,
          'UNAUTHORIZED',
          'La llave FIDO2 utilizada no pertenece a esta cuenta titular.'
        )
      }

      let verification
      try {
        verification = await verifyAuthenticationResponse({
          response: assertion,
          expectedChallenge: pending.challenge,
          expectedOrigin: pending.origin,
          expectedRPID: pending.rpID,
          credential: {
            id: matchedKey.id,
            publicKey: base64UrlToUint8Array(matchedKey.publicKeyB64),
            counter: matchedKey.counter,
            transports: matchedKey.transports as AuthenticatorTransport[] | undefined,
          },
          requireUserVerification: false,
        })
      } catch (err) {
        recordFail()
        throw new AppError(
          401,
          'UNAUTHORIZED',
          err instanceof Error
            ? `Validación FIDO2 fallida: ${err.message}`
            : 'Firma criptográfica FIDO2 inválida.'
        )
      }

      if (!verification.verified) {
        recordFail()
        throw new AppError(401, 'UNAUTHORIZED', 'Autenticación FIDO2 rechazada.')
      }

      const now = new Date().toISOString()
      const updatedKeys = keys.map((k) =>
        k.id === matchedKey.id
          ? {
              ...k,
              counter: verification.authenticationInfo.newCounter,
              lastUsedAt: now,
            }
          : k
      )
      await this.authRepo.saveUserMfaCredential(credOrgId, actor.id, {
        fido2Credentials: updatedKeys,
        pendingWebAuthnChallenge: null,
      })
      verifiedFactors.push('FIDO2')
    }

    accountRefreshFailures.delete(lockKey)

    const wipeResult = await this.repo.executeAccountRefreshWipe(ctx.organizationId, {
      actorUserId: actor.id,
      actorName: actor.fullName,
      actorEmail: actor.email,
    })

    return {
      ok: true,
      executedBy: {
        id: actor.id,
        fullName: actor.fullName,
        email: actor.email,
      },
      verifiedFactors,
      ...wipeResult,
    }
  }
}
