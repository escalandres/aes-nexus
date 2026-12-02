import crypto from 'node:crypto'
import { AppError } from '../errors/AppError.ts'
import { AuditRepository } from '../repositories/audit.repository.ts'
import { ConfiguracionRepository } from '../repositories/configuracion.repository.ts'
import type {
  PaginationQuery,
  RoleSectionPermissions,
  SectionAccessLevel,
  TenantContext,
} from '../types/common.ts'
import { validateIpAllowlist } from '../utils/ipAllowlist.ts'
import { assertSafeExternalUrl } from '../utils/urlSecurity.ts'
import { resolveExternalFields } from './integrations.service.ts'
import { dispatchCommercialIntegrationSync, schedulerService } from './scheduler.service.ts'

export { assertSafeExternalUrl }

export class ConfiguracionService {
  private readonly repo = new ConfiguracionRepository()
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
    const updated = await this.repo.updateSettingsSection(ctx.organizationId, section, patch)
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
    if (existing.id === 'Administrador' || existing.builtInKey === 'admin') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'El rol nativo Administrador General es inmutable por seguridad.'
      )
    }
    const updated = await this.repo.updateRole(ctx.organizationId, roleId, {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.description !== undefined ? { description: input.description.trim() } : {}),
      ...(input.sectionPermissions !== undefined ? { sectionPermissions: input.sectionPermissions } : {}),
      ...(input.forApiIntegration !== undefined ? { forApiIntegration: input.forApiIntegration } : {}),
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
    if (existing.id === 'Administrador' || existing.builtInKey) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Los roles integrados del sistema no pueden eliminarse.'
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
}
