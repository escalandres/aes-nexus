import crypto from 'node:crypto'
import {
  isPostgresEnabled,
  readDb,
  type CustomerReturnLineItemEntity,
  type CustomerReturnWorkflowHistoryEntryEntity,
  type PurchaseOrderLineItemEntity,
  type RequisitionPriority,
  type RequisitionStatus,
  type SupplierBillEntity,
  type SupplierBillStatus,
  type SupplierReturnEntity,
  type SupplierReturnStatus,
} from '../db/storage.ts'
import { getOrganizationFolioScheme } from '../db/postgres.ts'
import { normalizeFolioPrefixScheme, resolveFolioPrefix } from '../constants/folioSchemes.ts'
import { AppError } from '../errors/AppError.ts'
import { AdminRepository } from '../repositories/admin.repository.ts'
import { AuditRepository } from '../repositories/audit.repository.ts'
import { CompraRepository } from '../repositories/compra.repository.ts'
import { ExternalMappingsRepository } from '../repositories/externalMappings.repository.ts'
import { VendorsRepository } from '../repositories/vendors.repository.ts'
import type { IntegrableEntityType, PaginationQuery, TenantContext, TenantScopedEntity } from '../types/common.ts'
import { resolveExternalFields } from './integrations.service.ts'

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

export interface PurchaseLineInput {
  productId?: string | null
  sku?: string | null
  name: string
  quantity: number
  unitPrice: number
  discountPct?: number
  taxRate?: number
  receivedQty?: number
}

export interface CreateRequisitionInput {
  folio?: string
  requestDate?: string
  requesterName: string
  departmentId?: string | null
  departmentName?: string | null
  warehouseId?: string | null
  warehouseName?: string | null
  priority?: RequisitionPriority
  status?: RequisitionStatus
  neededBy?: string | null
  currency?: string
  items: PurchaseLineInput[]
  notes?: string | null
  externalId?: string | null
  externalSource?: string | null
}

export type UpdateRequisitionInput = Partial<CreateRequisitionInput>

export interface ConvertRequisitionToOrderInput {
  supplierId?: string | null
  supplierName: string
  warehouseId?: string | null
  expectedDate?: string | null
  currency?: string
  exchangeRate?: number
  notes?: string | null
}

export interface CreateCompraInput {
  folio?: string
  requisitionId?: string | null
  supplierId?: string | null
  supplierName: string
  warehouseId?: string | null
  warehouseName?: string | null
  orderDate?: string
  expectedDate?: string | null
  status?: string
  currency?: string
  exchangeRate?: number
  items: PurchaseLineInput[]
  notes?: string | null
  externalId?: string | null
  externalSource?: string | null
}

export type UpdateCompraInput = Partial<CreateCompraInput>

export interface CreateReceptionInput {
  folio?: string
  purchaseOrderId: string
  warehouseId?: string | null
  receivedBy?: string
  receivedAt?: string
  status?: 'Parcial' | 'Completada' | 'Cancelada'
  lines: Array<{
    productId?: string | null
    sku?: string | null
    name: string
    orderedQty?: number
    receivedQty: number
    unitCost?: number
  }>
  notes?: string | null
  externalId?: string | null
  externalSource?: string | null
}

export interface CreateSupplierBillInput {
  folio?: string
  supplierInvoiceRef?: string | null
  purchaseOrderId?: string | null
  supplierId?: string | null
  supplierName: string
  issueDate?: string
  dueDate: string
  status?: SupplierBillStatus
  currency?: string
  exchangeRate?: number
  paidAmount?: number
  paymentMethod?: string
  items: PurchaseLineInput[]
  notes?: string | null
  externalId?: string | null
  externalSource?: string | null
}

export type UpdateSupplierBillInput = Partial<CreateSupplierBillInput>

export interface CreateSupplierBillFromOrderInput {
  supplierInvoiceRef?: string | null
  issueDate?: string
  dueDate?: string
  paymentMethod?: string
  paidAmount?: number
  notes?: string | null
}

export interface SupplierReturnLineInput {
  id?: string
  sku?: string | null
  name: string
  quantity: number
  unitAmount: number
  taxRate?: number
  unitOfMeasure?: string
  condition?: string
  disposition?: string
}

export interface CreateSupplierReturnInput {
  returnDate?: string
  purchaseOrderId?: string | null
  billId?: string | null
  supplierId?: string | null
  supplierName: string
  warehouseId?: string | null
  reason: string
  resolution: string
  status?: SupplierReturnStatus
  currency?: string
  rmaSupplierCode?: string | null
  creditNoteFolio?: string | null
  items: SupplierReturnLineInput[]
  notes?: string | null
  externalId?: string | null
  externalSource?: string | null
}

export interface UpdateSupplierReturnInput {
  warehouseId?: string | null
  reason?: string
  resolution?: string
  currency?: string
  rmaSupplierCode?: string | null
  creditNoteFolio?: string | null
  items?: SupplierReturnLineInput[]
  notes?: string | null
  externalId?: string | null
  externalSource?: string | null
}

function calculateLines(items: PurchaseLineInput[]): {
  items: PurchaseOrderLineItemEntity[]
  subtotal: number
  taxAmount: number
  total: number
} {
  let subtotal = 0
  let taxAmount = 0
  const normalized: PurchaseOrderLineItemEntity[] = items.map((item) => {
    const disc = item.discountPct ?? 0
    const rate = item.taxRate ?? 16
    const lineSub = round2(item.quantity * item.unitPrice * (1 - disc / 100))
    const lineTax = round2(lineSub * (rate / 100))
    const lineTotal = round2(lineSub + lineTax)
    subtotal += lineSub
    taxAmount += lineTax
    return {
      productId: item.productId ?? null,
      sku: item.sku ?? null,
      name: item.name.trim(),
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountPct: disc,
      taxRate: rate,
      lineSubtotal: lineSub,
      lineTax,
      lineTotal,
      ...(item.receivedQty !== undefined ? { receivedQty: item.receivedQty } : {}),
    }
  })

  return {
    items: normalized,
    subtotal: round2(subtotal),
    taxAmount: round2(taxAmount),
    total: round2(subtotal + taxAmount),
  }
}

function computeSupplierReturnTotals(items: SupplierReturnLineInput[]): {
  lines: CustomerReturnLineItemEntity[]
  subtotal: number
  taxTotal: number
  totalCredit: number
} {
  const lines: CustomerReturnLineItemEntity[] = items.map((item) => {
    const taxRate = item.taxRate ?? 16
    const subtotal = round2(item.quantity * item.unitAmount)
    const taxAmount = round2(subtotal * (taxRate / 100))
    const total = round2(subtotal + taxAmount)
    return {
      id: item.id || crypto.randomUUID(),
      sku: item.sku ?? null,
      name: item.name.trim(),
      quantity: item.quantity,
      unitAmount: item.unitAmount,
      taxRate,
      unitOfMeasure: item.unitOfMeasure || 'Pza',
      subtotal,
      taxAmount,
      total,
      condition: item.condition || 'Defectuoso / fuera de especificación',
      disposition: item.disposition || 'Devolución física a proveedor',
    }
  })

  const subtotal = round2(lines.reduce((acc, l) => acc + l.subtotal, 0))
  const taxTotal = round2(lines.reduce((acc, l) => acc + l.taxAmount, 0))
  const totalCredit = round2(subtotal + taxTotal)
  return { lines, subtotal, taxTotal, totalCredit }
}

function deriveBillStatus(
  total: number,
  paidAmount: number,
  dueDate: string,
  requestedStatus?: SupplierBillStatus
): SupplierBillStatus {
  if (requestedStatus === 'Cancelada') return 'Cancelada'
  if (total > 0 && paidAmount >= total) return 'Pagada'
  if (paidAmount > 0 && paidAmount < total) return 'Parcial'
  if (requestedStatus === 'Vencida') return 'Vencida'
  const today = new Date().toISOString().slice(0, 10)
  if (dueDate < today) return 'Vencida'
  return 'Pendiente'
}

function addDaysIso(baseDate: string, days: number): string {
  const dt = new Date(`${baseDate}T00:00:00.000Z`)
  dt.setUTCDate(dt.getUTCDate() + days)
  return dt.toISOString().slice(0, 10)
}

function hasApproverPermission(ctx: TenantContext, approverRole: string): boolean {
  if (ctx.isFullAdmin) return true
  if (approverRole === 'Cualquier editor') return true
  const normalizedRequired = approverRole.trim().toLowerCase()
  return ctx.roleIds.some((roleId) => roleId.trim().toLowerCase() === normalizedRequired)
}

async function normalizeExternalForUpdate<T extends TenantScopedEntity>(
  ctx: TenantContext,
  entityType: IntegrableEntityType,
  id: string,
  input: { externalId?: string | null; externalSource?: string | null },
  existing: T,
  finder: (organizationId: string, source: string, externalId: string) => Promise<T | undefined>,
  mappingsRepo: ExternalMappingsRepository
): Promise<{ externalId?: string | null; externalSource?: string | null; externalSyncedAt?: string | null }> {
  if (input.externalId === undefined && input.externalSource === undefined) {
    return {}
  }

  if (input.externalId === null) {
    return {
      externalId: null,
      externalSource: input.externalSource ?? null,
      externalSyncedAt: null,
    }
  }

  const ext = resolveExternalFields(ctx, {
    externalId: input.externalId ?? existing.externalId,
    externalSource: input.externalSource ?? existing.externalSource,
  })

  if (ext.externalId && ext.externalSource) {
    const collision = await finder(ctx.organizationId, ext.externalSource, ext.externalId)
    if (collision && collision.id !== id) {
      throw new AppError(
        409,
        'DUPLICATE_EXTERNAL_ID',
        `El ID externo ${ext.externalSource}:${ext.externalId} pertenece a otro registro de ${entityType}.`
      )
    }

    await mappingsRepo.upsertMapping({
      organizationId: ctx.organizationId,
      entityType,
      entityId: id,
      externalSystem: ext.externalSource,
      externalId: ext.externalId,
      syncDirection: 'bidirectional',
    })
  }

  return ext
}

export class CompraService {
  private readonly compraRepo = new CompraRepository()
  private readonly vendorsRepo = new VendorsRepository()
  private readonly adminRepo = new AdminRepository()
  private readonly mappingsRepo = new ExternalMappingsRepository()
  private readonly auditRepo = new AuditRepository()

  // =========================================================================
  // RESUMEN DE COMPRAS
  // =========================================================================

  async getSummary(ctx: TenantContext) {
    return this.compraRepo.getSummary(ctx.organizationId)
  }

  // =========================================================================
  // REQUISICIONES DE COMPRA
  // =========================================================================

  async listRequisitions(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; priority?: string; departmentId?: string }
  ) {
    return this.compraRepo.listRequisitions(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getRequisition(ctx: TenantContext, id: string) {
    const req = await this.compraRepo.findRequisitionById(ctx.organizationId, id)
    if (!req) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Requisición de compra no encontrada.')
    }
    return req
  }

  async createRequisition(ctx: TenantContext, input: CreateRequisitionInput) {
    let departmentName = input.departmentName?.trim() || null
    if (input.departmentId) {
      const dept = await this.compraRepo.findDepartmentById(ctx.organizationId, input.departmentId)
      if (!dept) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El departamento especificado no existe en la organización.')
      }
      departmentName = dept.name
    }

    let warehouseName = input.warehouseName?.trim() || null
    if (input.warehouseId) {
      const wh = await this.compraRepo.findWarehouseById(ctx.organizationId, input.warehouseId)
      if (!wh) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El almacén especificado no existe en la organización.')
      }
      warehouseName = wh.name
    }

    const explicitFolio = input.folio?.trim().toUpperCase()
    if (explicitFolio) {
      const duplicate = await this.compraRepo.findRequisitionByFolio(ctx.organizationId, explicitFolio)
      if (duplicate) {
        throw new AppError(409, 'DUPLICATE_FOLIO', `Ya existe una requisición con el folio '${explicitFolio}'.`)
      }
    }

    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const extCollision = await this.compraRepo.findRequisitionByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (extCollision) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe una requisición vinculada a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const totals = calculateLines(input.items)
    const status: RequisitionStatus = input.status || 'Pendiente'
    const nowIso = new Date().toISOString()

    const created = await this.compraRepo.createRequisition(ctx.organizationId, {
      ...(explicitFolio ? { folio: explicitFolio } : {}),
      requestDate: input.requestDate || nowIso.slice(0, 10),
      requesterName: input.requesterName.trim(),
      departmentId: input.departmentId ?? null,
      departmentName,
      warehouseId: input.warehouseId ?? null,
      warehouseName,
      priority: input.priority || 'Normal',
      status,
      neededBy: input.neededBy ?? null,
      estimatedTotal: totals.total,
      currency: input.currency || 'MXN',
      linkedPoFolio: null,
      approvedBy: status === 'Aprobada' ? ctx.actorName : null,
      approvedAt: status === 'Aprobada' ? nowIso : null,
      items: totals.items,
      notes: input.notes?.trim() || null,
      ...ext,
    })

    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType: 'purchase_requisition',
        entityId: created.id,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
        syncDirection: 'inbound',
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Requisición de Compra',
      entityId: created.id,
      summary: `Requisición ${created.folio} creada por '${created.requesterName}' (${created.priority}).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateRequisition(ctx: TenantContext, id: string, input: UpdateRequisitionInput) {
    const existing = await this.getRequisition(ctx, id)

    if (existing.status === 'Convertida a OC' && input.items !== undefined) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No se pueden modificar partidas de una requisición ya convertida a orden de compra.'
      )
    }

    let departmentName = input.departmentName !== undefined ? input.departmentName?.trim() || null : existing.departmentName
    if (input.departmentId !== undefined) {
      if (input.departmentId) {
        const dept = await this.compraRepo.findDepartmentById(ctx.organizationId, input.departmentId)
        if (!dept) {
          throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El departamento especificado no existe en la organización.')
        }
        departmentName = dept.name
      } else {
        departmentName = null
      }
    }

    let warehouseName = input.warehouseName !== undefined ? input.warehouseName?.trim() || null : existing.warehouseName
    if (input.warehouseId !== undefined) {
      if (input.warehouseId) {
        const wh = await this.compraRepo.findWarehouseById(ctx.organizationId, input.warehouseId)
        if (!wh) {
          throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El almacén especificado no existe en la organización.')
        }
        warehouseName = wh.name
      } else {
        warehouseName = null
      }
    }

    const extPatch = await normalizeExternalForUpdate(
      ctx,
      'purchase_requisition',
      id,
      input,
      existing,
      (orgId, src, extId) => this.compraRepo.findRequisitionByExternal(orgId, src, extId),
      this.mappingsRepo
    )

    const totals = input.items ? calculateLines(input.items) : null
    const updated = await this.compraRepo.updateRequisition(ctx.organizationId, id, {
      ...(input.requesterName !== undefined ? { requesterName: input.requesterName.trim() } : {}),
      ...(input.departmentId !== undefined ? { departmentId: input.departmentId } : {}),
      ...(input.departmentId !== undefined || input.departmentName !== undefined ? { departmentName } : {}),
      ...(input.warehouseId !== undefined ? { warehouseId: input.warehouseId } : {}),
      ...(input.warehouseId !== undefined || input.warehouseName !== undefined ? { warehouseName } : {}),
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      ...(input.neededBy !== undefined ? { neededBy: input.neededBy } : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
      ...(totals ? { items: totals.items, estimatedTotal: totals.total } : {}),
      ...extPatch,
    })

    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Requisición de compra no encontrada.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Requisición de Compra',
      entityId: updated.id,
      summary: `Requisición ${updated.folio} actualizada.`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    return updated
  }

  async updateRequisitionStatus(
    ctx: TenantContext,
    id: string,
    status: RequisitionStatus,
    note?: string
  ) {
    const existing = await this.getRequisition(ctx, id)

    if (existing.status === 'Convertida a OC' && status !== 'Convertida a OC') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `La requisición ${existing.folio} ya fue convertida a orden de compra (${existing.linkedPoFolio || 'OC vinculada'}).`
      )
    }

    const nowIso = new Date().toISOString()
    const updated = await this.compraRepo.updateRequisition(ctx.organizationId, id, {
      status,
      ...(status === 'Aprobada' ? { approvedBy: ctx.actorName, approvedAt: nowIso } : {}),
      ...(note?.trim() ? { notes: note.trim() } : {}),
    })

    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Requisición de compra no encontrada.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Requisición de Compra',
      entityId: updated.id,
      summary: `Cambio de estado de requisición ${updated.folio} a '${status}'.`,
    })

    return updated
  }

  async convertRequisitionToOrder(
    ctx: TenantContext,
    id: string,
    input: ConvertRequisitionToOrderInput
  ) {
    const req = await this.getRequisition(ctx, id)
    if (req.status === 'Rechazada') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No es posible convertir una requisición rechazada.')
    }
    if (req.status === 'Convertida a OC') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Esta requisición ya fue convertida a la orden ${req.linkedPoFolio || ''}.`
      )
    }

    const createdPo = await this.createCompra(ctx, {
      requisitionId: req.id,
      supplierId: input.supplierId ?? null,
      supplierName: input.supplierName,
      warehouseId: input.warehouseId ?? req.warehouseId,
      expectedDate: input.expectedDate ?? req.neededBy,
      status: 'Emitida',
      currency: input.currency || req.currency || 'MXN',
      exchangeRate: input.exchangeRate ?? 1,
      items: req.items.map((item) => ({
        productId: item.productId ?? null,
        sku: item.sku ?? null,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discountPct: item.discountPct ?? 0,
        taxRate: item.taxRate ?? 16,
      })),
      notes: input.notes?.trim() || req.notes,
    })

    const updatedReq = await this.getRequisition(ctx, id)

    return {
      requisition: updatedReq,
      purchaseOrder: createdPo,
    }
  }

  async deleteRequisition(ctx: TenantContext, id: string) {
    const existing = await this.getRequisition(ctx, id)
    if (existing.status === 'Convertida a OC') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No se puede eliminar una requisición que ya originó una orden de compra.'
      )
    }

    await this.compraRepo.softDeleteRequisition(ctx.organizationId, id)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Requisición de Compra',
      entityId: id,
      summary: `Baja lógica de requisición ${existing.folio}.`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }

  // =========================================================================
  // ÓRDENES DE COMPRA
  // =========================================================================

  async listCompras(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; supplierId?: string }
  ) {
    return this.compraRepo.list(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getCompra(ctx: TenantContext, id: string) {
    const compra = await this.compraRepo.findById(ctx.organizationId, id)
    if (!compra) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Orden de compra no encontrada.')
    }
    return compra
  }

  async getCompraByExternal(ctx: TenantContext, externalSource: string, externalId: string) {
    const compra = await this.compraRepo.findByExternal(ctx.organizationId, externalSource, externalId)
    if (!compra) {
      throw new AppError(
        404,
        'RESOURCE_NOT_FOUND',
        `Orden de compra no encontrada para ${externalSource.toLowerCase()}:${externalId}.`
      )
    }
    return compra
  }

  async createCompra(ctx: TenantContext, input: CreateCompraInput) {
    let linkedRequisition = null
    if (input.requisitionId) {
      linkedRequisition = await this.compraRepo.findRequisitionById(ctx.organizationId, input.requisitionId)
      if (!linkedRequisition) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'La requisición vinculada no existe en la organización.')
      }
      if (linkedRequisition.status === 'Rechazada') {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede emitir una orden desde una requisición rechazada.')
      }
    }

    let supplierName = input.supplierName.trim()
    if (input.supplierId) {
      const supplier = await this.vendorsRepo.findById(ctx.organizationId, input.supplierId)
      if (!supplier) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El proveedor especificado no existe en la organización.')
      }
      supplierName = supplier.company || supplier.name || supplierName
    }

    let warehouseName = input.warehouseName?.trim() || null
    if (input.warehouseId) {
      const wh = await this.compraRepo.findWarehouseById(ctx.organizationId, input.warehouseId)
      if (!wh) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El almacén especificado no existe en la organización.')
      }
      warehouseName = wh.name
    }

    const explicitFolio = input.folio?.trim().toUpperCase()
    if (explicitFolio) {
      const duplicate = await this.compraRepo.findByFolio(ctx.organizationId, explicitFolio)
      if (duplicate) {
        throw new AppError(409, 'DUPLICATE_FOLIO', `Ya existe una orden de compra con el folio '${explicitFolio}'.`)
      }
    }

    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const extCollision = await this.compraRepo.findByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (extCollision) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe una compra vinculada a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const totals = calculateLines(
      input.items.map((it) => ({ ...it, receivedQty: it.receivedQty ?? 0 }))
    )

    const created = await this.compraRepo.create(ctx.organizationId, {
      ...(explicitFolio ? { folio: explicitFolio } : {}),
      requisitionId: input.requisitionId ?? null,
      supplierId: input.supplierId ?? null,
      supplierName,
      warehouseId: input.warehouseId ?? null,
      warehouseName,
      orderDate: input.orderDate || new Date().toISOString().slice(0, 10),
      expectedDate: input.expectedDate ?? null,
      status: input.status || 'Emitida',
      currency: input.currency || 'MXN',
      exchangeRate: input.exchangeRate ?? 1,
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      total: totals.total,
      items: totals.items,
      notes: input.notes?.trim() || null,
      ...ext,
    })

    if (linkedRequisition && linkedRequisition.status !== 'Convertida a OC') {
      const nowIso = new Date().toISOString()
      await this.compraRepo.updateRequisition(ctx.organizationId, linkedRequisition.id, {
        status: 'Convertida a OC',
        linkedPoFolio: created.folio,
        ...(linkedRequisition.approvedBy ? {} : { approvedBy: ctx.actorName, approvedAt: nowIso }),
      })
    }

    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType: 'purchase_order',
        entityId: created.id,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
        syncDirection: 'inbound',
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Orden de Compra',
      entityId: created.id,
      summary: `Creación de orden de compra ${created.folio} con proveedor '${created.supplierName}'.`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateCompra(ctx: TenantContext, id: string, input: UpdateCompraInput) {
    const existing = await this.getCompra(ctx, id)

    if (input.folio !== undefined) {
      const normFolio = input.folio.trim().toUpperCase()
      const collision = await this.compraRepo.findByFolio(ctx.organizationId, normFolio)
      if (collision && collision.id !== id) {
        throw new AppError(409, 'DUPLICATE_FOLIO', `El folio '${normFolio}' pertenece a otra compra.`)
      }
    }

    if (input.requisitionId) {
      const req = await this.compraRepo.findRequisitionById(ctx.organizationId, input.requisitionId)
      if (!req) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'La requisición especificada no existe en la organización.')
      }
    }

    let supplierName = input.supplierName !== undefined ? input.supplierName.trim() : existing.supplierName
    if (input.supplierId !== undefined && input.supplierId) {
      const supplier = await this.vendorsRepo.findById(ctx.organizationId, input.supplierId)
      if (!supplier) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El proveedor especificado no existe en la organización.')
      }
      if (input.supplierName === undefined) {
        supplierName = supplier.company || supplier.name || supplierName
      }
    }

    let warehouseName = input.warehouseName !== undefined ? input.warehouseName?.trim() || null : existing.warehouseName
    if (input.warehouseId !== undefined) {
      if (input.warehouseId) {
        const wh = await this.compraRepo.findWarehouseById(ctx.organizationId, input.warehouseId)
        if (!wh) {
          throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El almacén especificado no existe en la organización.')
        }
        warehouseName = wh.name
      } else {
        warehouseName = null
      }
    }

    const extPatch = await normalizeExternalForUpdate(
      ctx,
      'purchase_order',
      id,
      input,
      existing,
      (orgId, src, extId) => this.compraRepo.findByExternal(orgId, src, extId),
      this.mappingsRepo
    )

    const totals = input.items ? calculateLines(input.items) : null

    const updated = await this.compraRepo.update(ctx.organizationId, id, {
      ...(input.folio !== undefined ? { folio: input.folio.trim().toUpperCase() } : {}),
      ...(input.requisitionId !== undefined ? { requisitionId: input.requisitionId } : {}),
      ...(input.supplierId !== undefined ? { supplierId: input.supplierId } : {}),
      ...(input.supplierName !== undefined || input.supplierId !== undefined ? { supplierName } : {}),
      ...(input.warehouseId !== undefined ? { warehouseId: input.warehouseId } : {}),
      ...(input.warehouseId !== undefined || input.warehouseName !== undefined ? { warehouseName } : {}),
      ...(input.orderDate !== undefined ? { orderDate: input.orderDate } : {}),
      ...(input.expectedDate !== undefined ? { expectedDate: input.expectedDate } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(input.exchangeRate !== undefined ? { exchangeRate: input.exchangeRate } : {}),
      ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
      ...(totals ? totals : {}),
      ...extPatch,
    })

    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Orden de compra no encontrada.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Orden de Compra',
      entityId: id,
      summary: `Actualización de orden de compra ${updated.folio} (${updated.status}).`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    return updated
  }

  async updateCompraStatus(ctx: TenantContext, id: string, status: string) {
    const existing = await this.getCompra(ctx, id)
    if (existing.status === 'Recibida' && status === 'Cancelada') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No se puede cancelar una orden de compra cuya mercancía ya fue recibida.'
      )
    }

    const updated = await this.compraRepo.update(ctx.organizationId, id, { status })
    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Orden de compra no encontrada.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Orden de Compra',
      entityId: id,
      summary: `Orden de compra ${updated.folio} cambió a estado '${status}'.`,
    })

    return updated
  }

  async deleteCompra(ctx: TenantContext, id: string) {
    const existing = await this.getCompra(ctx, id)
    if (existing.status === 'Recibida') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No se puede eliminar una orden de compra ya recibida.'
      )
    }

    const linkedReceptions = await this.compraRepo.listReceptions(
      ctx.organizationId,
      { page: 1, pageSize: 1, search: '', sortBy: 'createdAt', sortDir: 'desc', includeDeleted: false },
      ctx.requestId,
      { purchaseOrderId: id }
    )
    if (linkedReceptions.meta.totalItems > 0) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No se puede eliminar una orden de compra con recepciones registradas.'
      )
    }

    await this.compraRepo.softDelete(ctx.organizationId, id)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Orden de Compra',
      entityId: id,
      summary: `Baja lógica de orden de compra ${existing.folio}.`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }

  // =========================================================================
  // RECEPCIONES DE MERCANCÍA
  // =========================================================================

  async listReceptions(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { purchaseOrderId?: string; warehouseId?: string; status?: string }
  ) {
    return this.compraRepo.listReceptions(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getReception(ctx: TenantContext, id: string) {
    const rec = await this.compraRepo.findReceptionById(ctx.organizationId, id)
    if (!rec) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Recepción de mercancía no encontrada.')
    }
    return rec
  }

  async createReception(ctx: TenantContext, input: CreateReceptionInput) {
    const po = await this.getCompra(ctx, input.purchaseOrderId)
    if (po.status === 'Cancelada') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `No se pueden registrar recepciones para la orden cancelada ${po.folio}.`
      )
    }

    const warehouseId = input.warehouseId ?? po.warehouseId
    if (!warehouseId) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'Debe especificar un warehouseId válido para registrar la entrada a inventario.'
      )
    }
    const warehouse = await this.compraRepo.findWarehouseById(ctx.organizationId, warehouseId)
    if (!warehouse) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El almacén especificado no existe en la organización.')
    }

    const totalReceivedInBatch = input.lines.reduce((acc, l) => acc + l.receivedQty, 0)
    if (totalReceivedInBatch <= 0) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'La recepción debe incluir al menos una partida con cantidad recibida mayor a 0.'
      )
    }

    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const extCollision = await this.compraRepo.findReceptionByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (extCollision) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe una recepción vinculada a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const updatedOrderItems: PurchaseOrderLineItemEntity[] = po.items.map((item) => ({ ...item }))

    const normalizedLines = input.lines.map((line) => {
      const skuUpper = (line.sku || '').trim().toUpperCase()
      const nameLower = line.name.trim().toLowerCase()
      const matchIdx = updatedOrderItems.findIndex(
        (poItem) =>
          (line.productId && poItem.productId === line.productId) ||
          (skuUpper && (poItem.sku || '').trim().toUpperCase() === skuUpper) ||
          poItem.name.trim().toLowerCase() === nameLower
      )

      const matchedPoItem = matchIdx >= 0 ? updatedOrderItems[matchIdx] : undefined
      if (matchedPoItem) {
        matchedPoItem.receivedQty = round2((matchedPoItem.receivedQty ?? 0) + line.receivedQty)
      }

      return {
        productId: line.productId ?? matchedPoItem?.productId ?? null,
        sku: line.sku ?? matchedPoItem?.sku ?? null,
        name: line.name.trim(),
        orderedQty: line.orderedQty ?? matchedPoItem?.quantity ?? line.receivedQty,
        receivedQty: line.receivedQty,
        unitCost: line.unitCost ?? matchedPoItem?.unitPrice ?? 0,
      }
    })

    const allPoItemsFulfilled =
      updatedOrderItems.length > 0 &&
      updatedOrderItems.every((item) => (item.receivedQty ?? 0) >= item.quantity)

    const nextOrderStatus = allPoItemsFulfilled ? 'Recibida' : 'Parcial'
    const receptionStatus = input.status || (allPoItemsFulfilled ? 'Completada' : 'Parcial')

    const created = await this.compraRepo.createReception(ctx.organizationId, {
      ...(input.folio ? { folio: input.folio } : {}),
      purchaseOrderId: po.id,
      purchaseOrderFolio: po.folio,
      supplierId: po.supplierId,
      supplierName: po.supplierName,
      warehouseId: warehouse.id,
      warehouseName: warehouse.name,
      receivedBy: input.receivedBy?.trim() || ctx.actorName,
      receivedAt: input.receivedAt || new Date().toISOString(),
      status: receptionStatus,
      lines: normalizedLines,
      notes: input.notes?.trim() || null,
      updatedOrderItems,
      nextOrderStatus,
      actorName: ctx.actorName,
      applyInventory: true,
      ...ext,
    })

    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType: 'reception',
        entityId: created.id,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
        syncDirection: 'inbound',
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Recepción de Compra',
      entityId: created.id,
      summary: `Recepción ${created.folio} para orden ${po.folio} en '${warehouse.name}' (${receptionStatus}).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async deleteReception(ctx: TenantContext, id: string) {
    const existing = await this.getReception(ctx, id)
    await this.compraRepo.softDeleteReception(ctx.organizationId, id)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Recepción de Compra',
      entityId: id,
      summary: `Baja lógica de recepción ${existing.folio}.`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }

  // =========================================================================
  // FACTURAS DE PROVEEDOR (CXP)
  // =========================================================================

  async listBills(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; supplierId?: string; purchaseOrderId?: string }
  ) {
    return this.compraRepo.listBills(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getBill(ctx: TenantContext, id: string) {
    const bill = await this.compraRepo.findBillById(ctx.organizationId, id)
    if (!bill) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Factura de proveedor no encontrada.')
    }
    return bill
  }

  async createBill(ctx: TenantContext, input: CreateSupplierBillInput): Promise<SupplierBillEntity> {
    let purchaseOrderFolio: string | null = null
    if (input.purchaseOrderId) {
      const po = await this.compraRepo.findById(ctx.organizationId, input.purchaseOrderId)
      if (!po) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'La orden de compra vinculada no existe en la organización.')
      }
      if (po.status === 'Cancelada') {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede facturar una orden de compra cancelada.')
      }
      purchaseOrderFolio = po.folio
    }

    let supplierName = input.supplierName.trim()
    if (input.supplierId) {
      const supplier = await this.vendorsRepo.findById(ctx.organizationId, input.supplierId)
      if (!supplier) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El proveedor especificado no existe en la organización.')
      }
      supplierName = supplier.company || supplier.name || supplierName
    }

    const explicitFolio = input.folio?.trim().toUpperCase()
    if (explicitFolio) {
      const dupFolio = await this.compraRepo.findBillByFolio(ctx.organizationId, explicitFolio)
      if (dupFolio) {
        throw new AppError(409, 'DUPLICATE_FOLIO', `Ya existe una factura de proveedor con el folio '${explicitFolio}'.`)
      }
    }

    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const extCollision = await this.compraRepo.findBillByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (extCollision) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe una factura de proveedor vinculada a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const totals = calculateLines(input.items)
    const paidAmount = round2(input.paidAmount ?? 0)
    if (paidAmount > totals.total) {
      throw new AppError(422, 'VALIDATION_ERROR', 'El monto pagado no puede exceder el total de la factura.')
    }

    const issueDate = input.issueDate || new Date().toISOString().slice(0, 10)
    const status = deriveBillStatus(totals.total, paidAmount, input.dueDate, input.status)

    const created = await this.compraRepo.createBill(ctx.organizationId, {
      ...(explicitFolio ? { folio: explicitFolio } : {}),
      supplierInvoiceRef: input.supplierInvoiceRef?.trim() || null,
      purchaseOrderId: input.purchaseOrderId ?? null,
      purchaseOrderFolio,
      supplierId: input.supplierId ?? null,
      supplierName,
      issueDate,
      dueDate: input.dueDate,
      status,
      currency: input.currency || 'MXN',
      exchangeRate: input.exchangeRate ?? 1,
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      total: totals.total,
      paidAmount,
      paymentMethod: input.paymentMethod?.trim() || 'Transferencia SPEI',
      items: totals.items,
      notes: input.notes?.trim() || null,
      ...ext,
    })

    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType: 'supplier_bill',
        entityId: created.id,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
        syncDirection: 'inbound',
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Factura de Proveedor',
      entityId: created.id,
      summary: `Factura de proveedor ${created.folio} registrada para '${created.supplierName}' (${created.total} ${created.currency}).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async createBillFromOrder(
    ctx: TenantContext,
    orderId: string,
    input: CreateSupplierBillFromOrderInput
  ): Promise<SupplierBillEntity> {
    const po = await this.getCompra(ctx, orderId)
    if (po.status === 'Cancelada') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede generar factura de una orden cancelada.')
    }

    const issueDate = input.issueDate || new Date().toISOString().slice(0, 10)
    const dueDate = input.dueDate || addDaysIso(issueDate, 30)

    return this.createBill(ctx, {
      supplierInvoiceRef: input.supplierInvoiceRef ?? null,
      purchaseOrderId: po.id,
      supplierId: po.supplierId,
      supplierName: po.supplierName,
      issueDate,
      dueDate,
      currency: po.currency,
      exchangeRate: po.exchangeRate,
      paidAmount: input.paidAmount ?? 0,
      paymentMethod: input.paymentMethod || 'Transferencia SPEI',
      items: po.items.map((it) => ({
        productId: it.productId ?? null,
        sku: it.sku ?? null,
        name: it.name,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        discountPct: it.discountPct ?? 0,
        taxRate: it.taxRate ?? 16,
      })),
      notes: input.notes?.trim() || po.notes,
    })
  }

  async updateBill(ctx: TenantContext, id: string, input: UpdateSupplierBillInput) {
    const existing = await this.getBill(ctx, id)
    if (existing.status === 'Cancelada' && input.status !== 'Cancelada') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede modificar una factura de proveedor cancelada.')
    }

    const extPatch = await normalizeExternalForUpdate(
      ctx,
      'supplier_bill',
      id,
      input,
      existing,
      (orgId, src, extId) => this.compraRepo.findBillByExternal(orgId, src, extId),
      this.mappingsRepo
    )

    const totals = input.items ? calculateLines(input.items) : null
    const nextTotal = totals ? totals.total : existing.total
    const nextPaidAmount = input.paidAmount !== undefined ? round2(input.paidAmount) : existing.paidAmount

    if (nextPaidAmount > nextTotal) {
      throw new AppError(422, 'VALIDATION_ERROR', 'El monto pagado no puede exceder el total de la factura.')
    }

    const nextDueDate = input.dueDate ?? existing.dueDate
    const nextStatus = deriveBillStatus(nextTotal, nextPaidAmount, nextDueDate, input.status ?? existing.status)

    const updated = await this.compraRepo.updateBill(ctx.organizationId, id, {
      ...(input.supplierInvoiceRef !== undefined
        ? { supplierInvoiceRef: input.supplierInvoiceRef?.trim() || null }
        : {}),
      ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
      ...(input.paymentMethod !== undefined ? { paymentMethod: input.paymentMethod.trim() } : {}),
      ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
      ...(totals ? totals : {}),
      paidAmount: nextPaidAmount,
      status: nextStatus,
      ...extPatch,
    })

    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Factura de proveedor no encontrada.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Factura de Proveedor',
      entityId: updated.id,
      summary: `Factura ${updated.folio} actualizada (estado: ${updated.status}, pagado: ${updated.paidAmount}).`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    return updated
  }

  async cancelBill(ctx: TenantContext, id: string, note?: string) {
    const existing = await this.getBill(ctx, id)
    if (existing.status === 'Pagada' || existing.paidAmount > 0) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No se puede cancelar una factura de proveedor con pagos aplicados.'
      )
    }

    const updated = await this.compraRepo.updateBill(ctx.organizationId, id, {
      status: 'Cancelada',
      ...(note?.trim() ? { notes: note.trim() } : {}),
    })
    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Factura de proveedor no encontrada.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Factura de Proveedor',
      entityId: updated.id,
      summary: `Cancelación de factura de proveedor ${updated.folio}.`,
    })

    return updated
  }

  async deleteBill(ctx: TenantContext, id: string) {
    const existing = await this.getBill(ctx, id)
    if (existing.status === 'Pagada' || existing.paidAmount > 0) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No se puede eliminar una factura de proveedor que ya tiene pagos aplicados.'
      )
    }

    await this.compraRepo.softDeleteBill(ctx.organizationId, id)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Factura de Proveedor',
      entityId: id,
      summary: `Baja lógica de factura de proveedor ${existing.folio}.`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }

  // =========================================================================
  // DEVOLUCIONES A PROVEEDOR (CON WORKFLOW CONFIGURABLE)
  // =========================================================================

  async listSupplierReturns(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; supplierId?: string; approvalStatus?: string }
  ) {
    return this.compraRepo.listSupplierReturns(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getSupplierReturn(ctx: TenantContext, id: string) {
    const ret = await this.compraRepo.findSupplierReturnById(ctx.organizationId, id)
    if (!ret) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Devolución a proveedor no encontrada.')
    }
    return ret
  }

  async createSupplierReturn(
    ctx: TenantContext,
    input: CreateSupplierReturnInput
  ): Promise<SupplierReturnEntity> {
    let purchaseOrderFolio: string | null = null
    if (input.purchaseOrderId) {
      const po = await this.compraRepo.findById(ctx.organizationId, input.purchaseOrderId)
      if (!po) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'La orden de compra vinculada no existe en la organización.')
      }
      purchaseOrderFolio = po.folio
    }

    let billFolio: string | null = null
    if (input.billId) {
      const bill = await this.compraRepo.findBillById(ctx.organizationId, input.billId)
      if (!bill) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'La factura de proveedor vinculada no existe en la organización.')
      }
      billFolio = bill.folio
    }

    let supplierName = input.supplierName.trim()
    if (input.supplierId) {
      const supplier = await this.vendorsRepo.findById(ctx.organizationId, input.supplierId)
      if (!supplier) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El proveedor especificado no existe en la organización.')
      }
      supplierName = supplier.company || supplier.name || supplierName
    }

    let warehouseName: string | null = null
    if (input.warehouseId) {
      const wh = await this.compraRepo.findWarehouseById(ctx.organizationId, input.warehouseId)
      if (!wh) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El almacén especificado no existe en la organización.')
      }
      warehouseName = wh.name
    }

    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const collision = await this.compraRepo.findSupplierReturnByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (collision) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe una devolución a proveedor vinculada a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const workflow = await this.adminRepo.findReturnWorkflowByKind(ctx.organizationId, 'supplier')
    const initialStatus = (input.status || workflow?.initialStatus || 'Borrador') as SupplierReturnStatus
    const totals = computeSupplierReturnTotals(input.items)
    const nowIso = new Date().toISOString()

    const created = await this.compraRepo.createSupplierReturn(ctx.organizationId, {
      returnDate: input.returnDate || nowIso.slice(0, 10),
      purchaseOrderId: input.purchaseOrderId ?? null,
      purchaseOrderFolio,
      billId: input.billId ?? null,
      billFolio,
      supplierId: input.supplierId ?? null,
      supplierName,
      warehouseId: input.warehouseId ?? null,
      warehouseName,
      reason: input.reason.trim(),
      resolution: input.resolution.trim(),
      status: initialStatus,
      currency: input.currency || 'MXN',
      subtotal: totals.subtotal,
      taxTotal: totals.taxTotal,
      totalCredit: totals.totalCredit,
      creditNoteFolio: input.creditNoteFolio?.trim() || null,
      rmaSupplierCode: input.rmaSupplierCode?.trim() || null,
      items: totals.lines,
      workflowHistory: [
        {
          id: crypto.randomUUID(),
          timestampIso: nowIso,
          toStatus: initialStatus,
          actor: ctx.actorName,
          action: 'created',
          note: input.notes?.trim() || undefined,
        },
      ],
      approvalStatus: 'not_required',
      pendingTargetStatus: null,
      inventoryApplied: false,
      financeApplied: false,
      notes: input.notes?.trim() || null,
      createdBy: ctx.actorName,
      ...ext,
    })

    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType: 'supplier_return',
        entityId: created.id,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
        syncDirection: 'inbound',
      })
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Devolución a Proveedor',
      entityId: created.id,
      summary: `Devolución a proveedor ${created.folio} creada para '${created.supplierName}' (${created.totalCredit} ${created.currency}).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateSupplierReturn(
    ctx: TenantContext,
    id: string,
    input: UpdateSupplierReturnInput
  ): Promise<SupplierReturnEntity> {
    const existing = await this.getSupplierReturn(ctx, id)
    if (existing.status === 'Acreditada / compensada' || existing.status === 'Cancelada') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `No es posible editar una devolución en estado '${existing.status}'.`
      )
    }

    let warehouseName = existing.warehouseName
    if (input.warehouseId !== undefined) {
      if (input.warehouseId) {
        const wh = await this.compraRepo.findWarehouseById(ctx.organizationId, input.warehouseId)
        if (!wh) {
          throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El almacén especificado no existe en la organización.')
        }
        warehouseName = wh.name
      } else {
        warehouseName = null
      }
    }

    const extPatch = await normalizeExternalForUpdate(
      ctx,
      'supplier_return',
      id,
      input,
      existing,
      (orgId, src, extId) => this.compraRepo.findSupplierReturnByExternal(orgId, src, extId),
      this.mappingsRepo
    )

    const totals = input.items ? computeSupplierReturnTotals(input.items) : null

    const updated = await this.compraRepo.updateSupplierReturn(ctx.organizationId, id, {
      ...(input.warehouseId !== undefined ? { warehouseId: input.warehouseId, warehouseName } : {}),
      ...(input.reason !== undefined ? { reason: input.reason.trim() } : {}),
      ...(input.resolution !== undefined ? { resolution: input.resolution.trim() } : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(input.rmaSupplierCode !== undefined
        ? { rmaSupplierCode: input.rmaSupplierCode?.trim() || null }
        : {}),
      ...(input.creditNoteFolio !== undefined
        ? { creditNoteFolio: input.creditNoteFolio?.trim() || null }
        : {}),
      ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
      ...(totals
        ? {
            items: totals.lines,
            subtotal: totals.subtotal,
            taxTotal: totals.taxTotal,
            totalCredit: totals.totalCredit,
          }
        : {}),
      ...extPatch,
    })

    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Devolución a proveedor no encontrada.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Devolución a Proveedor',
      entityId: updated.id,
      summary: `Devolución a proveedor ${updated.folio} actualizada.`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    return updated
  }

  async transitionSupplierReturn(
    ctx: TenantContext,
    id: string,
    input: {
      action?: 'transition' | 'request_approval' | 'approve' | 'reject_approval'
      targetStatus?: SupplierReturnStatus
      note?: string
      creditNoteFolio?: string
      rmaSupplierCode?: string
    }
  ): Promise<SupplierReturnEntity> {
    const existing = await this.getSupplierReturn(ctx, id)
    const workflow = await this.adminRepo.findReturnWorkflowByKind(ctx.organizationId, 'supplier')
    if (!workflow) {
      throw new AppError(
        500,
        'INTERNAL_ERROR',
        'No se encontró configuración de flujo de devoluciones para proveedores.'
      )
    }

    const action = input.action || 'transition'
    const nowIso = new Date().toISOString()

    if (action === 'approve') {
      if (existing.approvalStatus !== 'pending' || !existing.pendingTargetStatus) {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Esta devolución no tiene una aprobación pendiente.')
      }
      const targetStatus = existing.pendingTargetStatus
      const targetStep = workflow.steps.find((s) => s.status === targetStatus)
      if (!targetStep || !targetStep.enabled) {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', `El estado destino '${targetStatus}' está deshabilitado.`)
      }
      if (!hasApproverPermission(ctx, targetStep.approverRole)) {
        throw new AppError(
          403,
          'RBAC_FORBIDDEN',
          `Se requiere rol '${targetStep.approverRole}' o Administrador para aprobar este paso.`
        )
      }

      let creditNoteFolio = existing.creditNoteFolio
      if (targetStatus === 'Acreditada / compensada') {
        if (input.creditNoteFolio?.trim()) {
          creditNoteFolio = input.creditNoteFolio.trim()
        } else if (!existing.creditNoteFolio) {
          const scheme = isPostgresEnabled()
            ? await getOrganizationFolioScheme(ctx.organizationId)
            : normalizeFolioPrefixScheme(
                readDb().workspaceSettings.find(
                  (s) => s.organizationId === ctx.organizationId && !s.deletedAt
                )?.localeSettings?.folioPrefixScheme
              )
          const cnPrefix = resolveFolioPrefix('NC-PRV', scheme)
          creditNoteFolio = `${cnPrefix}-${existing.folio.replace(/^(DEV-PRV|RET-SUP)-?/, '')}`
        }
      }

      const rmaSupplierCode = input.rmaSupplierCode?.trim() || existing.rmaSupplierCode

      const nextHistory: CustomerReturnWorkflowHistoryEntryEntity[] = [
        ...existing.workflowHistory,
        {
          id: crypto.randomUUID(),
          timestampIso: nowIso,
          fromStatus: existing.status,
          toStatus: targetStatus,
          actor: ctx.actorName,
          action: 'approved',
          note: input.note?.trim() || undefined,
        },
      ]

      const updated = await this.compraRepo.updateSupplierReturn(ctx.organizationId, id, {
        status: targetStatus,
        approvalStatus: 'approved',
        pendingTargetStatus: null,
        creditNoteFolio,
        rmaSupplierCode,
        inventoryApplied:
          existing.inventoryApplied ||
          targetStatus === 'Enviada a proveedor' ||
          targetStatus === 'Acreditada / compensada',
        financeApplied: existing.financeApplied || targetStatus === 'Acreditada / compensada',
        notes: input.note?.trim() ? input.note.trim() : existing.notes,
        workflowHistory: nextHistory,
      })
      if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Devolución a proveedor no encontrada.')

      await this.auditRepo.append({
        organizationId: ctx.organizationId,
        category: 'inventory',
        operation: 'update',
        actorName: ctx.actorName,
        entityType: 'Devolución a Proveedor',
        entityId: updated.id,
        summary: `Aprobada transición de devolución ${updated.folio} a '${targetStatus}'.`,
      })

      return updated
    }

    if (action === 'reject_approval') {
      if (existing.approvalStatus !== 'pending' || !existing.pendingTargetStatus) {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Esta devolución no tiene una aprobación pendiente.')
      }
      const targetStep = workflow.steps.find((s) => s.status === existing.pendingTargetStatus)
      if (targetStep && !hasApproverPermission(ctx, targetStep.approverRole)) {
        throw new AppError(
          403,
          'RBAC_FORBIDDEN',
          `Se requiere rol '${targetStep.approverRole}' o Administrador para rechazar esta aprobación.`
        )
      }
      if (!input.note?.trim()) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Debe indicar el motivo al rechazar la aprobación.')
      }

      const nextHistory: CustomerReturnWorkflowHistoryEntryEntity[] = [
        ...existing.workflowHistory,
        {
          id: crypto.randomUUID(),
          timestampIso: nowIso,
          fromStatus: existing.status,
          toStatus: existing.status,
          actor: ctx.actorName,
          action: 'approval_rejected',
          note: input.note.trim(),
        },
      ]

      const updated = await this.compraRepo.updateSupplierReturn(ctx.organizationId, id, {
        approvalStatus: 'rejected',
        pendingTargetStatus: null,
        notes: input.note.trim(),
        workflowHistory: nextHistory,
      })
      if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Devolución a proveedor no encontrada.')

      await this.auditRepo.append({
        organizationId: ctx.organizationId,
        category: 'inventory',
        operation: 'update',
        actorName: ctx.actorName,
        entityType: 'Devolución a Proveedor',
        entityId: updated.id,
        summary: `Solicitud de aprobación rechazada para devolución a proveedor ${updated.folio}.`,
      })

      return updated
    }

    // Standard transition or request_approval
    if (!input.targetStatus) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Debe especificar targetStatus para avanzar la devolución.')
    }

    const currentStep = workflow.steps.find((s) => s.status === existing.status)
    const targetStep = workflow.steps.find((s) => s.status === input.targetStatus)

    if (!targetStep || !targetStep.enabled) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `El estado '${input.targetStatus}' no está habilitado en el flujo configurado.`
      )
    }

    if (currentStep && !currentStep.allowedNextStatuses.includes(input.targetStatus)) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Transición no permitida de '${existing.status}' a '${input.targetStatus}' según el flujo configurado.`
      )
    }

    if (targetStep.requireNotesOnEntry && !input.note?.trim()) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        `El estado '${input.targetStatus}' requiere agregar notas de justificación.`
      )
    }

    const effectiveRma = input.rmaSupplierCode?.trim() || existing.rmaSupplierCode
    const effectiveCreditNote = input.creditNoteFolio?.trim() || existing.creditNoteFolio
    if (targetStep.requireDocumentRefOnEntry && !effectiveRma && !effectiveCreditNote) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        `El estado '${input.targetStatus}' requiere referencia documental del proveedor (rmaSupplierCode o creditNoteFolio).`
      )
    }

    const needsApproval =
      action === 'request_approval' ||
      (targetStep.requiresApproval && existing.totalCredit >= targetStep.approvalThresholdAmount)

    if (needsApproval && (action === 'request_approval' || !hasApproverPermission(ctx, targetStep.approverRole))) {
      const nextHistory: CustomerReturnWorkflowHistoryEntryEntity[] = [
        ...existing.workflowHistory,
        {
          id: crypto.randomUUID(),
          timestampIso: nowIso,
          fromStatus: existing.status,
          toStatus: input.targetStatus,
          actor: ctx.actorName,
          action: 'approval_requested',
          note: input.note?.trim() || undefined,
        },
      ]

      const updated = await this.compraRepo.updateSupplierReturn(ctx.organizationId, id, {
        approvalStatus: 'pending',
        pendingTargetStatus: input.targetStatus,
        ...(input.rmaSupplierCode?.trim() ? { rmaSupplierCode: input.rmaSupplierCode.trim() } : {}),
        ...(input.creditNoteFolio?.trim() ? { creditNoteFolio: input.creditNoteFolio.trim() } : {}),
        notes: input.note?.trim() ? input.note.trim() : existing.notes,
        workflowHistory: nextHistory,
      })
      if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Devolución a proveedor no encontrada.')

      await this.auditRepo.append({
        organizationId: ctx.organizationId,
        category: 'inventory',
        operation: 'update',
        actorName: ctx.actorName,
        entityType: 'Devolución a Proveedor',
        entityId: updated.id,
        summary: `Solicitada aprobación (${targetStep.approverRole}) para mover devolución ${updated.folio} a '${input.targetStatus}'.`,
      })

      return updated
    }

    let creditNoteFolio = effectiveCreditNote
    if (input.targetStatus === 'Acreditada / compensada') {
      if (input.creditNoteFolio?.trim()) {
        creditNoteFolio = input.creditNoteFolio.trim()
      } else if (!existing.creditNoteFolio) {
        const scheme = isPostgresEnabled()
          ? await getOrganizationFolioScheme(ctx.organizationId)
          : normalizeFolioPrefixScheme(
              readDb().workspaceSettings.find(
                (s) => s.organizationId === ctx.organizationId && !s.deletedAt
              )?.localeSettings?.folioPrefixScheme
            )
        const cnPrefix = resolveFolioPrefix('NC-PRV', scheme)
        creditNoteFolio = `${cnPrefix}-${existing.folio.replace(/^(DEV-PRV|RET-SUP)-?/, '')}`
      }
    }

    const nextHistory: CustomerReturnWorkflowHistoryEntryEntity[] = [
      ...existing.workflowHistory,
      {
        id: crypto.randomUUID(),
        timestampIso: nowIso,
        fromStatus: existing.status,
        toStatus: input.targetStatus,
        actor: ctx.actorName,
        action: 'transition',
        note: input.note?.trim() || undefined,
      },
    ]

    const updated = await this.compraRepo.updateSupplierReturn(ctx.organizationId, id, {
      status: input.targetStatus,
      approvalStatus: needsApproval ? 'approved' : 'not_required',
      pendingTargetStatus: null,
      creditNoteFolio,
      rmaSupplierCode: effectiveRma,
      inventoryApplied:
        existing.inventoryApplied ||
        input.targetStatus === 'Enviada a proveedor' ||
        input.targetStatus === 'Acreditada / compensada',
      financeApplied: existing.financeApplied || input.targetStatus === 'Acreditada / compensada',
      notes: input.note?.trim() ? input.note.trim() : existing.notes,
      workflowHistory: nextHistory,
    })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Devolución a proveedor no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Devolución a Proveedor',
      entityId: updated.id,
      summary: `Devolución a proveedor ${updated.folio} avanzó de '${existing.status}' a '${input.targetStatus}'.`,
    })

    return updated
  }

  async deleteSupplierReturn(ctx: TenantContext, id: string) {
    const existing = await this.getSupplierReturn(ctx, id)
    const workflow = await this.adminRepo.findReturnWorkflowByKind(ctx.organizationId, 'supplier')
    if (
      workflow?.preventDeleteAfterSettlement &&
      (existing.status === 'Acreditada / compensada' || existing.financeApplied || existing.inventoryApplied)
    ) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'El flujo configurado impide eliminar devoluciones acreditadas o con movimientos aplicados.'
      )
    }

    const deleted = await this.compraRepo.softDeleteSupplierReturn(ctx.organizationId, id)
    if (!deleted) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Devolución a proveedor no encontrada.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Devolución a Proveedor',
      entityId: id,
      summary: `Baja lógica de devolución a proveedor ${existing.folio}.`,
    })
  }
}
