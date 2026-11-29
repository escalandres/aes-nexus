import {
  createDefaultReturnWorkflows,
  type DepartmentEntity,
  type LocationEntity,
  type ReturnWorkflowEntity,
  type ReturnWorkflowStepRuleEntity,
} from '../db/storage.ts'
import { AppError } from '../errors/AppError.ts'
import { AdminRepository } from '../repositories/admin.repository.ts'
import { AuditRepository, type AuditListFilters } from '../repositories/audit.repository.ts'
import { EmpresaRepository } from '../repositories/empresa.repository.ts'
import { ExternalMappingsRepository } from '../repositories/externalMappings.repository.ts'
import type { PaginationQuery, TenantContext } from '../types/common.ts'
import { resolveExternalFields } from './integrations.service.ts'

function validateWorkflowConfig(
  entityKind: 'customer' | 'supplier',
  initialStatus: string,
  steps: ReturnWorkflowStepRuleEntity[]
) {
  if (!Array.isArray(steps) || steps.length === 0) {
    throw new AppError(422, 'VALIDATION_ERROR', `El flujo de devoluciones '${entityKind}' requiere al menos una etapa.`)
  }
  const statusSet = new Set(steps.map((s) => s.status.trim()))
  if (!statusSet.has(initialStatus.trim())) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      `El estado inicial '${initialStatus}' no existe dentro de las etapas configuradas.`
    )
  }

  const initialStep = steps.find((s) => s.status === initialStatus)
  if (!initialStep?.enabled) {
    throw new AppError(422, 'VALIDATION_ERROR', `El estado inicial '${initialStatus}' debe permanecer habilitado.`)
  }

  for (const step of steps) {
    if (step.isFinalState && step.allowedNextStatuses.length > 0) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        `El estado final '${step.status}' no puede tener transiciones salientes.`
      )
    }
    for (const nextStatus of step.allowedNextStatuses) {
      if (!statusSet.has(nextStatus)) {
        throw new AppError(
          422,
          'VALIDATION_ERROR',
          `La transición hacia '${nextStatus}' desde '${step.status}' no corresponde a una etapa válida.`
        )
      }
    }
  }
}

export class AdminService {
  private readonly adminRepo = new AdminRepository()
  private readonly empresaRepo = new EmpresaRepository()
  private readonly auditRepo = new AuditRepository()
  private readonly mappingsRepo = new ExternalMappingsRepository()

  // --- Summary ---
  async getSummary(ctx: TenantContext) {
    const fullQuery: PaginationQuery = {
      page: 1,
      pageSize: 1000,
      search: '',
      sortBy: 'updatedAt',
      sortDir: 'desc',
      includeDeleted: false,
    }

    const [subsidiaries, departments, locations, workflows, auditLogs] = await Promise.all([
      this.empresaRepo.list(ctx.organizationId, fullQuery, ctx.requestId),
      this.adminRepo.listDepartments(ctx.organizationId, fullQuery, ctx.requestId),
      this.adminRepo.listLocations(ctx.organizationId, fullQuery, ctx.requestId),
      this.adminRepo.listReturnWorkflows(ctx.organizationId),
      this.auditRepo.list(ctx.organizationId, { ...fullQuery, pageSize: 20, sortBy: 'timestampIso' }, ctx.requestId),
    ])

    const subRows = subsidiaries.data as Array<{ status?: string; isHeadquarters?: boolean }>
    const deptRows = departments.data as DepartmentEntity[]
    const locRows = locations.data as LocationEntity[]

    const locationsByType: Record<string, number> = {}
    for (const loc of locRows) {
      locationsByType[loc.type] = (locationsByType[loc.type] || 0) + 1
    }

    const customerWf = workflows.find((w) => w.entityKind === 'customer')
    const supplierWf = workflows.find((w) => w.entityKind === 'supplier')
    const countApprovals = (wf?: ReturnWorkflowEntity) =>
      (wf?.steps || []).filter((s) => s.enabled && s.requiresApproval).length
    const countFinalStates = (wf?: ReturnWorkflowEntity) =>
      (wf?.steps || []).filter((s) => s.enabled && s.isFinalState).length
    const countTransitions = (wf?: ReturnWorkflowEntity) =>
      (wf?.steps || []).filter((s) => s.enabled).reduce((sum, s) => sum + s.allowedNextStatuses.length, 0)

    return {
      organizationId: ctx.organizationId,
      subsidiaries: {
        total: subsidiaries.meta.totalItems,
        active: subRows.filter((s) => s.status === 'Activa').length,
        headquarters: subRows.filter((s) => s.isHeadquarters).length,
      },
      departments: {
        total: departments.meta.totalItems,
        active: deptRows.filter((d) => d.status === 'Activo').length,
      },
      locations: {
        total: locations.meta.totalItems,
        active: locRows.filter((l) => l.status === 'Activa').length,
        byType: locationsByType,
      },
      returnWorkflows: {
        configured: workflows.length,
        customerApprovals: countApprovals(customerWf),
        supplierApprovals: countApprovals(supplierWf),
        totalApprovals: countApprovals(customerWf) + countApprovals(supplierWf),
        finalStates: countFinalStates(customerWf) + countFinalStates(supplierWf),
        totalTransitions: countTransitions(customerWf) + countTransitions(supplierWf),
      },
      audit: {
        totalEvents: auditLogs.meta.totalItems,
        recentEvents: auditLogs.data.slice(0, 10),
      },
    }
  }

  // --- Departments ---
  async listDepartments(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; subsidiaryId?: string }
  ) {
    return this.adminRepo.listDepartments(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getDepartment(ctx: TenantContext, id: string) {
    const dept = await this.adminRepo.findDepartmentById(ctx.organizationId, id)
    if (!dept) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Departamento no encontrado.')
    return dept
  }

  async createDepartment(
    ctx: TenantContext,
    input: {
      code: string
      name: string
      costCenter: string
      leader: string
      subsidiaryId?: string | null
      locationId?: string | null
      status?: 'Activo' | 'Inactivo'
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const normalizedCode = input.code.trim().toUpperCase()
    const duplicateCode = await this.adminRepo.findDepartmentByCode(ctx.organizationId, normalizedCode)
    if (duplicateCode) {
      throw new AppError(409, 'DUPLICATE_FOLIO', `Ya existe un departamento con el código '${normalizedCode}'.`)
    }

    if (input.subsidiaryId) {
      const sub = await this.empresaRepo.findById(ctx.organizationId, input.subsidiaryId)
      if (!sub) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Subsidiaria asociada no encontrada.')
    }

    if (input.locationId) {
      const loc = await this.adminRepo.findLocationById(ctx.organizationId, input.locationId)
      if (!loc) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Ubicación asociada no encontrada.')
    }

    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const duplicate = await this.adminRepo.findDepartmentByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (duplicate) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe un departamento registrado para ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const created = await this.adminRepo.createDepartment(ctx.organizationId, {
      code: normalizedCode,
      name: input.name.trim(),
      costCenter: input.costCenter.trim().toUpperCase(),
      leader: input.leader.trim(),
      subsidiaryId: input.subsidiaryId ?? null,
      locationId: input.locationId ?? null,
      status: input.status ?? 'Activo',
      ...ext,
    })

    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType: 'department',
        entityId: created.id,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Departamento',
      entityId: created.id,
      summary: `Alta de departamento '${created.name}' (${created.code}).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateDepartment(ctx: TenantContext, id: string, patch: Record<string, unknown>) {
    const existing = await this.getDepartment(ctx, id)

    if (typeof patch.code === 'string') {
      const normalizedCode = patch.code.trim().toUpperCase()
      const collision = await this.adminRepo.findDepartmentByCode(ctx.organizationId, normalizedCode)
      if (collision && collision.id !== id) {
        throw new AppError(409, 'DUPLICATE_FOLIO', `El código '${normalizedCode}' pertenece a otro departamento.`)
      }
      patch.code = normalizedCode
    }

    if (typeof patch.subsidiaryId === 'string' && patch.subsidiaryId) {
      const sub = await this.empresaRepo.findById(ctx.organizationId, patch.subsidiaryId)
      if (!sub) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Subsidiaria asociada no encontrada.')
    }

    if (typeof patch.locationId === 'string' && patch.locationId) {
      const loc = await this.adminRepo.findLocationById(ctx.organizationId, patch.locationId)
      if (!loc) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Ubicación asociada no encontrada.')
    }

    let extPatch: Record<string, unknown> = {}
    if (patch.externalId !== undefined || patch.externalSource !== undefined) {
      const ext = resolveExternalFields(ctx, {
        externalId: (patch.externalId as string | null | undefined) ?? existing.externalId,
        externalSource: (patch.externalSource as string | null | undefined) ?? existing.externalSource,
      })
      if (ext.externalId && ext.externalSource) {
        const collision = await this.adminRepo.findDepartmentByExternal(
          ctx.organizationId,
          ext.externalSource,
          ext.externalId
        )
        if (collision && collision.id !== id) {
          throw new AppError(
            409,
            'DUPLICATE_EXTERNAL_ID',
            `El ID externo ${ext.externalSource}:${ext.externalId} pertenece a otro departamento.`
          )
        }
        await this.mappingsRepo.upsertMapping({
          organizationId: ctx.organizationId,
          entityType: 'department',
          entityId: id,
          externalSystem: ext.externalSource,
          externalId: ext.externalId,
        })
      }
      extPatch = ext
    }

    const updated = await this.adminRepo.updateDepartment(ctx.organizationId, id, { ...patch, ...extPatch })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Departamento no encontrado.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Departamento',
      entityId: id,
      summary: `Actualización de departamento '${updated.name}' (${updated.code}).`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    return updated
  }

  async deleteDepartment(ctx: TenantContext, id: string) {
    const existing = await this.getDepartment(ctx, id)
    await this.adminRepo.softDeleteDepartment(ctx.organizationId, id)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Departamento',
      entityId: id,
      summary: `Baja lógica de departamento '${existing.name}' (${existing.code}).`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }

  // --- Locations ---
  async listLocations(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; type?: string; subsidiaryId?: string }
  ) {
    return this.adminRepo.listLocations(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getLocation(ctx: TenantContext, id: string) {
    const loc = await this.adminRepo.findLocationById(ctx.organizationId, id)
    if (!loc) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Ubicación no encontrada.')
    return loc
  }

  async createLocation(
    ctx: TenantContext,
    input: {
      code: string
      name: string
      type: 'Oficina' | 'Sucursal' | 'Almacén' | 'Centro de distribución'
      city: string
      state: string
      address: string
      subsidiaryId?: string | null
      status?: 'Activa' | 'Inactiva'
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const normalizedCode = input.code.trim().toUpperCase()
    const duplicateCode = await this.adminRepo.findLocationByCode(ctx.organizationId, normalizedCode)
    if (duplicateCode) {
      throw new AppError(409, 'DUPLICATE_FOLIO', `Ya existe una ubicación con el código '${normalizedCode}'.`)
    }

    if (input.subsidiaryId) {
      const sub = await this.empresaRepo.findById(ctx.organizationId, input.subsidiaryId)
      if (!sub) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Subsidiaria asociada no encontrada.')
    }

    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const duplicate = await this.adminRepo.findLocationByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (duplicate) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe una ubicación registrada para ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const created = await this.adminRepo.createLocation(ctx.organizationId, {
      code: normalizedCode,
      name: input.name.trim(),
      type: input.type,
      city: input.city.trim(),
      state: input.state.trim(),
      address: input.address.trim(),
      subsidiaryId: input.subsidiaryId ?? null,
      status: input.status ?? 'Activa',
      ...ext,
    })

    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType: 'location',
        entityId: created.id,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Ubicación Física',
      entityId: created.id,
      summary: `Alta de ubicación '${created.name}' (${created.code}).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateLocation(ctx: TenantContext, id: string, patch: Record<string, unknown>) {
    const existing = await this.getLocation(ctx, id)

    if (typeof patch.code === 'string') {
      const normalizedCode = patch.code.trim().toUpperCase()
      const collision = await this.adminRepo.findLocationByCode(ctx.organizationId, normalizedCode)
      if (collision && collision.id !== id) {
        throw new AppError(409, 'DUPLICATE_FOLIO', `El código '${normalizedCode}' pertenece a otra ubicación.`)
      }
      patch.code = normalizedCode
    }

    if (typeof patch.subsidiaryId === 'string' && patch.subsidiaryId) {
      const sub = await this.empresaRepo.findById(ctx.organizationId, patch.subsidiaryId)
      if (!sub) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Subsidiaria asociada no encontrada.')
    }

    let extPatch: Record<string, unknown> = {}
    if (patch.externalId !== undefined || patch.externalSource !== undefined) {
      const ext = resolveExternalFields(ctx, {
        externalId: (patch.externalId as string | null | undefined) ?? existing.externalId,
        externalSource: (patch.externalSource as string | null | undefined) ?? existing.externalSource,
      })
      if (ext.externalId && ext.externalSource) {
        const collision = await this.adminRepo.findLocationByExternal(
          ctx.organizationId,
          ext.externalSource,
          ext.externalId
        )
        if (collision && collision.id !== id) {
          throw new AppError(
            409,
            'DUPLICATE_EXTERNAL_ID',
            `El ID externo ${ext.externalSource}:${ext.externalId} pertenece a otra ubicación.`
          )
        }
        await this.mappingsRepo.upsertMapping({
          organizationId: ctx.organizationId,
          entityType: 'location',
          entityId: id,
          externalSystem: ext.externalSource,
          externalId: ext.externalId,
        })
      }
      extPatch = ext
    }

    const updated = await this.adminRepo.updateLocation(ctx.organizationId, id, { ...patch, ...extPatch })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Ubicación no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Ubicación Física',
      entityId: id,
      summary: `Actualización de ubicación '${updated.name}' (${updated.code}).`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    return updated
  }

  async deleteLocation(ctx: TenantContext, id: string) {
    const existing = await this.getLocation(ctx, id)
    await this.adminRepo.softDeleteLocation(ctx.organizationId, id)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Ubicación Física',
      entityId: id,
      summary: `Baja lógica de ubicación '${existing.name}' (${existing.code}).`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }

  // --- Return Workflows ---
  async getReturnWorkflows(ctx: TenantContext) {
    const list = await this.adminRepo.listReturnWorkflows(ctx.organizationId)
    const defaults = createDefaultReturnWorkflows(ctx.organizationId)
    const customer = list.find((w) => w.entityKind === 'customer') || defaults.find((w) => w.entityKind === 'customer')!
    const supplier = list.find((w) => w.entityKind === 'supplier') || defaults.find((w) => w.entityKind === 'supplier')!
    return { customer, supplier }
  }

  async getReturnWorkflowByKind(ctx: TenantContext, kind: 'customer' | 'supplier') {
    return this.adminRepo.findReturnWorkflowByKind(ctx.organizationId, kind)
  }

  async updateReturnWorkflowByKind(
    ctx: TenantContext,
    kind: 'customer' | 'supplier',
    input: {
      initialStatus: string
      preventDeleteAfterSettlement?: boolean
      steps: ReturnWorkflowStepRuleEntity[]
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    validateWorkflowConfig(kind, input.initialStatus, input.steps)
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const collision = await this.adminRepo.findReturnWorkflowByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (collision && collision.entityKind !== kind) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `El ID externo ${ext.externalSource}:${ext.externalId} pertenece a otro flujo de devoluciones.`
        )
      }
    }

    const saved = await this.adminRepo.upsertReturnWorkflow(ctx.organizationId, {
      entityKind: kind,
      initialStatus: input.initialStatus.trim(),
      preventDeleteAfterSettlement: input.preventDeleteAfterSettlement ?? true,
      updatedBy: ctx.actorName,
      steps: input.steps,
      ...ext,
    })

    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType: 'return_workflow',
        entityId: saved.id,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Flujo de Devoluciones',
      entityId: saved.id,
      summary: `Actualización de flujo de devoluciones (${kind === 'customer' ? 'Clientes' : 'Proveedores'}).`,
      externalId: saved.externalId,
      externalSource: saved.externalSource,
      externalSyncedAt: saved.externalSyncedAt,
    })

    return saved
  }

  async updateReturnWorkflows(
    ctx: TenantContext,
    input: {
      customer?: {
        initialStatus: string
        preventDeleteAfterSettlement?: boolean
        steps: ReturnWorkflowStepRuleEntity[]
        externalId?: string | null
        externalSource?: string | null
      }
      supplier?: {
        initialStatus: string
        preventDeleteAfterSettlement?: boolean
        steps: ReturnWorkflowStepRuleEntity[]
        externalId?: string | null
        externalSource?: string | null
      }
    }
  ) {
    if (!input.customer && !input.supplier) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Debe enviar configuración para customer y/o supplier.')
    }
    if (input.customer) {
      await this.updateReturnWorkflowByKind(ctx, 'customer', input.customer)
    }
    if (input.supplier) {
      await this.updateReturnWorkflowByKind(ctx, 'supplier', input.supplier)
    }
    return this.getReturnWorkflows(ctx)
  }

  async resetReturnWorkflows(ctx: TenantContext) {
    const defaults = createDefaultReturnWorkflows(ctx.organizationId)
    for (const def of defaults) {
      await this.adminRepo.upsertReturnWorkflow(ctx.organizationId, {
        entityKind: def.entityKind,
        initialStatus: def.initialStatus,
        preventDeleteAfterSettlement: def.preventDeleteAfterSettlement,
        updatedBy: ctx.actorName,
        steps: def.steps,
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'settings',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Flujo de Devoluciones',
      entityId: null,
      summary: 'Restauración de flujos estándar de devoluciones (Clientes y Proveedores).',
    })

    return this.getReturnWorkflows(ctx)
  }

  // --- Audit Logs ---
  async listAuditLogs(ctx: TenantContext, query: PaginationQuery, filters?: AuditListFilters) {
    return this.auditRepo.list(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getAuditLog(ctx: TenantContext, id: string) {
    const log = await this.auditRepo.findById(ctx.organizationId, id)
    if (!log) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Registro de auditoría no encontrado.')
    return log
  }
}
