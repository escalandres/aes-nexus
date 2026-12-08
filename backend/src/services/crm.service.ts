import crypto from 'node:crypto'
import type {
  CrmActivityEntity,
  OpportunityEntity,
  OpportunityStage,
  PayrollReceiptLineEntity,
  PayrollRunEntity,
  SupplierSubsidiaryAssignmentEntity,
} from '../db/storage.ts'
import { AppError } from '../errors/AppError.ts'
import { ActivityRepository } from '../repositories/activity.repository.ts'
import { AuditRepository } from '../repositories/audit.repository.ts'
import { ClientsRepository } from '../repositories/clients.repository.ts'
import { EmpleadoRepository } from '../repositories/empleado.repository.ts'
import { EmpresaRepository } from '../repositories/empresa.repository.ts'
import { ExternalMappingsRepository } from '../repositories/externalMappings.repository.ts'
import { OpportunityRepository } from '../repositories/opportunity.repository.ts'
import { PayrollRepository } from '../repositories/payroll.repository.ts'
import { SupplierBankAccountRepository } from '../repositories/supplierBankAccount.repository.ts'
import {
  normalizeVendorSubsidiaryAssignments,
  VendorsRepository,
} from '../repositories/vendors.repository.ts'
import type { PaginationQuery, TenantContext } from '../types/common.ts'
import { resolveExternalFields } from './integrations.service.ts'

const DEFAULT_STAGE_PROBABILITY: Record<OpportunityStage, number> = {
  Prospecto: 20,
  Calificada: 40,
  Propuesta: 65,
  Negociación: 85,
  Ganada: 100,
  Perdida: 0,
}

function normalizePayrollReceipts(
  receipts: Array<Partial<PayrollReceiptLineEntity> & { employeeId: string; employeeName: string }>
): PayrollReceiptLineEntity[] {
  return receipts.map((r) => {
    const baseGross = Number(r.baseGross ?? 0)
    const bonuses = Number(r.bonuses ?? 0)
    const isrDeduction = Number(r.isrDeduction ?? 0)
    const imssDeduction = Number(r.imssDeduction ?? 0)
    const otherDeductions = Number(r.otherDeductions ?? 0)
    const computedNet = Math.max(0, baseGross + bonuses - isrDeduction - imssDeduction - otherDeductions)
    return {
      id: r.id?.trim() || crypto.randomUUID(),
      employeeId: r.employeeId,
      employeeCode: r.employeeCode?.trim() || '',
      employeeName: r.employeeName.trim(),
      roleTitle: r.roleTitle?.trim() || '',
      departmentName: r.departmentName?.trim() || '',
      ...(r.primarySubsidiaryId !== undefined
        ? { primarySubsidiaryId: r.primarySubsidiaryId || null }
        : {}),
      ...(r.primarySubsidiaryName !== undefined
        ? { primarySubsidiaryName: r.primarySubsidiaryName?.trim() || null }
        : {}),
      ...(r.bankName ? { bankName: r.bankName.trim() } : {}),
      ...(r.clabe ? { clabe: r.clabe.trim() } : {}),
      daysWorked: Number(r.daysWorked ?? 15),
      baseGross,
      bonuses,
      isrDeduction,
      imssDeduction,
      otherDeductions,
      netPay: r.netPay !== undefined ? Number(r.netPay) : computedNet,
    }
  })
}

function summarizeReceipts(receipts: PayrollReceiptLineEntity[]) {
  const totalGross = receipts.reduce((sum, r) => sum + Number(r.baseGross || 0), 0)
  const totalBonuses = receipts.reduce((sum, r) => sum + Number(r.bonuses || 0), 0)
  const totalDeductions = receipts.reduce(
    (sum, r) => sum + Number(r.isrDeduction || 0) + Number(r.imssDeduction || 0) + Number(r.otherDeductions || 0),
    0
  )
  const totalNet = receipts.reduce((sum, r) => sum + Number(r.netPay || 0), 0)
  return {
    employeesCount: receipts.length,
    totalGross: Number(totalGross.toFixed(2)),
    totalBonuses: Number(totalBonuses.toFixed(2)),
    totalDeductions: Number(totalDeductions.toFixed(2)),
    totalNet: Number(totalNet.toFixed(2)),
  }
}

export class CrmService {
  private readonly clientsRepo = new ClientsRepository()
  private readonly vendorsRepo = new VendorsRepository()
  private readonly bankAccountsRepo = new SupplierBankAccountRepository()
  private readonly employeesRepo = new EmpleadoRepository()
  private readonly empresaRepo = new EmpresaRepository()
  private readonly payrollRepo = new PayrollRepository()
  private readonly opportunitiesRepo = new OpportunityRepository()
  private readonly activitiesRepo = new ActivityRepository()
  private readonly mappingsRepo = new ExternalMappingsRepository()
  private readonly auditRepo = new AuditRepository()

  private async validateTenantSubsidiaryIds(organizationId: string, candidateIds: string[]) {
    const uniqueIds = Array.from(new Set(candidateIds.filter(Boolean)))
    if (uniqueIds.length === 0) return
    await Promise.all(
      uniqueIds.map(async (subId) => {
        const sub = await this.empresaRepo.findById(organizationId, subId)
        if (!sub) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Una o más subsidiarias seleccionadas no existen o no pertenecen a la organización.'
          )
        }
      })
    )
  }

  private async resolvePayrollSubsidiaryContext(
    organizationId: string,
    subsidiaryId: string | null | undefined,
    subsidiaryName: string | null | undefined,
    receipts: PayrollReceiptLineEntity[]
  ): Promise<{
    subsidiaryId: string | null
    subsidiaryName: string | null
    receipts: PayrollReceiptLineEntity[]
  }> {
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    const cleanRunSubId =
      typeof subsidiaryId === 'string' && subsidiaryId.trim() ? subsidiaryId.trim() : null

    const subIdsToCheck: string[] = []
    if (cleanRunSubId) subIdsToCheck.push(cleanRunSubId)
    for (const rec of receipts) {
      if (rec.primarySubsidiaryId) subIdsToCheck.push(rec.primarySubsidiaryId)
    }
    await this.validateTenantSubsidiaryIds(organizationId, subIdsToCheck)

    const subNameCache = new Map<string, string>()
    const getSubName = async (id: string | null | undefined): Promise<string | null> => {
      if (!id || !UUID_RE.test(id)) return null
      const cached = subNameCache.get(id)
      if (cached) return cached
      const sub = await this.empresaRepo.findById(organizationId, id)
      const label = sub ? sub.tradeName || sub.legalName : null
      if (label) subNameCache.set(id, label)
      return label
    }

    const resolvedRunSubName = cleanRunSubId
      ? (await getSubName(cleanRunSubId)) ?? (subsidiaryName?.trim() || null)
      : subsidiaryName?.trim() || null

    const empSubCache = new Map<string, string | null>()
    const enrichedReceipts: PayrollReceiptLineEntity[] = []

    for (const rec of receipts) {
      let empPrimarySubId = empSubCache.get(rec.employeeId)
      if (empPrimarySubId === undefined) {
        if (UUID_RE.test(rec.employeeId)) {
          const emp = await this.employeesRepo.findById(organizationId, rec.employeeId)
          empPrimarySubId = emp?.subsidiaryId ?? null
        } else {
          empPrimarySubId = null
        }
        empSubCache.set(rec.employeeId, empPrimarySubId)
      }

      const effectivePrimarySubId = empPrimarySubId || rec.primarySubsidiaryId || null

      if (cleanRunSubId && empPrimarySubId && empPrimarySubId !== cleanRunSubId) {
        const empSubLabel = (await getSubName(empPrimarySubId)) || empPrimarySubId
        throw new AppError(
          422,
          'VALIDATION_ERROR',
          `El colaborador '${rec.employeeName}' tiene como subsidiaria principal '${empSubLabel}'. Su nómina debe quedar ligada a su subsidiaria principal.`
        )
      }

      const resolvedRecSubName =
        (await getSubName(effectivePrimarySubId)) || rec.primarySubsidiaryName || null

      enrichedReceipts.push({
        ...rec,
        ...(effectivePrimarySubId ? { primarySubsidiaryId: effectivePrimarySubId } : {}),
        ...(resolvedRecSubName ? { primarySubsidiaryName: resolvedRecSubName } : {}),
      })
    }

    return {
      subsidiaryId: cleanRunSubId,
      subsidiaryName: resolvedRunSubName,
      receipts: enrichedReceipts,
    }
  }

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

    const [clients, vendors, bankAccounts, employees, payrollRuns, opportunities, activities] = await Promise.all([
      this.clientsRepo.list(ctx.organizationId, fullQuery, ctx.requestId),
      this.vendorsRepo.list(ctx.organizationId, fullQuery, ctx.requestId),
      this.bankAccountsRepo.list(ctx.organizationId, fullQuery, ctx.requestId),
      this.employeesRepo.list(ctx.organizationId, fullQuery, ctx.requestId),
      this.payrollRepo.list(ctx.organizationId, fullQuery, ctx.requestId),
      this.opportunitiesRepo.list(ctx.organizationId, fullQuery, ctx.requestId),
      this.activitiesRepo.list(ctx.organizationId, fullQuery, ctx.requestId),
    ])

    const clientRows = clients.data as Array<{ status?: string }>
    const vendorRows = vendors.data as Array<{ status?: string }>
    const employeeRows = employees.data as Array<{ status?: string; grossMonthlySalary?: number }>
    const payrollRows = payrollRuns.data as PayrollRunEntity[]
    const opportunityRows = opportunities.data as OpportunityEntity[]
    const activityRows = activities.data as CrmActivityEntity[]

    const openOpportunities = opportunityRows.filter((o) => o.stage !== 'Ganada' && o.stage !== 'Perdida')
    const wonOpportunities = opportunityRows.filter((o) => o.stage === 'Ganada')
    const pipelineValue = openOpportunities.reduce((sum, o) => sum + Number(o.value || 0), 0)
    const weightedPipelineValue = openOpportunities.reduce(
      (sum, o) => sum + Number(o.value || 0) * (Number(o.probability || 0) / 100),
      0
    )
    const wonValue = wonOpportunities.reduce((sum, o) => sum + Number(o.value || 0), 0)

    const stages: OpportunityStage[] = ['Prospecto', 'Calificada', 'Propuesta', 'Negociación', 'Ganada', 'Perdida']
    const pipelineByStage = stages.map((stage) => {
      const items = opportunityRows.filter((o) => o.stage === stage)
      return {
        stage,
        count: items.length,
        totalValue: Number(items.reduce((sum, o) => sum + Number(o.value || 0), 0).toFixed(2)),
      }
    })

    const nowMs = Date.now()
    const pendingActivities = activityRows.filter((a) => a.status === 'Pendiente')
    const completedActivities = activityRows.filter((a) => a.status === 'Completada')
    const overdueActivities = pendingActivities.filter((a) => new Date(a.dueDate).getTime() < nowMs)

    return {
      organizationId: ctx.organizationId,
      clients: {
        total: clients.meta.totalItems,
        active: clientRows.filter((c) => c.status === 'Activo').length,
        prospects: clientRows.filter((c) => c.status === 'Prospecto').length,
      },
      vendors: {
        total: vendors.meta.totalItems,
        active: vendorRows.filter((v) => v.status === 'Activo').length,
        bankAccounts: bankAccounts.meta.totalItems,
      },
      employees: {
        total: employees.meta.totalItems,
        active: employeeRows.filter((e) => e.status === 'Activo').length,
        monthlyPayrollBudget: Number(
          employeeRows
            .filter((e) => e.status === 'Activo')
            .reduce((sum, e) => sum + Number(e.grossMonthlySalary || 0), 0)
            .toFixed(2)
        ),
      },
      payroll: {
        totalRuns: payrollRuns.meta.totalItems,
        draftRuns: payrollRows.filter((p) => p.status === 'Borrador').length,
        approvedRuns: payrollRows.filter((p) => p.status === 'Aprobada').length,
        paidRuns: payrollRows.filter((p) => p.status === 'Pagada').length,
        totalPaidNet: Number(
          payrollRows
            .filter((p) => p.status === 'Pagada')
            .reduce((sum, p) => sum + Number(p.totalNet || 0), 0)
            .toFixed(2)
        ),
      },
      opportunities: {
        total: opportunities.meta.totalItems,
        openCount: openOpportunities.length,
        wonCount: wonOpportunities.length,
        pipelineValue: Number(pipelineValue.toFixed(2)),
        weightedPipelineValue: Number(weightedPipelineValue.toFixed(2)),
        wonValue: Number(wonValue.toFixed(2)),
        byStage: pipelineByStage,
      },
      activities: {
        total: activities.meta.totalItems,
        pending: pendingActivities.length,
        completed: completedActivities.length,
        overdue: overdueActivities.length,
      },
    }
  }

  // --- Clients ---
  async listClients(ctx: TenantContext, query: PaginationQuery) {
    return this.clientsRepo.list(ctx.organizationId, query, ctx.requestId)
  }

  async getClient(ctx: TenantContext, id: string) {
    const client = await this.clientsRepo.findById(ctx.organizationId, id)
    if (!client) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cliente no encontrado.')
    return client
  }

  async createClient(
    ctx: TenantContext,
    input: {
      clientCode?: string | null
      entityType?: 'company' | 'individual'
      company: string
      name: string
      email: string
      phone?: string
      rfc?: string | null
      status?: 'Activo' | 'Prospecto' | 'Inactivo'
      country?: string
      currency?: string
      paymentTerms?: 'Contado' | 'Crédito 15 días' | 'Crédito 30 días' | 'Crédito 60 días'
      city?: string | null
      state?: string | null
      notes?: string | null
      addresses?: Array<{
        id?: string
        street?: string
        colony?: string
        city?: string
        state?: string
        zipCode?: string
        country?: string
        isShipping?: boolean
        isBilling?: boolean
      }>
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const duplicate = await this.clientsRepo.findByExternal(ctx.organizationId, ext.externalSource, ext.externalId)
      if (duplicate) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe un cliente registrado para ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const created = await this.clientsRepo.create(ctx.organizationId, {
      clientCode: input.clientCode ?? null,
      entityType: input.entityType ?? 'company',
      company: input.company.trim(),
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone?.trim() || '',
      rfc: input.rfc?.trim().toUpperCase() || null,
      status: input.status ?? 'Activo',
      country: input.country ?? 'MX',
      currency: input.currency ?? 'MXN',
      paymentTerms: input.paymentTerms ?? 'Contado',
      city: input.city ?? null,
      state: input.state ?? null,
      notes: input.notes ?? null,
      addresses: (input.addresses || []).map((a) => ({
        ...a,
        country: a.country || input.country || 'MX',
        isShipping: a.isShipping ?? true,
        isBilling: a.isBilling ?? true,
      })),
      ...ext,
    })

    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType: 'client',
        entityId: created.id,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
        syncDirection: 'inbound',
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Cliente',
      entityId: created.id,
      summary: `Alta de cliente '${created.company}'${ext.externalId ? ` (${ext.externalSource}:${ext.externalId})` : ''}.`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateClient(ctx: TenantContext, id: string, patch: Record<string, unknown>) {
    const existing = await this.getClient(ctx, id)
    let extPatch: Record<string, unknown> = {}

    if (patch.externalId !== undefined || patch.externalSource !== undefined) {
      const ext = resolveExternalFields(ctx, {
        externalId: (patch.externalId as string | null | undefined) ?? existing.externalId,
        externalSource: (patch.externalSource as string | null | undefined) ?? existing.externalSource,
      })
      if (ext.externalId && ext.externalSource) {
        const collision = await this.clientsRepo.findByExternal(ctx.organizationId, ext.externalSource, ext.externalId)
        if (collision && collision.id !== id) {
          throw new AppError(
            409,
            'DUPLICATE_EXTERNAL_ID',
            `El ID externo ${ext.externalSource}:${ext.externalId} pertenece a otro cliente.`
          )
        }
        await this.mappingsRepo.upsertMapping({
          organizationId: ctx.organizationId,
          entityType: 'client',
          entityId: id,
          externalSystem: ext.externalSource,
          externalId: ext.externalId,
        })
      }
      extPatch = ext
    }

    const updated = await this.clientsRepo.update(ctx.organizationId, id, { ...patch, ...extPatch })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cliente no encontrado.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Cliente',
      entityId: id,
      summary: `Actualización de cliente '${updated.company}'.`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })
    return updated
  }

  async deleteClient(ctx: TenantContext, id: string) {
    const existing = await this.getClient(ctx, id)
    await this.clientsRepo.softDelete(ctx.organizationId, id)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Cliente',
      entityId: id,
      summary: `Baja lógica de cliente '${existing.company}'.`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }

  // --- Vendors ---
  async listVendors(ctx: TenantContext, query: PaginationQuery, subsidiaryIdFilter?: string) {
    return this.vendorsRepo.list(ctx.organizationId, query, ctx.requestId, subsidiaryIdFilter)
  }

  async getVendor(ctx: TenantContext, id: string) {
    const vendor = await this.vendorsRepo.findById(ctx.organizationId, id)
    if (!vendor) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Proveedor no encontrado.')
    return vendor
  }

  async createVendor(
    ctx: TenantContext,
    input: {
      vendorCode?: string | null
      entityType?: 'company' | 'individual'
      company: string
      name: string
      email: string
      phone?: string
      rfc?: string | null
      category?: string | null
      status?: 'Activo' | 'Inactivo'
      country?: string
      currency?: string
      paymentTerms?: 'Contado' | 'Crédito 15 días' | 'Crédito 30 días' | 'Crédito 60 días'
      notes?: string | null
      subsidiaryId?: string | null
      additionalSubsidiaryIds?: string[]
      subsidiaryAssignments?: Array<Partial<SupplierSubsidiaryAssignmentEntity> & { subsidiaryId: string }>
      addresses?: Array<{
        id?: string
        street?: string
        colony?: string
        city?: string
        state?: string
        zipCode?: string
        country?: string
        isShipping?: boolean
        isBilling?: boolean
      }>
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const duplicate = await this.vendorsRepo.findByExternal(ctx.organizationId, ext.externalSource, ext.externalId)
      if (duplicate) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe un proveedor para ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const normalizedSubs = normalizeVendorSubsidiaryAssignments(
      input.subsidiaryId,
      input.additionalSubsidiaryIds,
      input.subsidiaryAssignments
    )
    const candidateSubIds = [
      ...(normalizedSubs.primarySubsidiaryId ? [normalizedSubs.primarySubsidiaryId] : []),
      ...normalizedSubs.additionalSubsidiaryIds,
    ]
    await this.validateTenantSubsidiaryIds(ctx.organizationId, candidateSubIds)

    const created = await this.vendorsRepo.create(ctx.organizationId, {
      vendorCode: input.vendorCode ?? null,
      entityType: input.entityType ?? 'company',
      company: input.company.trim(),
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone?.trim() || '',
      rfc: input.rfc?.trim().toUpperCase() || null,
      category: input.category ?? null,
      status: input.status ?? 'Activo',
      country: input.country ?? 'MX',
      currency: input.currency ?? 'MXN',
      paymentTerms: input.paymentTerms ?? 'Crédito 30 días',
      notes: input.notes ?? null,
      subsidiaryId: normalizedSubs.primarySubsidiaryId,
      additionalSubsidiaryIds: normalizedSubs.additionalSubsidiaryIds,
      subsidiaryAssignments: normalizedSubs.subsidiaryAssignments,
      addresses: (input.addresses || []).map((a) => ({
        ...a,
        country: a.country || input.country || 'MX',
        isShipping: a.isShipping ?? true,
        isBilling: a.isBilling ?? true,
      })),
      ...ext,
    })

    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType: 'supplier',
        entityId: created.id,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
        syncDirection: 'inbound',
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Proveedor',
      entityId: created.id,
      summary: `Alta de proveedor '${created.company}'.`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateVendor(ctx: TenantContext, id: string, patch: Record<string, unknown>) {
    const existing = await this.getVendor(ctx, id)
    let extPatch: Record<string, unknown> = {}

    if (patch.externalId !== undefined || patch.externalSource !== undefined) {
      const ext = resolveExternalFields(ctx, {
        externalId: (patch.externalId as string | null | undefined) ?? existing.externalId,
        externalSource: (patch.externalSource as string | null | undefined) ?? existing.externalSource,
      })
      if (ext.externalId && ext.externalSource) {
        const collision = await this.vendorsRepo.findByExternal(ctx.organizationId, ext.externalSource, ext.externalId)
        if (collision && collision.id !== id) {
          throw new AppError(
            409,
            'DUPLICATE_EXTERNAL_ID',
            `El ID externo ${ext.externalSource}:${ext.externalId} pertenece a otro proveedor.`
          )
        }
        await this.mappingsRepo.upsertMapping({
          organizationId: ctx.organizationId,
          entityType: 'supplier',
          entityId: id,
          externalSystem: ext.externalSource,
          externalId: ext.externalId,
        })
      }
      extPatch = ext
    }

    const subPatch: Record<string, unknown> = {}
    if (
      patch.subsidiaryId !== undefined ||
      patch.additionalSubsidiaryIds !== undefined ||
      patch.subsidiaryAssignments !== undefined
    ) {
      const normalizedSubs = normalizeVendorSubsidiaryAssignments(
        patch.subsidiaryId !== undefined
          ? (patch.subsidiaryId as string | null | undefined)
          : existing.subsidiaryId,
        patch.additionalSubsidiaryIds !== undefined
          ? (patch.additionalSubsidiaryIds as string[] | undefined)
          : patch.subsidiaryAssignments !== undefined
            ? undefined
            : existing.additionalSubsidiaryIds,
        patch.subsidiaryAssignments !== undefined
          ? (patch.subsidiaryAssignments as Array<Partial<SupplierSubsidiaryAssignmentEntity> & { subsidiaryId?: string }> | undefined)
          : existing.subsidiaryAssignments
      )
      await this.validateTenantSubsidiaryIds(ctx.organizationId, [
        ...(normalizedSubs.primarySubsidiaryId ? [normalizedSubs.primarySubsidiaryId] : []),
        ...normalizedSubs.additionalSubsidiaryIds,
      ])
      subPatch.subsidiaryId = normalizedSubs.primarySubsidiaryId
      subPatch.additionalSubsidiaryIds = normalizedSubs.additionalSubsidiaryIds
      subPatch.subsidiaryAssignments = normalizedSubs.subsidiaryAssignments
    }

    const updated = await this.vendorsRepo.update(ctx.organizationId, id, {
      ...patch,
      ...subPatch,
      ...extPatch,
    })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Proveedor no encontrado.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Proveedor',
      entityId: id,
      summary: `Actualización de proveedor '${updated.company}'.`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })
    return updated
  }

  async deleteVendor(ctx: TenantContext, id: string) {
    const existing = await this.getVendor(ctx, id)
    await this.vendorsRepo.softDelete(ctx.organizationId, id)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Proveedor',
      entityId: id,
      summary: `Baja lógica de proveedor '${existing.company}'.`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }

  // --- Supplier Bank Accounts ---
  async listSupplierBankAccounts(ctx: TenantContext, query: PaginationQuery, supplierId?: string) {
    if (supplierId) {
      await this.getVendor(ctx, supplierId)
    }
    return this.bankAccountsRepo.list(ctx.organizationId, query, ctx.requestId, supplierId)
  }

  async getSupplierBankAccount(ctx: TenantContext, id: string) {
    const account = await this.bankAccountsRepo.findById(ctx.organizationId, id)
    if (!account) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria de proveedor no encontrada.')
    return account
  }

  async createSupplierBankAccount(
    ctx: TenantContext,
    input: {
      supplierId: string
      alias: string
      bankName: string
      clabe?: string | null
      accountNumber?: string | null
      currency?: string
      defaultReference?: string | null
      isDefault?: boolean
      bankPackValues?: Record<string, unknown> | null
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const vendor = await this.getVendor(ctx, input.supplierId)
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const duplicate = await this.bankAccountsRepo.findByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (duplicate) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe una cuenta bancaria registrada para ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const created = await this.bankAccountsRepo.create(ctx.organizationId, {
      supplierId: vendor.id,
      alias: input.alias.trim(),
      bankName: input.bankName.trim(),
      clabe: input.clabe?.trim() || null,
      accountNumber: input.accountNumber?.trim() || null,
      currency: input.currency?.trim().toUpperCase() || vendor.currency || 'MXN',
      defaultReference: input.defaultReference?.trim() || null,
      isDefault: input.isDefault ?? false,
      bankPackValues: input.bankPackValues ?? null,
      ...ext,
    })

    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType: 'supplier_bank_account',
        entityId: created.id,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
        syncDirection: 'inbound',
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Cuenta Bancaria Proveedor',
      entityId: created.id,
      summary: `Alta de cuenta bancaria '${created.alias}' (${created.bankName}) para '${vendor.company}'.`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateSupplierBankAccount(ctx: TenantContext, id: string, patch: Record<string, unknown>) {
    const existing = await this.getSupplierBankAccount(ctx, id)
    let extPatch: Record<string, unknown> = {}

    if (patch.externalId !== undefined || patch.externalSource !== undefined) {
      const ext = resolveExternalFields(ctx, {
        externalId: (patch.externalId as string | null | undefined) ?? existing.externalId,
        externalSource: (patch.externalSource as string | null | undefined) ?? existing.externalSource,
      })
      if (ext.externalId && ext.externalSource) {
        const collision = await this.bankAccountsRepo.findByExternal(
          ctx.organizationId,
          ext.externalSource,
          ext.externalId
        )
        if (collision && collision.id !== id) {
          throw new AppError(
            409,
            'DUPLICATE_EXTERNAL_ID',
            `El ID externo ${ext.externalSource}:${ext.externalId} pertenece a otra cuenta bancaria.`
          )
        }
        await this.mappingsRepo.upsertMapping({
          organizationId: ctx.organizationId,
          entityType: 'supplier_bank_account',
          entityId: id,
          externalSystem: ext.externalSource,
          externalId: ext.externalId,
        })
      }
      extPatch = ext
    }

    const updated = await this.bankAccountsRepo.update(ctx.organizationId, id, { ...patch, ...extPatch })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria de proveedor no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Cuenta Bancaria Proveedor',
      entityId: id,
      summary: `Actualización de cuenta bancaria '${updated.alias}'.`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    return updated
  }

  async deleteSupplierBankAccount(ctx: TenantContext, id: string) {
    const existing = await this.getSupplierBankAccount(ctx, id)
    await this.bankAccountsRepo.softDelete(ctx.organizationId, id)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Cuenta Bancaria Proveedor',
      entityId: id,
      summary: `Baja lógica de cuenta bancaria '${existing.alias}'.`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }

  // --- Payroll Runs (Nómina) ---
  async listPayrollRuns(ctx: TenantContext, query: PaginationQuery, subsidiaryId?: string) {
    return this.payrollRepo.list(ctx.organizationId, query, ctx.requestId, subsidiaryId)
  }

  async getPayrollRun(ctx: TenantContext, id: string) {
    const run = await this.payrollRepo.findById(ctx.organizationId, id)
    if (!run) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Corrida de nómina no encontrada.')
    return run
  }

  async createPayrollRun(
    ctx: TenantContext,
    input: {
      folio?: string
      periodLabel: string
      frequency?: PayrollRunEntity['frequency']
      startDate?: string | null
      endDate?: string | null
      paymentDate: string
      status?: PayrollRunEntity['status']
      paymentMethod?: string
      subsidiaryId?: string | null
      subsidiaryName?: string | null
      employeesCount?: number
      totalGross?: number
      totalBonuses?: number
      totalDeductions?: number
      totalNet?: number
      notes?: string | null
      receipts?: Array<Partial<PayrollReceiptLineEntity> & { employeeId: string; employeeName: string }>
      bankAccountId?: string | null
      expensePolicyId?: string | null
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const duplicate = await this.payrollRepo.findByExternal(ctx.organizationId, ext.externalSource, ext.externalId)
      if (duplicate) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe una corrida de nómina para ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    if (input.folio?.trim()) {
      const duplicateFolio = await this.payrollRepo.findByFolio(ctx.organizationId, input.folio)
      if (duplicateFolio) {
        throw new AppError(409, 'DUPLICATE_FOLIO', `Ya existe una corrida de nómina con folio '${input.folio}'.`)
      }
    }

    const normalizedReceipts = input.receipts ? normalizePayrollReceipts(input.receipts) : []
    const resolvedSub = await this.resolvePayrollSubsidiaryContext(
      ctx.organizationId,
      input.subsidiaryId,
      input.subsidiaryName,
      normalizedReceipts
    )
    const receipts = resolvedSub.receipts
    const receiptTotals = summarizeReceipts(receipts)

    const totalGross = input.totalGross ?? receiptTotals.totalGross
    const totalBonuses = input.totalBonuses ?? receiptTotals.totalBonuses
    const totalDeductions = input.totalDeductions ?? receiptTotals.totalDeductions
    const totalNet =
      input.totalNet ??
      (receipts.length > 0
        ? receiptTotals.totalNet
        : Math.max(0, Number((totalGross + totalBonuses - totalDeductions).toFixed(2))))

    const created = await this.payrollRepo.create(ctx.organizationId, {
      ...(input.folio?.trim() ? { folio: input.folio.trim() } : {}),
      periodLabel: input.periodLabel.trim(),
      frequency: input.frequency ?? 'Quincenal',
      startDate: input.startDate ?? null,
      endDate: input.endDate ?? null,
      paymentDate: input.paymentDate,
      status: input.status ?? 'Borrador',
      paymentMethod: input.paymentMethod?.trim() || 'Transferencia SPEI',
      subsidiaryId: resolvedSub.subsidiaryId,
      subsidiaryName: resolvedSub.subsidiaryName,
      employeesCount: input.employeesCount ?? receiptTotals.employeesCount,
      totalGross,
      totalBonuses,
      totalDeductions,
      totalNet,
      notes: input.notes ?? null,
      receipts,
      bankAccountId: input.bankAccountId ?? null,
      expensePolicyId: input.expensePolicyId ?? null,
      ...ext,
    })

    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType: 'payroll_run',
        entityId: created.id,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
        syncDirection: 'inbound',
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Nómina',
      entityId: created.id,
      summary: `Creación de nómina '${created.folio}' (${created.periodLabel})${created.subsidiaryName ? ` [${created.subsidiaryName}]` : ''} por $${created.totalNet.toFixed(2)}.`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updatePayrollRun(ctx: TenantContext, id: string, patch: Record<string, unknown>) {
    const existing = await this.getPayrollRun(ctx, id)
    if (existing.status === 'Pagada') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Una nómina pagada no puede modificarse.')
    }

    let extPatch: Record<string, unknown> = {}
    if (patch.externalId !== undefined || patch.externalSource !== undefined) {
      const ext = resolveExternalFields(ctx, {
        externalId: (patch.externalId as string | null | undefined) ?? existing.externalId,
        externalSource: (patch.externalSource as string | null | undefined) ?? existing.externalSource,
      })
      if (ext.externalId && ext.externalSource) {
        const collision = await this.payrollRepo.findByExternal(ctx.organizationId, ext.externalSource, ext.externalId)
        if (collision && collision.id !== id) {
          throw new AppError(
            409,
            'DUPLICATE_EXTERNAL_ID',
            `El ID externo ${ext.externalSource}:${ext.externalId} pertenece a otra corrida de nómina.`
          )
        }
        await this.mappingsRepo.upsertMapping({
          organizationId: ctx.organizationId,
          entityType: 'payroll_run',
          entityId: id,
          externalSystem: ext.externalSource,
          externalId: ext.externalId,
        })
      }
      extPatch = ext
    }

    const nextPatch: Partial<PayrollRunEntity> = { ...(patch as Partial<PayrollRunEntity>), ...extPatch }
    const candidateSubId =
      patch.subsidiaryId !== undefined
        ? (patch.subsidiaryId as string | null)
        : existing.subsidiaryId ?? null
    const candidateSubName =
      patch.subsidiaryName !== undefined
        ? (patch.subsidiaryName as string | null)
        : existing.subsidiaryName ?? null
    const candidateReceipts = Array.isArray(patch.receipts)
      ? normalizePayrollReceipts(
          patch.receipts as Array<Partial<PayrollReceiptLineEntity> & { employeeId: string; employeeName: string }>
        )
      : existing.receipts

    const resolvedSub = await this.resolvePayrollSubsidiaryContext(
      ctx.organizationId,
      candidateSubId,
      candidateSubName,
      candidateReceipts
    )
    if (patch.subsidiaryId !== undefined || patch.subsidiaryName !== undefined) {
      nextPatch.subsidiaryId = resolvedSub.subsidiaryId
      nextPatch.subsidiaryName = resolvedSub.subsidiaryName
    }

    if (Array.isArray(patch.receipts)) {
      const totals = summarizeReceipts(resolvedSub.receipts)
      nextPatch.receipts = resolvedSub.receipts
      if (patch.employeesCount === undefined) nextPatch.employeesCount = totals.employeesCount
      if (patch.totalGross === undefined) nextPatch.totalGross = totals.totalGross
      if (patch.totalBonuses === undefined) nextPatch.totalBonuses = totals.totalBonuses
      if (patch.totalDeductions === undefined) nextPatch.totalDeductions = totals.totalDeductions
      if (patch.totalNet === undefined) nextPatch.totalNet = totals.totalNet
    }

    const updated = await this.payrollRepo.update(ctx.organizationId, id, nextPatch)
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Corrida de nómina no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Nómina',
      entityId: id,
      summary: `Actualización de nómina '${updated.folio}' (${updated.status}).`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    return updated
  }

  async approvePayrollRun(ctx: TenantContext, id: string) {
    const existing = await this.getPayrollRun(ctx, id)
    if (existing.status === 'Pagada') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'La corrida de nómina ya fue pagada.')
    }
    if (existing.status === 'Aprobada') {
      return existing
    }

    const updated = await this.payrollRepo.update(ctx.organizationId, id, { status: 'Aprobada' })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Corrida de nómina no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Nómina',
      entityId: id,
      summary: `Aprobación de nómina '${updated.folio}' por $${updated.totalNet.toFixed(2)}.`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    return updated
  }

  async payPayrollRun(
    ctx: TenantContext,
    id: string,
    input: { bankAccountId?: string | null; paymentDate?: string; paymentMethod?: string }
  ) {
    const existing = await this.getPayrollRun(ctx, id)
    if (existing.status === 'Pagada') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'La corrida de nómina ya se encuentra pagada.')
    }

    const updated = await this.payrollRepo.update(ctx.organizationId, id, {
      status: 'Pagada',
      bankAccountId: input.bankAccountId !== undefined ? input.bankAccountId : existing.bankAccountId,
      paymentDate: input.paymentDate ?? existing.paymentDate,
      paymentMethod: input.paymentMethod?.trim() || existing.paymentMethod,
    })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Corrida de nómina no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Nómina',
      entityId: id,
      summary: `Dispersión/pago de nómina '${updated.folio}' por $${updated.totalNet.toFixed(2)}.`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    return updated
  }

  async deletePayrollRun(ctx: TenantContext, id: string) {
    const existing = await this.getPayrollRun(ctx, id)
    if (existing.status === 'Pagada') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede eliminar una nómina ya pagada.')
    }
    await this.payrollRepo.softDelete(ctx.organizationId, id)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Nómina',
      entityId: id,
      summary: `Baja lógica de nómina '${existing.folio}'.`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }

  // --- Opportunities ---
  async listOpportunities(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { stage?: string; clientId?: string }
  ) {
    return this.opportunitiesRepo.list(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getOpportunity(ctx: TenantContext, id: string) {
    const opportunity = await this.opportunitiesRepo.findById(ctx.organizationId, id)
    if (!opportunity) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Oportunidad no encontrada.')
    return opportunity
  }

  async createOpportunity(
    ctx: TenantContext,
    input: {
      title: string
      clientId?: string | null
      company?: string
      ownerName?: string
      stage?: OpportunityStage
      value?: number
      currency?: string
      probability?: number
      expectedCloseDate?: string | null
      notes?: string | null
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const duplicate = await this.opportunitiesRepo.findByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (duplicate) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe una oportunidad registrada para ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    let resolvedCompany = input.company?.trim() || ''
    if (input.clientId) {
      const client = await this.getClient(ctx, input.clientId)
      if (!resolvedCompany) {
        resolvedCompany = client.company
      }
    }
    if (!resolvedCompany) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Debe especificar empresa o clientId para la oportunidad.')
    }

    const stage: OpportunityStage = input.stage ?? 'Prospecto'
    const probability = input.probability ?? DEFAULT_STAGE_PROBABILITY[stage]

    const created = await this.opportunitiesRepo.create(ctx.organizationId, {
      title: input.title.trim(),
      clientId: input.clientId ?? null,
      company: resolvedCompany,
      ownerName: input.ownerName?.trim() || ctx.actorName,
      stage,
      value: Number(input.value ?? 0),
      currency: input.currency?.trim().toUpperCase() || 'MXN',
      probability,
      expectedCloseDate: input.expectedCloseDate ?? null,
      notes: input.notes ?? null,
      ...ext,
    })

    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType: 'opportunity',
        entityId: created.id,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
        syncDirection: 'inbound',
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Oportunidad',
      entityId: created.id,
      summary: `Alta de oportunidad '${created.title}' (${created.company}) en etapa ${created.stage}.`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateOpportunity(ctx: TenantContext, id: string, patch: Record<string, unknown>) {
    const existing = await this.getOpportunity(ctx, id)
    let extPatch: Record<string, unknown> = {}

    if (patch.externalId !== undefined || patch.externalSource !== undefined) {
      const ext = resolveExternalFields(ctx, {
        externalId: (patch.externalId as string | null | undefined) ?? existing.externalId,
        externalSource: (patch.externalSource as string | null | undefined) ?? existing.externalSource,
      })
      if (ext.externalId && ext.externalSource) {
        const collision = await this.opportunitiesRepo.findByExternal(
          ctx.organizationId,
          ext.externalSource,
          ext.externalId
        )
        if (collision && collision.id !== id) {
          throw new AppError(
            409,
            'DUPLICATE_EXTERNAL_ID',
            `El ID externo ${ext.externalSource}:${ext.externalId} pertenece a otra oportunidad.`
          )
        }
        await this.mappingsRepo.upsertMapping({
          organizationId: ctx.organizationId,
          entityType: 'opportunity',
          entityId: id,
          externalSystem: ext.externalSource,
          externalId: ext.externalId,
        })
      }
      extPatch = ext
    }

    const nextPatch: Partial<OpportunityEntity> = { ...(patch as Partial<OpportunityEntity>), ...extPatch }
    if (typeof patch.clientId === 'string' && patch.clientId) {
      const client = await this.getClient(ctx, patch.clientId)
      if (patch.company === undefined) {
        nextPatch.company = client.company
      }
    }
    if (patch.stage && patch.probability === undefined) {
      nextPatch.probability = DEFAULT_STAGE_PROBABILITY[patch.stage as OpportunityStage]
    }

    const updated = await this.opportunitiesRepo.update(ctx.organizationId, id, nextPatch)
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Oportunidad no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Oportunidad',
      entityId: id,
      summary: `Actualización de oportunidad '${updated.title}' (${updated.stage}).`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    return updated
  }

  async deleteOpportunity(ctx: TenantContext, id: string) {
    const existing = await this.getOpportunity(ctx, id)
    await this.opportunitiesRepo.softDelete(ctx.organizationId, id)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Oportunidad',
      entityId: id,
      summary: `Baja lógica de oportunidad '${existing.title}'.`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }

  // --- Activities ---
  async listActivities(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; clientId?: string; opportunityId?: string }
  ) {
    return this.activitiesRepo.list(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getActivity(ctx: TenantContext, id: string) {
    const activity = await this.activitiesRepo.findById(ctx.organizationId, id)
    if (!activity) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Actividad CRM no encontrada.')
    return activity
  }

  async createActivity(
    ctx: TenantContext,
    input: {
      title: string
      relatedEntity?: string | null
      clientId?: string | null
      opportunityId?: string | null
      assignee?: string
      dueDate: string
      status?: CrmActivityEntity['status']
      icon?: string | null
      tone?: string | null
      notes?: string | null
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const duplicate = await this.activitiesRepo.findByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (duplicate) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe una actividad CRM para ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    let resolvedRelated = input.relatedEntity?.trim() || null
    if (input.clientId) {
      const client = await this.getClient(ctx, input.clientId)
      if (!resolvedRelated) resolvedRelated = client.company
    }
    if (input.opportunityId) {
      const opportunity = await this.getOpportunity(ctx, input.opportunityId)
      if (!resolvedRelated) resolvedRelated = opportunity.title
    }

    const created = await this.activitiesRepo.create(ctx.organizationId, {
      title: input.title.trim(),
      relatedEntity: resolvedRelated,
      clientId: input.clientId ?? null,
      opportunityId: input.opportunityId ?? null,
      assignee: input.assignee?.trim() || ctx.actorName,
      dueDate: input.dueDate,
      status: input.status ?? 'Pendiente',
      icon: input.icon?.trim() || 'phone',
      tone: input.tone?.trim() || 'info',
      notes: input.notes ?? null,
      ...ext,
    })

    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType: 'activity',
        entityId: created.id,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
        syncDirection: 'inbound',
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Actividad CRM',
      entityId: created.id,
      summary: `Programación de actividad '${created.title}' (${created.status}).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateActivity(ctx: TenantContext, id: string, patch: Record<string, unknown>) {
    const existing = await this.getActivity(ctx, id)
    let extPatch: Record<string, unknown> = {}

    if (patch.externalId !== undefined || patch.externalSource !== undefined) {
      const ext = resolveExternalFields(ctx, {
        externalId: (patch.externalId as string | null | undefined) ?? existing.externalId,
        externalSource: (patch.externalSource as string | null | undefined) ?? existing.externalSource,
      })
      if (ext.externalId && ext.externalSource) {
        const collision = await this.activitiesRepo.findByExternal(
          ctx.organizationId,
          ext.externalSource,
          ext.externalId
        )
        if (collision && collision.id !== id) {
          throw new AppError(
            409,
            'DUPLICATE_EXTERNAL_ID',
            `El ID externo ${ext.externalSource}:${ext.externalId} pertenece a otra actividad CRM.`
          )
        }
        await this.mappingsRepo.upsertMapping({
          organizationId: ctx.organizationId,
          entityType: 'activity',
          entityId: id,
          externalSystem: ext.externalSource,
          externalId: ext.externalId,
        })
      }
      extPatch = ext
    }

    const nextPatch: Partial<CrmActivityEntity> = { ...(patch as Partial<CrmActivityEntity>), ...extPatch }
    if (typeof patch.clientId === 'string' && patch.clientId) {
      await this.getClient(ctx, patch.clientId)
    }
    if (typeof patch.opportunityId === 'string' && patch.opportunityId) {
      await this.getOpportunity(ctx, patch.opportunityId)
    }

    const updated = await this.activitiesRepo.update(ctx.organizationId, id, nextPatch)
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Actividad CRM no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Actividad CRM',
      entityId: id,
      summary: `Actualización de actividad '${updated.title}' (${updated.status}).`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    return updated
  }

  async deleteActivity(ctx: TenantContext, id: string) {
    const existing = await this.getActivity(ctx, id)
    await this.activitiesRepo.softDelete(ctx.organizationId, id)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'crm',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Actividad CRM',
      entityId: id,
      summary: `Baja lógica de actividad '${existing.title}'.`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }
}
