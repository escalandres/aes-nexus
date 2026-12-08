import type { Request, Response } from 'express'
import { z } from 'zod'
import { ConfiguracionService } from '../services/configuracion.service.ts'
import type { RoleSectionPermissions } from '../types/common.ts'
import {
  externalReferenceInputSchema,
  normalizeExternalPayload,
  parsePaginationQuery,
} from '../validators/common.validator.ts'
import { resolveWebAuthnContext } from '../utils/webauthn.ts'

const SECTION_ACCESS_ENUM = z.enum(['none', 'view', 'create', 'edit', 'full'])

const createUserSchema = externalReferenceInputSchema.extend({
  email: z.string().trim().email().max(180),
  fullName: z.string().trim().min(2).max(160),
  password: z.string().min(8).max(128),
  roles: z.array(z.string().trim().min(1).max(80)).min(1).optional(),
  status: z.enum(['active', 'suspended']).optional(),
})

const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(160).optional(),
  password: z.string().min(8).max(128).optional(),
  roles: z.array(z.string().trim().min(1).max(80)).min(1).optional(),
  status: z.enum(['active', 'suspended']).optional(),
})

const resetUserTwoFactorSchema = z.object({
  adminPassword: z.string().min(1).max(128),
})

const defaultNewUserRoleSchema = z.object({
  roleId: z.string().trim().min(1).max(80),
})

const createRoleSchema = externalReferenceInputSchema.extend({
  id: z.string().trim().min(2).max(80).optional(),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(2).max(400),
  sectionPermissions: z.record(z.string(), z.record(z.string(), SECTION_ACCESS_ENUM)),
  forApiIntegration: z.boolean().optional(),
})

const updateRoleSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().min(2).max(400).optional(),
  sectionPermissions: z.record(z.string(), z.record(z.string(), SECTION_ACCESS_ENUM)).optional(),
  forApiIntegration: z.boolean().optional(),
})

const createThresholdSchema = externalReferenceInputSchema.extend({
  category: z.string().trim().min(2).max(120),
  minStock: z.number().int().min(0),
  enabled: z.boolean().optional(),
  mode: z.enum(['inherit_default', 'override_sku']).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  isCustom: z.boolean().optional(),
})

const updateThresholdSchema = createThresholdSchema.partial()

const createCommercialIntegrationSchema = z.object({
  marketplaceId: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(160),
  vendor: z.string().trim().min(2).max(160),
  category: z.string().trim().min(2).max(60),
  description: z.string().trim().max(1000).optional(),
  enabled: z.boolean().optional(),
  environment: z.enum(['production', 'sandbox']).optional(),
  syncInterval: z.enum(['5m', '15m', '30m', '1h', '6h', '24h', 'manual']).optional(),
  endpointLabel: z.string().trim().max(120).optional(),
  endpointUrl: z.string().trim().max(500).optional(),
  apiKeyLabel: z.string().trim().max(120).optional(),
  apiKey: z.string().trim().max(500).optional(),
  apiSecretLabel: z.string().trim().max(120).optional(),
  apiSecret: z.string().trim().max(500).optional(),
  dataSyncedLabel: z.string().trim().max(200).optional(),
})

const updateCommercialIntegrationSchema = z.object({
  enabled: z.boolean().optional(),
  environment: z.enum(['production', 'sandbox']).optional(),
  syncInterval: z.enum(['5m', '15m', '30m', '1h', '6h', '24h', 'manual']).optional(),
  endpointUrl: z.string().trim().max(500).optional(),
  apiKey: z.string().trim().max(500).optional(),
  apiSecret: z.string().trim().max(500).optional(),
})

const updateApiKeyStatusSchema = z.object({
  status: z.enum(['active', 'paused', 'revoked']),
})

const createCustomIntegrationSchema = externalReferenceInputSchema
  .extend({
    name: z.string().trim().min(2).max(140),
    systemType: z.string().trim().min(2).max(40).optional(),
    externalSystem: z.string().trim().min(2).max(40).optional(),
    description: z.string().trim().max(400).optional(),
    environment: z.enum(['production', 'sandbox']).optional(),
    status: z.enum(['active', 'paused', 'revoked']).optional(),
    roleId: z.string().trim().min(1).max(80),
    webhookCallbackUrl: z.string().trim().max(300).optional(),
    ipAllowlist: z.string().trim().max(300).optional(),
    rateLimitPerMin: z.number().int().min(10).max(5000).optional(),
  })
  .refine((d) => Boolean(d.systemType || d.externalSystem), {
    message: 'Se requiere systemType o externalSystem.',
  })

const updateCustomIntegrationSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  systemType: z.string().trim().min(2).max(40).optional(),
  externalSystem: z.string().trim().min(2).max(40).optional(),
  description: z.string().trim().max(400).optional(),
  environment: z.enum(['production', 'sandbox']).optional(),
  status: z.enum(['active', 'paused', 'revoked']).optional(),
  roleId: z.string().trim().min(1).max(80).optional(),
  webhookCallbackUrl: z.string().trim().max(300).optional(),
  ipAllowlist: z.string().trim().max(300).optional(),
  rateLimitPerMin: z.number().int().min(10).max(5000).optional(),
})

const testCustomIntegrationSchema = z.object({
  moduleName: z.string().trim().min(1).max(80),
  sectionName: z.string().trim().min(1).max(120),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).default('GET'),
  payload: z.unknown().optional(),
})

const createTicketSchema = externalReferenceInputSchema.extend({
  subject: z.string().trim().min(3).max(220),
  moduleName: z.string().trim().min(2).max(120),
  priority: z.enum(['Baja', 'Media', 'Alta']).optional(),
  description: z.string().trim().min(5).max(3000),
})

const updateTicketSchema = z.object({
  subject: z.string().trim().min(3).max(220).optional(),
  moduleName: z.string().trim().min(2).max(120).optional(),
  priority: z.enum(['Baja', 'Media', 'Alta']).optional(),
  status: z.enum(['Abierto', 'En revisión', 'Resuelto']).optional(),
  description: z.string().trim().min(5).max(3000).optional(),
})

const addTicketNoteSchema = z.object({
  message: z.string().trim().min(2).max(2000),
})

const operatingCurrencyItemSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'El código de moneda debe seguir el formato ISO-4217 de 3 letras (ej. USD, EUR, GBP).'),
  name: z.string().trim().min(2).max(80),
  symbol: z.string().trim().min(1).max(8),
  rateToMxn: z.number().finite().positive().max(1_000_000),
  decimals: z.union([z.literal(0), z.literal(2), z.literal(4)]).default(2),
  enabled: z.boolean(),
  isCustom: z.boolean().optional(),
  notes: z.string().trim().max(240).optional(),
})

const updateOperatingCurrenciesSchema = z.object({
  allowMultiCurrency: z.boolean().optional(),
  autoConvertReports: z.boolean().optional(),
  currencies: z.array(operatingCurrencyItemSchema).min(1).max(120),
})

const executeAccountRefreshSchema = z
  .object({
    password: z.string().min(1).max(128),
    confirmPhrase: z.string().trim().min(1).max(40),
    totpCode: z.string().trim().max(24).optional(),
    fido2Credential: z.record(z.string(), z.unknown()).optional(),
  })
  .refine(
    (d) => {
      const code = d.totpCode?.trim() || ''
      if (code.length > 0 && code.length < 6) return false
      return Boolean(code.length >= 6 || d.fido2Credential)
    },
    {
      message:
        'Debes proporcionar un código TOTP válido (mínimo 6 caracteres) y/o completar la verificación FIDO2.',
    }
  )

export class ConfiguracionController {
  private readonly service = new ConfiguracionService()

  getSummary = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getAllSettings(req.tenantContext!))
  }

  getOperatingCurrencies = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getOperatingCurrencies(req.tenantContext!))
  }

  updateOperatingCurrencies = async (req: Request, res: Response): Promise<void> => {
    const body = updateOperatingCurrenciesSchema.parse(req.body)
    res.json(await this.service.updateOperatingCurrencies(req.tenantContext!, body))
  }

  getSectionHandler =
    (
      section:
        | 'generalSettings'
        | 'organizationSettings'
        | 'localeSettings'
        | 'securitySettings'
        | 'appearanceSettings'
        | 'notificationSettings'
        | 'planSettings'
        | 'marginAlertSettings'
    ) =>
    async (req: Request, res: Response): Promise<void> => {
      res.json(await this.service.getSectionSettings(req.tenantContext!, section))
    }

  updateSectionHandler =
    (
      section:
        | 'generalSettings'
        | 'organizationSettings'
        | 'localeSettings'
        | 'securitySettings'
        | 'appearanceSettings'
        | 'notificationSettings'
        | 'planSettings'
        | 'marginAlertSettings',
      label: string
    ) =>
    async (req: Request, res: Response): Promise<void> => {
      const patch = z.record(z.string(), z.unknown()).parse(req.body)
      res.json(await this.service.updateSectionSettings(req.tenantContext!, section, label, patch))
    }

  // --- Users ---
  listUsers = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.listUsers(req.tenantContext!))
  }

  getUser = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getUser(req.tenantContext!, String(req.params.id)))
  }

  createUser = async (req: Request, res: Response): Promise<void> => {
    const normalized = normalizeExternalPayload(req.body as Record<string, unknown>)
    const body = createUserSchema.parse(normalized)
    res.status(201).json(await this.service.createUser(req.tenantContext!, body))
  }

  updateUser = async (req: Request, res: Response): Promise<void> => {
    const body = updateUserSchema.parse(req.body)
    res.json(await this.service.updateUser(req.tenantContext!, String(req.params.id), body))
  }

  resetUserTwoFactor = async (req: Request, res: Response): Promise<void> => {
    const body = resetUserTwoFactorSchema.parse(req.body)
    res.json(
      await this.service.resetUserTwoFactor(
        req.tenantContext!,
        String(req.params.id),
        body.adminPassword
      )
    )
  }

  updateDefaultNewUserRole = async (req: Request, res: Response): Promise<void> => {
    const body = defaultNewUserRoleSchema.parse(req.body)
    res.json(await this.service.updateDefaultNewUserRole(req.tenantContext!, body.roleId))
  }

  // --- Roles ---
  listRoles = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.listRoles(req.tenantContext!))
  }

  getRole = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getRole(req.tenantContext!, String(req.params.id)))
  }

  createRole = async (req: Request, res: Response): Promise<void> => {
    const normalized = normalizeExternalPayload(req.body as Record<string, unknown>)
    const body = createRoleSchema.parse(normalized)
    res.status(201).json(
      await this.service.createRole(req.tenantContext!, {
        ...body,
        sectionPermissions: body.sectionPermissions as RoleSectionPermissions,
      })
    )
  }

  updateRole = async (req: Request, res: Response): Promise<void> => {
    const body = updateRoleSchema.parse(req.body)
    res.json(
      await this.service.updateRole(req.tenantContext!, String(req.params.id), {
        ...body,
        sectionPermissions: body.sectionPermissions as RoleSectionPermissions | undefined,
      })
    )
  }

  deleteRole = async (req: Request, res: Response): Promise<void> => {
    await this.service.deleteRole(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Stock Thresholds ---
  listThresholds = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.listThresholds(req.tenantContext!))
  }

  getThreshold = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getThreshold(req.tenantContext!, String(req.params.id)))
  }

  createThreshold = async (req: Request, res: Response): Promise<void> => {
    const normalized = normalizeExternalPayload(req.body as Record<string, unknown>)
    const body = createThresholdSchema.parse(normalized)
    res.status(201).json(await this.service.createThreshold(req.tenantContext!, body))
  }

  updateThreshold = async (req: Request, res: Response): Promise<void> => {
    const normalized = normalizeExternalPayload(req.body as Record<string, unknown>)
    const body = updateThresholdSchema.parse(normalized)
    res.json(await this.service.updateThreshold(req.tenantContext!, String(req.params.id), body))
  }

  deleteThreshold = async (req: Request, res: Response): Promise<void> => {
    await this.service.deleteThreshold(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Commercial Integrations & API Keys ---
  listIntegrations = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.listIntegrations(req.tenantContext!))
  }

  createCommercialIntegration = async (req: Request, res: Response): Promise<void> => {
    const body = createCommercialIntegrationSchema.parse(req.body)
    res.status(201).json(await this.service.createCommercialIntegration(req.tenantContext!, body))
  }

  updateCommercialIntegration = async (req: Request, res: Response): Promise<void> => {
    const body = updateCommercialIntegrationSchema.parse(req.body)
    res.json(
      await this.service.updateCommercialIntegration(req.tenantContext!, String(req.params.id), body)
    )
  }

  syncCommercialIntegration = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.syncCommercialIntegration(req.tenantContext!, String(req.params.id)))
  }

  deleteCommercialIntegration = async (req: Request, res: Response): Promise<void> => {
    await this.service.deleteCommercialIntegration(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  updateApiKeyStatus = async (req: Request, res: Response): Promise<void> => {
    const body = updateApiKeyStatusSchema.parse(req.body)
    res.json(await this.service.updateApiKeyStatus(req.tenantContext!, String(req.params.id), body.status))
  }

  getCustomIntegration = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getCustomIntegration(req.tenantContext!, String(req.params.id)))
  }

  createCustomIntegration = async (req: Request, res: Response): Promise<void> => {
    const normalized = normalizeExternalPayload(req.body as Record<string, unknown>)
    const body = createCustomIntegrationSchema.parse(normalized)
    res.status(201).json(
      await this.service.createCustomIntegration(req.tenantContext!, {
        name: body.name,
        systemType: body.systemType || body.externalSystem || 'Otro',
        description: body.description,
        environment: body.environment,
        status: body.status,
        roleId: body.roleId,
        webhookCallbackUrl: body.webhookCallbackUrl,
        ipAllowlist: body.ipAllowlist,
        rateLimitPerMin: body.rateLimitPerMin,
        externalId: body.externalId,
        externalSource: body.externalSource,
      })
    )
  }

  updateCustomIntegration = async (req: Request, res: Response): Promise<void> => {
    const body = updateCustomIntegrationSchema.parse(req.body)
    res.json(
      await this.service.updateCustomIntegration(req.tenantContext!, String(req.params.id), {
        name: body.name,
        systemType: body.systemType || body.externalSystem,
        description: body.description,
        environment: body.environment,
        status: body.status,
        roleId: body.roleId,
        webhookCallbackUrl: body.webhookCallbackUrl,
        ipAllowlist: body.ipAllowlist,
        rateLimitPerMin: body.rateLimitPerMin,
      })
    )
  }

  rotateCustomIntegrationKey = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.rotateCustomIntegrationKey(req.tenantContext!, String(req.params.id)))
  }

  deleteCustomIntegration = async (req: Request, res: Response): Promise<void> => {
    await this.service.deleteCustomIntegration(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  testCustomIntegrationEndpoint = async (req: Request, res: Response): Promise<void> => {
    const body = testCustomIntegrationSchema.parse(req.body)
    res.json(
      await this.service.testCustomIntegrationEndpoint(req.tenantContext!, String(req.params.id), body)
    )
  }

  clearIntegrationLogs = async (req: Request, res: Response): Promise<void> => {
    const integrationIdRaw =
      typeof req.query.integrationId === 'string'
        ? req.query.integrationId.trim()
        : typeof req.body?.integrationId === 'string'
        ? req.body.integrationId.trim()
        : 'all'
    await this.service.clearIntegrationLogs(req.tenantContext!, integrationIdRaw || 'all')
    res.status(204).send()
  }

  getSchedulerStatus = async (_req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getSchedulerStatus())
  }

  runScheduler = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.runSchedulerForOrg(req.tenantContext!))
  }

  // --- Support Tickets ---
  listTickets = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const filters = {
      status: typeof req.query.status === 'string' ? req.query.status.trim() || undefined : undefined,
      priority: typeof req.query.priority === 'string' ? req.query.priority.trim() || undefined : undefined,
    }
    const result = await this.service.listTickets(req.tenantContext!, query, filters)
    result.meta.requestId = req.tenantContext!.requestId
    res.json(result)
  }

  getTicket = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getTicket(req.tenantContext!, String(req.params.id)))
  }

  createTicket = async (req: Request, res: Response): Promise<void> => {
    const normalized = normalizeExternalPayload(req.body as Record<string, unknown>)
    const body = createTicketSchema.parse(normalized)
    res.status(201).json(await this.service.createTicket(req.tenantContext!, body))
  }

  updateTicket = async (req: Request, res: Response): Promise<void> => {
    const body = updateTicketSchema.parse(req.body)
    res.json(await this.service.updateTicket(req.tenantContext!, String(req.params.id), body))
  }

  addTicketNote = async (req: Request, res: Response): Promise<void> => {
    const body = addTicketNoteSchema.parse(req.body)
    res.status(201).json(await this.service.addTicketNote(req.tenantContext!, String(req.params.id), body.message))
  }

  deleteTicket = async (req: Request, res: Response): Promise<void> => {
    await this.service.deleteTicket(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Account Refresh / Formateo de Cuenta ---
  getAccountRefreshPreview = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getAccountRefreshPreview(req.tenantContext!))
  }

  requestAccountRefreshFido2Options = async (req: Request, res: Response): Promise<void> => {
    const webauthnCtx = resolveWebAuthnContext(req)
    res.json(await this.service.requestAccountRefreshFido2Options(req.tenantContext!, webauthnCtx))
  }

  executeAccountRefresh = async (req: Request, res: Response): Promise<void> => {
    const body = executeAccountRefreshSchema.parse(req.body)
    res.json(await this.service.executeAccountRefresh(req.tenantContext!, body))
  }
}
