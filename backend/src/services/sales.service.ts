import crypto from 'node:crypto'
import {
  isPostgresEnabled,
  readDb,
  type CustomerReturnEntity,
  type CustomerReturnLineItemEntity,
  type CustomerReturnStatus,
  type CustomerReturnWorkflowHistoryEntryEntity,
  type SalesInvoiceBillingMode,
  type SalesInvoiceStatus,
  type SalesLineItemEntity,
  type SalesOrderEntity,
} from '../db/storage.ts'
import { getOrganizationFolioScheme } from '../db/postgres.ts'
import { normalizeFolioPrefixScheme, resolveFolioPrefix } from '../constants/folioSchemes.ts'
import { AppError } from '../errors/AppError.ts'
import { AdminRepository } from '../repositories/admin.repository.ts'
import { AuditRepository } from '../repositories/audit.repository.ts'
import { ClientsRepository } from '../repositories/clients.repository.ts'
import { ExternalMappingsRepository } from '../repositories/externalMappings.repository.ts'
import { SalesRepository } from '../repositories/sales.repository.ts'
import type { IntegrableEntityType, PaginationQuery, TenantContext, TenantScopedEntity } from '../types/common.ts'
import { resolveExternalFields } from './integrations.service.ts'

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

export interface SalesLineInput {
  productId?: string | null
  sku?: string | null
  name: string
  quantity: number
  unitPrice: number
  discountPct?: number
  taxRate?: number
}

export interface CustomerReturnLineInput {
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

function computeLineTotals(items: SalesLineInput[]): {
  lines: SalesLineItemEntity[]
  subtotal: number
  taxAmount: number
  total: number
} {
  const lines: SalesLineItemEntity[] = items.map((item) => {
    const discountPct = item.discountPct ?? 0
    const taxRate = item.taxRate ?? 16
    const lineSubtotal = round2(item.quantity * item.unitPrice * (1 - discountPct / 100))
    const lineTax = round2(lineSubtotal * (taxRate / 100))
    const lineTotal = round2(lineSubtotal + lineTax)
    return {
      productId: item.productId ?? null,
      sku: item.sku ?? null,
      name: item.name,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountPct,
      taxRate,
      lineSubtotal,
      lineTax,
      lineTotal,
    }
  })

  const subtotal = round2(lines.reduce((acc, l) => acc + l.lineSubtotal, 0))
  const taxAmount = round2(lines.reduce((acc, l) => acc + l.lineTax, 0))
  const total = round2(subtotal + taxAmount)
  return { lines, subtotal, taxAmount, total }
}

function computeReturnTotals(items: CustomerReturnLineInput[]): {
  lines: CustomerReturnLineItemEntity[]
  subtotal: number
  taxTotal: number
  totalRefund: number
} {
  const lines: CustomerReturnLineItemEntity[] = items.map((item) => {
    const taxRate = item.taxRate ?? 16
    const subtotal = round2(item.quantity * item.unitAmount)
    const taxAmount = round2(subtotal * (taxRate / 100))
    const total = round2(subtotal + taxAmount)
    return {
      id: item.id || crypto.randomUUID(),
      sku: item.sku ?? null,
      name: item.name,
      quantity: item.quantity,
      unitAmount: item.unitAmount,
      taxRate,
      unitOfMeasure: item.unitOfMeasure || 'Pza',
      subtotal,
      taxAmount,
      total,
      condition: item.condition || 'Dañado / defectuoso',
      disposition: item.disposition || 'Cuarentena / revisión',
    }
  })

  const subtotal = round2(lines.reduce((acc, l) => acc + l.subtotal, 0))
  const taxTotal = round2(lines.reduce((acc, l) => acc + l.taxAmount, 0))
  const totalRefund = round2(subtotal + taxTotal)
  return { lines, subtotal, taxTotal, totalRefund }
}

function hasApproverPermission(ctx: TenantContext, approverRole: string): boolean {
  if (ctx.isFullAdmin) return true
  if (approverRole === 'Cualquier editor') return true
  const normalizedRequired = approverRole.trim().toLowerCase()
  return ctx.roleIds.some((roleId) => roleId.trim().toLowerCase() === normalizedRequired)
}

function normalizeExternalForUpdate<T extends TenantScopedEntity>(
  ctx: TenantContext,
  existing: T,
  input: { externalId?: string | null; externalSource?: string | null }
): { externalId: string | null; externalSource: string | null; externalSyncedAt: string | null } {
  if (input.externalId === undefined && input.externalSource === undefined) {
    return {
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    }
  }
  return resolveExternalFields(ctx, {
    externalId: input.externalId === undefined ? existing.externalId : input.externalId,
    externalSource: input.externalSource === undefined ? existing.externalSource : input.externalSource,
  })
}

const ALLOWED_ORDER_STATUSES: Record<SalesOrderEntity['status'], SalesOrderEntity['status'][]> = {
  Pendiente: ['Confirmado', 'En preparación', 'Cancelado'],
  Confirmado: ['En preparación', 'Enviado', 'Entregado', 'Cancelado'],
  'En preparación': ['Enviado', 'Entregado', 'Cancelado'],
  Enviado: ['Entregado', 'Cancelado'],
  Entregado: [],
  Cancelado: [],
}

export class SalesService {
  private readonly salesRepo = new SalesRepository()
  private readonly clientsRepo = new ClientsRepository()
  private readonly adminRepo = new AdminRepository()
  private readonly mappingsRepo = new ExternalMappingsRepository()
  private readonly auditRepo = new AuditRepository()

  private async syncExternalMapping(
    ctx: TenantContext,
    entityType: IntegrableEntityType,
    entityId: string,
    ext: { externalId: string | null; externalSource: string | null }
  ) {
    if (ext.externalId && ext.externalSource) {
      await this.mappingsRepo.upsertMapping({
        organizationId: ctx.organizationId,
        entityType,
        entityId,
        externalSystem: ext.externalSource,
        externalId: ext.externalId,
      })
    }
  }

  // --- Summary ---
  async getSummary(ctx: TenantContext) {
    return this.salesRepo.getSummary(ctx.organizationId)
  }

  // --- Catalog ---
  async listCatalog(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; itemType?: string; category?: string }
  ) {
    return this.salesRepo.listCatalog(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getCatalogItem(ctx: TenantContext, id: string) {
    const item = await this.salesRepo.findCatalogById(ctx.organizationId, id)
    if (!item) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Artículo del catálogo no encontrado.')
    return item
  }

  async createCatalogItem(
    ctx: TenantContext,
    input: {
      sku: string
      name: string
      itemType: 'Producto' | 'Servicio'
      category: string
      unit?: string
      unitPrice: number
      costPrice?: number
      taxRate?: number
      currency?: string
      billingModel?: 'Único' | 'Recurrente'
      status?: 'Activo' | 'Inactivo'
      trackInventory?: boolean
      description?: string | null
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    if (await this.salesRepo.findCatalogBySku(ctx.organizationId, input.sku)) {
      throw new AppError(409, 'DUPLICATE_FOLIO', `Ya existe un artículo con SKU '${input.sku}'.`)
    }
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      if (await this.salesRepo.findCatalogByExternal(ctx.organizationId, ext.externalSource, ext.externalId)) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `El ID externo ${ext.externalSource}:${ext.externalId} ya está asignado a otro producto.`
        )
      }
    }

    const created = await this.salesRepo.createCatalogItem(ctx.organizationId, {
      sku: input.sku.trim(),
      name: input.name.trim(),
      itemType: input.itemType,
      category: input.category.trim(),
      unit: input.unit ?? 'Pieza',
      unitPrice: input.unitPrice,
      costPrice: input.costPrice ?? 0,
      taxRate: input.taxRate ?? 16,
      currency: input.currency ?? 'MXN',
      billingModel: input.billingModel ?? 'Único',
      status: input.status ?? 'Activo',
      trackInventory: input.trackInventory ?? input.itemType === 'Producto',
      description: input.description ?? null,
      ...ext,
    })

    await this.syncExternalMapping(ctx, 'product', created.id, ext)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Catálogo de Ventas',
      entityId: created.id,
      summary: `Artículo ${created.sku} (${created.name}) agregado al catálogo de ventas.`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateCatalogItem(
    ctx: TenantContext,
    id: string,
    input: Partial<{
      sku: string
      name: string
      itemType: 'Producto' | 'Servicio'
      category: string
      unit: string
      unitPrice: number
      costPrice: number
      taxRate: number
      currency: string
      billingModel: 'Único' | 'Recurrente'
      status: 'Activo' | 'Inactivo'
      trackInventory: boolean
      description: string | null
      externalId: string | null
      externalSource: string | null
    }>
  ) {
    const existing = await this.getCatalogItem(ctx, id)

    if (input.sku && input.sku.trim().toLowerCase() !== existing.sku.trim().toLowerCase()) {
      const dup = await this.salesRepo.findCatalogBySku(ctx.organizationId, input.sku)
      if (dup && dup.id !== id) {
        throw new AppError(409, 'DUPLICATE_FOLIO', `Ya existe otro artículo con SKU '${input.sku}'.`)
      }
    }

    const ext = normalizeExternalForUpdate(ctx, existing, input)
    if (ext.externalId && ext.externalSource) {
      const dupExt = await this.salesRepo.findCatalogByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (dupExt && dupExt.id !== id) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `El ID externo ${ext.externalSource}:${ext.externalId} ya pertenece a otro artículo.`
        )
      }
    }

    const updated = await this.salesRepo.updateCatalogItem(ctx.organizationId, id, {
      ...(input.sku !== undefined ? { sku: input.sku.trim() } : {}),
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.itemType !== undefined ? { itemType: input.itemType } : {}),
      ...(input.category !== undefined ? { category: input.category.trim() } : {}),
      ...(input.unit !== undefined ? { unit: input.unit } : {}),
      ...(input.unitPrice !== undefined ? { unitPrice: input.unitPrice } : {}),
      ...(input.costPrice !== undefined ? { costPrice: input.costPrice } : {}),
      ...(input.taxRate !== undefined ? { taxRate: input.taxRate } : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(input.billingModel !== undefined ? { billingModel: input.billingModel } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.trackInventory !== undefined ? { trackInventory: input.trackInventory } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...ext,
    })

    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Artículo del catálogo no encontrado.')
    await this.syncExternalMapping(ctx, 'product', updated.id, ext)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Catálogo de Ventas',
      entityId: updated.id,
      summary: `Artículo ${updated.sku} actualizado.`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return updated
  }

  async deleteCatalogItem(ctx: TenantContext, id: string) {
    const existing = await this.getCatalogItem(ctx, id)
    const deleted = await this.salesRepo.softDeleteCatalogItem(ctx.organizationId, id)
    if (!deleted) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Artículo del catálogo no encontrado.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Catálogo de Ventas',
      entityId: id,
      summary: `Artículo ${existing.sku} (${existing.name}) eliminado del catálogo.`,
    })
  }

  // --- Quotes ---
  async listQuotes(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; clientId?: string }
  ) {
    return this.salesRepo.listQuotes(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getQuote(ctx: TenantContext, id: string) {
    const quote = await this.salesRepo.findQuoteById(ctx.organizationId, id)
    if (!quote) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cotización no encontrada.')
    return quote
  }

  async createQuote(
    ctx: TenantContext,
    input: {
      clientId?: string | null
      clientName: string
      issueDate?: string
      validUntil: string
      status?: 'Borrador' | 'Enviada' | 'Aprobada' | 'Rechazada' | 'Vencida'
      currency?: string
      exchangeRate?: number
      items: SalesLineInput[]
      notes?: string | null
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      if (await this.salesRepo.findQuoteByExternal(ctx.organizationId, ext.externalSource, ext.externalId)) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Cotización duplicada para ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    let resolvedClientName = input.clientName.trim()
    if (input.clientId) {
      const client = await this.clientsRepo.findById(ctx.organizationId, input.clientId)
      if (!client) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cliente especificado no existe en esta organización.')
      resolvedClientName = client.company
    }

    const totals = computeLineTotals(input.items)
    const created = await this.salesRepo.createQuote(ctx.organizationId, {
      clientId: input.clientId ?? null,
      clientName: resolvedClientName,
      issueDate: input.issueDate || new Date().toISOString().slice(0, 10),
      validUntil: input.validUntil,
      status: input.status ?? 'Borrador',
      currency: input.currency ?? 'MXN',
      exchangeRate: input.exchangeRate ?? 1,
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      total: totals.total,
      items: totals.lines,
      notes: input.notes ?? null,
      ...ext,
    })

    await this.syncExternalMapping(ctx, 'quote', created.id, ext)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Cotización',
      entityId: created.id,
      summary: `Cotización ${created.folio} creada para ${created.clientName} ($${created.total.toFixed(2)} ${created.currency}).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateQuote(
    ctx: TenantContext,
    id: string,
    input: Partial<{
      clientId: string | null
      clientName: string
      issueDate: string
      validUntil: string
      status: 'Borrador' | 'Enviada' | 'Aprobada' | 'Rechazada' | 'Vencida'
      currency: string
      exchangeRate: number
      items: SalesLineInput[]
      notes: string | null
      externalId: string | null
      externalSource: string | null
    }>
  ) {
    const existing = await this.getQuote(ctx, id)
    if (existing.status === 'Convertida') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede editar una cotización ya convertida a pedido.')
    }

    const ext = normalizeExternalForUpdate(ctx, existing, input)
    if (ext.externalId && ext.externalSource) {
      const dup = await this.salesRepo.findQuoteByExternal(ctx.organizationId, ext.externalSource, ext.externalId)
      if (dup && dup.id !== id) {
        throw new AppError(409, 'DUPLICATE_EXTERNAL_ID', `ID externo ya asignado a la cotización ${dup.folio}.`)
      }
    }

    let clientNamePatch = input.clientName?.trim()
    if (input.clientId !== undefined && input.clientId !== null) {
      const client = await this.clientsRepo.findById(ctx.organizationId, input.clientId)
      if (!client) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cliente especificado no existe en esta organización.')
      clientNamePatch = client.company
    }

    const totalsPatch = input.items ? computeLineTotals(input.items) : null
    const updated = await this.salesRepo.updateQuote(ctx.organizationId, id, {
      ...(input.clientId !== undefined ? { clientId: input.clientId } : {}),
      ...(clientNamePatch ? { clientName: clientNamePatch } : {}),
      ...(input.issueDate !== undefined ? { issueDate: input.issueDate } : {}),
      ...(input.validUntil !== undefined ? { validUntil: input.validUntil } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(input.exchangeRate !== undefined ? { exchangeRate: input.exchangeRate } : {}),
      ...(totalsPatch
        ? {
            subtotal: totalsPatch.subtotal,
            taxAmount: totalsPatch.taxAmount,
            total: totalsPatch.total,
            items: totalsPatch.lines,
          }
        : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...ext,
    })

    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cotización no encontrada.')
    await this.syncExternalMapping(ctx, 'quote', updated.id, ext)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Cotización',
      entityId: updated.id,
      summary: `Cotización ${updated.folio} actualizada (estado: ${updated.status}).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return updated
  }

  async updateQuoteStatus(
    ctx: TenantContext,
    id: string,
    status: 'Borrador' | 'Enviada' | 'Aprobada' | 'Rechazada' | 'Vencida'
  ) {
    const existing = await this.getQuote(ctx, id)
    if (existing.status === 'Convertida') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Una cotización convertida no puede cambiar de estado.')
    }
    const updated = await this.salesRepo.updateQuote(ctx.organizationId, id, { status })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cotización no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Cotización',
      entityId: updated.id,
      summary: `Cotización ${updated.folio} cambió de '${existing.status}' a '${status}'.`,
    })

    return updated
  }

  async convertQuoteToOrder(ctx: TenantContext, quoteId: string) {
    const quote = await this.getQuote(ctx, quoteId)
    if (quote.status === 'Convertida' || quote.status === 'Rechazada' || quote.status === 'Vencida') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `No se puede convertir una cotización en estado '${quote.status}'.`
      )
    }

    const order = await this.salesRepo.createOrder(ctx.organizationId, {
      quoteId: quote.id,
      clientId: quote.clientId,
      clientName: quote.clientName,
      orderDate: new Date().toISOString().slice(0, 10),
      deliveryDate: null,
      status: 'Confirmado',
      currency: quote.currency,
      exchangeRate: quote.exchangeRate,
      subtotal: quote.subtotal,
      taxAmount: quote.taxAmount,
      total: quote.total,
      items: quote.items,
      notes: quote.notes,
      externalId: null,
      externalSource: null,
      externalSyncedAt: null,
    })

    await this.salesRepo.updateQuote(ctx.organizationId, quote.id, { status: 'Convertida' })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Pedido de Venta',
      entityId: order.id,
      summary: `Cotización ${quote.folio} convertida al pedido firme ${order.folio}.`,
    })

    return order
  }

  async deleteQuote(ctx: TenantContext, id: string) {
    const existing = await this.getQuote(ctx, id)
    if (existing.status === 'Convertida') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede eliminar una cotización ya convertida a pedido.')
    }
    const deleted = await this.salesRepo.softDeleteQuote(ctx.organizationId, id)
    if (!deleted) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cotización no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Cotización',
      entityId: id,
      summary: `Cotización ${existing.folio} eliminada.`,
    })
  }

  // --- Orders ---
  async listOrders(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; clientId?: string }
  ) {
    return this.salesRepo.listOrders(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getOrder(ctx: TenantContext, id: string) {
    const order = await this.salesRepo.findOrderById(ctx.organizationId, id)
    if (!order) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Pedido de venta no encontrado.')
    return order
  }

  async createOrder(
    ctx: TenantContext,
    input: {
      quoteId?: string | null
      clientId?: string | null
      clientName: string
      orderDate?: string
      deliveryDate?: string | null
      status?: SalesOrderEntity['status']
      currency?: string
      exchangeRate?: number
      items: SalesLineInput[]
      notes?: string | null
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      if (await this.salesRepo.findOrderByExternal(ctx.organizationId, ext.externalSource, ext.externalId)) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Pedido duplicado para ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    if (input.quoteId) {
      const quote = await this.salesRepo.findQuoteById(ctx.organizationId, input.quoteId)
      if (!quote) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cotización referenciada no existe en esta organización.')
    }

    let resolvedClientName = input.clientName.trim()
    if (input.clientId) {
      const client = await this.clientsRepo.findById(ctx.organizationId, input.clientId)
      if (!client) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cliente especificado no existe en esta organización.')
      resolvedClientName = client.company
    }

    const totals = computeLineTotals(input.items)
    const created = await this.salesRepo.createOrder(ctx.organizationId, {
      quoteId: input.quoteId ?? null,
      clientId: input.clientId ?? null,
      clientName: resolvedClientName,
      orderDate: input.orderDate || new Date().toISOString().slice(0, 10),
      deliveryDate: input.deliveryDate ?? null,
      status: input.status ?? 'Confirmado',
      currency: input.currency ?? 'MXN',
      exchangeRate: input.exchangeRate ?? 1,
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      total: totals.total,
      items: totals.lines,
      notes: input.notes ?? null,
      ...ext,
    })

    await this.syncExternalMapping(ctx, 'sales_order', created.id, ext)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Pedido de Venta',
      entityId: created.id,
      summary: `Pedido ${created.folio} registrado para ${created.clientName}.`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateOrder(
    ctx: TenantContext,
    id: string,
    input: Partial<{
      clientId: string | null
      clientName: string
      orderDate: string
      deliveryDate: string | null
      currency: string
      exchangeRate: number
      items: SalesLineInput[]
      notes: string | null
      externalId: string | null
      externalSource: string | null
    }>
  ) {
    const existing = await this.getOrder(ctx, id)
    if (existing.status === 'Entregado' || existing.status === 'Cancelado') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `No se puede modificar un pedido en estado '${existing.status}'.`
      )
    }

    const ext = normalizeExternalForUpdate(ctx, existing, input)
    if (ext.externalId && ext.externalSource) {
      const dup = await this.salesRepo.findOrderByExternal(ctx.organizationId, ext.externalSource, ext.externalId)
      if (dup && dup.id !== id) {
        throw new AppError(409, 'DUPLICATE_EXTERNAL_ID', `ID externo ya asignado al pedido ${dup.folio}.`)
      }
    }

    let clientNamePatch = input.clientName?.trim()
    if (input.clientId !== undefined && input.clientId !== null) {
      const client = await this.clientsRepo.findById(ctx.organizationId, input.clientId)
      if (!client) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cliente especificado no existe en esta organización.')
      clientNamePatch = client.company
    }

    const totalsPatch = input.items ? computeLineTotals(input.items) : null
    const updated = await this.salesRepo.updateOrder(ctx.organizationId, id, {
      ...(input.clientId !== undefined ? { clientId: input.clientId } : {}),
      ...(clientNamePatch ? { clientName: clientNamePatch } : {}),
      ...(input.orderDate !== undefined ? { orderDate: input.orderDate } : {}),
      ...(input.deliveryDate !== undefined ? { deliveryDate: input.deliveryDate } : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(input.exchangeRate !== undefined ? { exchangeRate: input.exchangeRate } : {}),
      ...(totalsPatch
        ? {
            subtotal: totalsPatch.subtotal,
            taxAmount: totalsPatch.taxAmount,
            total: totalsPatch.total,
            items: totalsPatch.lines,
          }
        : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...ext,
    })

    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Pedido de venta no encontrado.')
    await this.syncExternalMapping(ctx, 'sales_order', updated.id, ext)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Pedido de Venta',
      entityId: updated.id,
      summary: `Pedido ${updated.folio} actualizado.`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return updated
  }

  async updateOrderStatus(ctx: TenantContext, id: string, nextStatus: SalesOrderEntity['status']) {
    const existing = await this.getOrder(ctx, id)
    if (existing.status === nextStatus) return existing
    const allowed = ALLOWED_ORDER_STATUSES[existing.status] || []
    if (!allowed.includes(nextStatus)) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Transición no permitida de '${existing.status}' a '${nextStatus}'.`
      )
    }

    const updated = await this.salesRepo.updateOrder(ctx.organizationId, id, { status: nextStatus })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Pedido de venta no encontrado.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Pedido de Venta',
      entityId: updated.id,
      summary: `Pedido ${updated.folio} avanzó de '${existing.status}' a '${nextStatus}'.`,
    })

    return updated
  }

  async convertOrderToInvoice(
    ctx: TenantContext,
    orderId: string,
    opts?: {
      billingMode?: SalesInvoiceBillingMode
      dueDate?: string
      paymentMethod?: string
      stampCfdi?: boolean
      notes?: string | null
    }
  ) {
    const order = await this.getOrder(ctx, orderId)
    if (order.status === 'Cancelado') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede facturar un pedido cancelado.')
    }

    const issueDate = new Date().toISOString().slice(0, 10)
    const defaultDue = new Date(Date.now() + 30 * 86400 * 1000).toISOString().slice(0, 10)
    const billingMode: SalesInvoiceBillingMode = opts?.billingMode ?? 'Fiscal'
    const shouldStamp = opts?.stampCfdi ?? billingMode === 'Fiscal'

    const invoice = await this.salesRepo.createInvoice(ctx.organizationId, {
      orderId: order.id,
      orderFolio: order.folio,
      clientId: order.clientId,
      clientName: order.clientName,
      issueDate,
      dueDate: opts?.dueDate || defaultDue,
      status: 'Emitida',
      billingMode,
      cfdiUuid: shouldStamp ? crypto.randomUUID().toUpperCase() : null,
      currency: order.currency,
      exchangeRate: order.exchangeRate,
      subtotal: order.subtotal,
      taxAmount: order.taxAmount,
      total: order.total,
      paidAmount: 0,
      paymentMethod: opts?.paymentMethod || 'Transferencia SPEI',
      items: order.items,
      notes: opts?.notes ?? order.notes,
      externalId: null,
      externalSource: null,
      externalSyncedAt: null,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Factura de Venta',
      entityId: invoice.id,
      summary: `Pedido ${order.folio} facturado como ${invoice.folio} (${billingMode}).`,
    })

    return invoice
  }

  async deleteOrder(ctx: TenantContext, id: string) {
    const existing = await this.getOrder(ctx, id)
    if (existing.status === 'Entregado') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede eliminar un pedido ya entregado.')
    }
    const deleted = await this.salesRepo.softDeleteOrder(ctx.organizationId, id)
    if (!deleted) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Pedido de venta no encontrado.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Pedido de Venta',
      entityId: id,
      summary: `Pedido ${existing.folio} eliminado.`,
    })
  }

  // --- Invoices (Facturas) ---
  async listInvoices(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; clientId?: string; orderId?: string; billingMode?: string }
  ) {
    return this.salesRepo.listInvoices(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getInvoice(ctx: TenantContext, id: string) {
    const invoice = await this.salesRepo.findInvoiceById(ctx.organizationId, id)
    if (!invoice) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Factura de venta no encontrada.')
    return invoice
  }

  async createInvoice(
    ctx: TenantContext,
    input: {
      orderId?: string | null
      clientId?: string | null
      clientName: string
      issueDate?: string
      dueDate: string
      status?: SalesInvoiceStatus
      billingMode?: SalesInvoiceBillingMode
      cfdiUuid?: string | null
      stampCfdi?: boolean
      currency?: string
      exchangeRate?: number
      paidAmount?: number
      paymentMethod?: string
      items: SalesLineInput[]
      notes?: string | null
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      if (await this.salesRepo.findInvoiceByExternal(ctx.organizationId, ext.externalSource, ext.externalId)) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Factura duplicada para ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    let orderFolio: string | null = null
    let resolvedClientId = input.clientId ?? null
    let resolvedClientName = input.clientName.trim()

    if (input.orderId) {
      const order = await this.salesRepo.findOrderById(ctx.organizationId, input.orderId)
      if (!order) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Pedido referenciado no existe en esta organización.')
      orderFolio = order.folio
      resolvedClientId = resolvedClientId ?? order.clientId
      if (!resolvedClientName) resolvedClientName = order.clientName
    }

    if (resolvedClientId) {
      const client = await this.clientsRepo.findById(ctx.organizationId, resolvedClientId)
      if (!client) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cliente especificado no existe en esta organización.')
      resolvedClientName = client.company
    }

    const totals = computeLineTotals(input.items)
    const billingMode: SalesInvoiceBillingMode = input.billingMode ?? 'Fiscal'
    const paidAmount = Math.min(round2(input.paidAmount ?? 0), totals.total)

    let derivedStatus: SalesInvoiceStatus = input.status ?? 'Emitida'
    if (paidAmount >= totals.total && totals.total > 0 && derivedStatus !== 'Cancelada') {
      derivedStatus = 'Pagada'
    } else if (paidAmount > 0 && paidAmount < totals.total && derivedStatus === 'Emitida') {
      derivedStatus = 'Parcial'
    }

    const cfdiUuid =
      input.cfdiUuid?.trim() ||
      (input.stampCfdi && billingMode === 'Fiscal' && derivedStatus !== 'Borrador'
        ? crypto.randomUUID().toUpperCase()
        : null)

    const created = await this.salesRepo.createInvoice(ctx.organizationId, {
      orderId: input.orderId ?? null,
      orderFolio,
      clientId: resolvedClientId,
      clientName: resolvedClientName,
      issueDate: input.issueDate || new Date().toISOString().slice(0, 10),
      dueDate: input.dueDate,
      status: derivedStatus,
      billingMode,
      cfdiUuid,
      currency: input.currency ?? 'MXN',
      exchangeRate: input.exchangeRate ?? 1,
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      total: totals.total,
      paidAmount,
      paymentMethod: input.paymentMethod || 'Transferencia SPEI',
      items: totals.lines,
      notes: input.notes ?? null,
      ...ext,
    })

    await this.syncExternalMapping(ctx, 'sales_invoice', created.id, ext)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Factura de Venta',
      entityId: created.id,
      summary: `Factura ${created.folio} emitida a ${created.clientName} ($${created.total.toFixed(2)} ${created.currency}).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateInvoice(
    ctx: TenantContext,
    id: string,
    input: Partial<{
      dueDate: string
      status: SalesInvoiceStatus
      billingMode: SalesInvoiceBillingMode
      cfdiUuid: string | null
      paidAmount: number
      paymentMethod: string
      items: SalesLineInput[]
      notes: string | null
      externalId: string | null
      externalSource: string | null
    }>
  ) {
    const existing = await this.getInvoice(ctx, id)
    if (existing.status === 'Cancelada') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede modificar una factura cancelada.')
    }

    const ext = normalizeExternalForUpdate(ctx, existing, input)
    if (ext.externalId && ext.externalSource) {
      const dup = await this.salesRepo.findInvoiceByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (dup && dup.id !== id) {
        throw new AppError(409, 'DUPLICATE_EXTERNAL_ID', `ID externo ya asignado a la factura ${dup.folio}.`)
      }
    }

    const totalsPatch = input.items ? computeLineTotals(input.items) : null
    const nextTotal = totalsPatch ? totalsPatch.total : existing.total
    const nextPaid =
      input.paidAmount !== undefined ? Math.min(round2(input.paidAmount), nextTotal) : existing.paidAmount

    let nextStatus = input.status ?? existing.status
    if (nextStatus !== 'Cancelada') {
      if (nextPaid >= nextTotal && nextTotal > 0) {
        nextStatus = 'Pagada'
      } else if (nextPaid > 0 && nextPaid < nextTotal && (nextStatus === 'Emitida' || nextStatus === 'Pendiente')) {
        nextStatus = 'Parcial'
      }
    }

    const updated = await this.salesRepo.updateInvoice(ctx.organizationId, id, {
      ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
      status: nextStatus,
      ...(input.billingMode !== undefined ? { billingMode: input.billingMode } : {}),
      ...(input.cfdiUuid !== undefined ? { cfdiUuid: input.cfdiUuid } : {}),
      paidAmount: nextPaid,
      ...(input.paymentMethod !== undefined ? { paymentMethod: input.paymentMethod } : {}),
      ...(totalsPatch
        ? {
            subtotal: totalsPatch.subtotal,
            taxAmount: totalsPatch.taxAmount,
            total: totalsPatch.total,
            items: totalsPatch.lines,
          }
        : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...ext,
    })

    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Factura de venta no encontrada.')
    await this.syncExternalMapping(ctx, 'sales_invoice', updated.id, ext)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Factura de Venta',
      entityId: updated.id,
      summary: `Factura ${updated.folio} actualizada (estado: ${updated.status}, pagado: $${updated.paidAmount.toFixed(2)}).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return updated
  }

  async stampInvoice(ctx: TenantContext, id: string) {
    const existing = await this.getInvoice(ctx, id)
    if (existing.status === 'Cancelada') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede timbrar una factura cancelada.')
    }
    if (existing.cfdiUuid) {
      return existing
    }

    const cfdiUuid = crypto.randomUUID().toUpperCase()
    const nextStatus: SalesInvoiceStatus = existing.status === 'Borrador' ? 'Emitida' : existing.status
    const updated = await this.salesRepo.updateInvoice(ctx.organizationId, id, {
      cfdiUuid,
      status: nextStatus,
      billingMode: 'Fiscal',
    })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Factura de venta no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Factura de Venta',
      entityId: updated.id,
      summary: `Factura ${updated.folio} timbrada con CFDI UUID ${cfdiUuid}.`,
    })

    return updated
  }

  async cancelInvoice(ctx: TenantContext, id: string, reason?: string) {
    const existing = await this.getInvoice(ctx, id)
    if (existing.status === 'Cancelada') return existing
    if (existing.status === 'Pagada') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No se puede cancelar directamente una factura pagada; registre primero una devolución o nota de crédito.'
      )
    }

    const updatedNotes = reason
      ? [existing.notes, `Cancelación: ${reason.trim()}`].filter(Boolean).join(' | ')
      : existing.notes

    const updated = await this.salesRepo.updateInvoice(ctx.organizationId, id, {
      status: 'Cancelada',
      notes: updatedNotes,
    })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Factura de venta no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Factura de Venta',
      entityId: updated.id,
      summary: `Factura ${updated.folio} cancelada${reason ? `: ${reason}` : '.'}`,
    })

    return updated
  }

  async deleteInvoice(ctx: TenantContext, id: string) {
    const existing = await this.getInvoice(ctx, id)
    if (existing.cfdiUuid || existing.status === 'Pagada' || existing.paidAmount > 0) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No se puede eliminar una factura timbrada o con cobros aplicados; utilice cancelación.'
      )
    }
    const deleted = await this.salesRepo.softDeleteInvoice(ctx.organizationId, id)
    if (!deleted) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Factura de venta no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Factura de Venta',
      entityId: id,
      summary: `Factura ${existing.folio} eliminada.`,
    })
  }

  // --- Customer Returns (Devoluciones) ---
  async listCustomerReturns(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; clientId?: string; approvalStatus?: string }
  ) {
    return this.salesRepo.listCustomerReturns(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getCustomerReturn(ctx: TenantContext, id: string) {
    const ret = await this.salesRepo.findCustomerReturnById(ctx.organizationId, id)
    if (!ret) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Devolución de cliente no encontrada.')
    return ret
  }

  async createCustomerReturn(
    ctx: TenantContext,
    input: {
      returnDate?: string
      orderId?: string | null
      orderFolio?: string | null
      invoiceId?: string | null
      invoiceFolio?: string | null
      clientId?: string | null
      clientName: string
      warehouseId?: string | null
      warehouseName?: string | null
      reason: string
      resolution: string
      currency?: string
      items: CustomerReturnLineInput[]
      notes?: string | null
      externalId?: string | null
      externalSource?: string | null
    }
  ) {
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      if (
        await this.salesRepo.findCustomerReturnByExternal(
          ctx.organizationId,
          ext.externalSource,
          ext.externalId
        )
      ) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Devolución duplicada para ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    let orderFolio = input.orderFolio ?? null
    let invoiceFolio = input.invoiceFolio ?? null
    let resolvedClientId = input.clientId ?? null
    let resolvedClientName = input.clientName.trim()
    let warehouseName = input.warehouseName ?? null

    if (input.orderId) {
      const order = await this.salesRepo.findOrderById(ctx.organizationId, input.orderId)
      if (!order) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Pedido referenciado no existe en esta organización.')
      orderFolio = order.folio
      resolvedClientId = resolvedClientId ?? order.clientId
      if (!resolvedClientName) resolvedClientName = order.clientName
    }

    if (input.invoiceId) {
      const invoice = await this.salesRepo.findInvoiceById(ctx.organizationId, input.invoiceId)
      if (!invoice) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Factura referenciada no existe en esta organización.')
      invoiceFolio = invoice.folio
      resolvedClientId = resolvedClientId ?? invoice.clientId
      if (!resolvedClientName) resolvedClientName = invoice.clientName
    }

    if (resolvedClientId) {
      const client = await this.clientsRepo.findById(ctx.organizationId, resolvedClientId)
      if (!client) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cliente especificado no existe en esta organización.')
      resolvedClientName = client.company
    }

    if (input.warehouseId) {
      const warehouse = await this.salesRepo.findWarehouseById(ctx.organizationId, input.warehouseId)
      if (!warehouse) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Almacén especificado no existe en esta organización.')
      warehouseName = warehouse.name
    }

    const workflow = await this.adminRepo.findReturnWorkflowByKind(ctx.organizationId, 'customer')
    const initialStatus = (workflow?.initialStatus || 'Solicitada') as CustomerReturnStatus

    const totals = computeReturnTotals(input.items)
    const nowIso = new Date().toISOString()
    const historyEntry: CustomerReturnWorkflowHistoryEntryEntity = {
      id: crypto.randomUUID(),
      timestampIso: nowIso,
      toStatus: initialStatus,
      actor: ctx.actorName,
      action: 'created',
      note: input.notes || undefined,
    }

    const created = await this.salesRepo.createCustomerReturn(ctx.organizationId, {
      returnDate: input.returnDate || nowIso.slice(0, 10),
      orderId: input.orderId ?? null,
      orderFolio,
      invoiceId: input.invoiceId ?? null,
      invoiceFolio,
      clientId: resolvedClientId,
      clientName: resolvedClientName,
      warehouseId: input.warehouseId ?? null,
      warehouseName,
      reason: input.reason.trim(),
      resolution: input.resolution.trim(),
      status: initialStatus,
      currency: input.currency ?? 'MXN',
      subtotal: totals.subtotal,
      taxTotal: totals.taxTotal,
      totalRefund: totals.totalRefund,
      creditNoteFolio: null,
      items: totals.lines,
      workflowHistory: [historyEntry],
      approvalStatus: 'not_required',
      pendingTargetStatus: null,
      inventoryApplied: false,
      financeApplied: false,
      notes: input.notes ?? null,
      createdBy: ctx.actorName,
      ...ext,
    })

    await this.syncExternalMapping(ctx, 'customer_return', created.id, ext)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Devolución de Cliente',
      entityId: created.id,
      summary: `Devolución ${created.folio} creada para ${created.clientName} ($${created.totalRefund.toFixed(2)} ${created.currency}).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateCustomerReturn(
    ctx: TenantContext,
    id: string,
    input: Partial<{
      warehouseId: string | null
      warehouseName: string | null
      reason: string
      resolution: string
      currency: string
      items: CustomerReturnLineInput[]
      notes: string | null
      creditNoteFolio: string | null
      externalId: string | null
      externalSource: string | null
    }>
  ) {
    const existing = await this.getCustomerReturn(ctx, id)
    if (existing.status === 'Nota de crédito emitida' || existing.status === 'Rechazada') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `No se puede modificar una devolución en estado final '${existing.status}'.`
      )
    }

    const ext = normalizeExternalForUpdate(ctx, existing, input)
    if (ext.externalId && ext.externalSource) {
      const dup = await this.salesRepo.findCustomerReturnByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (dup && dup.id !== id) {
        throw new AppError(409, 'DUPLICATE_EXTERNAL_ID', `ID externo ya asignado a la devolución ${dup.folio}.`)
      }
    }

    let warehouseNamePatch = input.warehouseName
    if (input.warehouseId !== undefined && input.warehouseId !== null) {
      const wh = await this.salesRepo.findWarehouseById(ctx.organizationId, input.warehouseId)
      if (!wh) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Almacén especificado no existe en esta organización.')
      warehouseNamePatch = wh.name
    }

    const totalsPatch = input.items ? computeReturnTotals(input.items) : null
    const updated = await this.salesRepo.updateCustomerReturn(ctx.organizationId, id, {
      ...(input.warehouseId !== undefined ? { warehouseId: input.warehouseId } : {}),
      ...(warehouseNamePatch !== undefined ? { warehouseName: warehouseNamePatch } : {}),
      ...(input.reason !== undefined ? { reason: input.reason.trim() } : {}),
      ...(input.resolution !== undefined ? { resolution: input.resolution.trim() } : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(totalsPatch
        ? {
            subtotal: totalsPatch.subtotal,
            taxTotal: totalsPatch.taxTotal,
            totalRefund: totalsPatch.totalRefund,
            items: totalsPatch.lines,
          }
        : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...(input.creditNoteFolio !== undefined ? { creditNoteFolio: input.creditNoteFolio } : {}),
      ...ext,
    })

    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Devolución de cliente no encontrada.')
    await this.syncExternalMapping(ctx, 'customer_return', updated.id, ext)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Devolución de Cliente',
      entityId: updated.id,
      summary: `Devolución ${updated.folio} actualizada.`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return updated
  }

  async transitionCustomerReturn(
    ctx: TenantContext,
    id: string,
    input: {
      action?: 'transition' | 'request_approval' | 'approve' | 'reject_approval'
      targetStatus?: CustomerReturnStatus
      note?: string
      creditNoteFolio?: string
    }
  ): Promise<CustomerReturnEntity> {
    const existing = await this.getCustomerReturn(ctx, id)
    const workflow = await this.adminRepo.findReturnWorkflowByKind(ctx.organizationId, 'customer')
    if (!workflow) {
      throw new AppError(500, 'INTERNAL_ERROR', 'No se encontró configuración de flujo de devoluciones para clientes.')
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
      if (targetStatus === 'Nota de crédito emitida') {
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
          const cnPrefix = resolveFolioPrefix('NC', scheme)
          creditNoteFolio = `${cnPrefix}-${existing.folio.replace(/^(DEV-CLI|CR-CUS)-?/, '')}`
        }
      }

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

      const updated = await this.salesRepo.updateCustomerReturn(ctx.organizationId, id, {
        status: targetStatus,
        approvalStatus: 'approved',
        pendingTargetStatus: null,
        creditNoteFolio,
        inventoryApplied: existing.inventoryApplied || targetStatus === 'Recibida en almacén' || targetStatus === 'Nota de crédito emitida',
        financeApplied: existing.financeApplied || targetStatus === 'Nota de crédito emitida',
        notes: input.note?.trim() ? input.note.trim() : existing.notes,
        workflowHistory: nextHistory,
      })
      if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Devolución de cliente no encontrada.')

      await this.auditRepo.append({
        organizationId: ctx.organizationId,
        category: 'sales',
        operation: 'update',
        actorName: ctx.actorName,
        entityType: 'Devolución de Cliente',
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

      const updated = await this.salesRepo.updateCustomerReturn(ctx.organizationId, id, {
        approvalStatus: 'rejected',
        pendingTargetStatus: null,
        notes: input.note.trim(),
        workflowHistory: nextHistory,
      })
      if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Devolución de cliente no encontrada.')

      await this.auditRepo.append({
        organizationId: ctx.organizationId,
        category: 'sales',
        operation: 'update',
        actorName: ctx.actorName,
        entityType: 'Devolución de Cliente',
        entityId: updated.id,
        summary: `Solicitud de aprobación rechazada para devolución ${updated.folio}.`,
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

    const needsApproval =
      action === 'request_approval' ||
      (targetStep.requiresApproval && existing.totalRefund >= targetStep.approvalThresholdAmount)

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

      const updated = await this.salesRepo.updateCustomerReturn(ctx.organizationId, id, {
        approvalStatus: 'pending',
        pendingTargetStatus: input.targetStatus,
        notes: input.note?.trim() ? input.note.trim() : existing.notes,
        workflowHistory: nextHistory,
      })
      if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Devolución de cliente no encontrada.')

      await this.auditRepo.append({
        organizationId: ctx.organizationId,
        category: 'sales',
        operation: 'update',
        actorName: ctx.actorName,
        entityType: 'Devolución de Cliente',
        entityId: updated.id,
        summary: `Solicitada aprobación (${targetStep.approverRole}) para mover devolución ${updated.folio} a '${input.targetStatus}'.`,
      })

      return updated
    }

    let creditNoteFolio = existing.creditNoteFolio
    if (input.targetStatus === 'Nota de crédito emitida') {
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
        const cnPrefix = resolveFolioPrefix('NC', scheme)
        creditNoteFolio = `${cnPrefix}-${existing.folio.replace(/^(DEV-CLI|CR-CUS)-?/, '')}`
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

    const updated = await this.salesRepo.updateCustomerReturn(ctx.organizationId, id, {
      status: input.targetStatus,
      approvalStatus: needsApproval ? 'approved' : 'not_required',
      pendingTargetStatus: null,
      creditNoteFolio,
      inventoryApplied:
        existing.inventoryApplied ||
        input.targetStatus === 'Recibida en almacén' ||
        input.targetStatus === 'Nota de crédito emitida',
      financeApplied: existing.financeApplied || input.targetStatus === 'Nota de crédito emitida',
      notes: input.note?.trim() ? input.note.trim() : existing.notes,
      workflowHistory: nextHistory,
    })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Devolución de cliente no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Devolución de Cliente',
      entityId: updated.id,
      summary: `Devolución ${updated.folio} avanzó de '${existing.status}' a '${input.targetStatus}'.`,
    })

    return updated
  }

  async deleteCustomerReturn(ctx: TenantContext, id: string) {
    const existing = await this.getCustomerReturn(ctx, id)
    const workflow = await this.adminRepo.findReturnWorkflowByKind(ctx.organizationId, 'customer')
    if (
      workflow?.preventDeleteAfterSettlement &&
      (existing.status === 'Nota de crédito emitida' || existing.financeApplied || existing.inventoryApplied)
    ) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'El flujo configurado impide eliminar devoluciones liquidadas o con inventario/finanzas aplicados.'
      )
    }

    const deleted = await this.salesRepo.softDeleteCustomerReturn(ctx.organizationId, id)
    if (!deleted) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Devolución de cliente no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'sales',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Devolución de Cliente',
      entityId: id,
      summary: `Devolución ${existing.folio} eliminada.`,
    })
  }
}
