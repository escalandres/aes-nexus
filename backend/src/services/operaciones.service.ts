import crypto from 'node:crypto'
import type {
  InventoryTransferItemEntity,
  InventoryTransferStatus,
  ShipmentStatus,
  StockMovementType,
} from '../db/storage.ts'
import { AppError } from '../errors/AppError.ts'
import { AuditRepository } from '../repositories/audit.repository.ts'
import { ExternalMappingsRepository } from '../repositories/externalMappings.repository.ts'
import { OperacionesRepository } from '../repositories/operaciones.repository.ts'
import type {
  IntegrableEntityType,
  PaginationQuery,
  TenantContext,
  TenantScopedEntity,
} from '../types/common.ts'
import { CompraService, type CreateReceptionInput } from './compra.service.ts'
import { resolveExternalFields } from './integrations.service.ts'
import { notificacionesService } from './notificaciones.service.ts'

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

export interface CreateWarehouseInput {
  code: string
  name: string
  locationId?: string | null
  locationType?: string | null
  city?: string | null
  state?: string | null
  address?: string | null
  capacityPercentage?: number
  isDefault?: boolean
  active?: boolean
  manager?: string | null
  status?: 'Activo' | 'Inactivo'
  externalId?: string | null
  externalSource?: string | null
}

export type UpdateWarehouseInput = Partial<CreateWarehouseInput>

export interface CreateInventoryItemInput {
  productId: string
  sku?: string
  productName?: string | null
  category?: string | null
  warehouseId: string
  warehouseName?: string | null
  stockQuantity?: number
  reservedQuantity?: number
  inTransitQuantity?: number
  minStock?: number
  thresholdSource?: string
  unitCost?: number
  unitOfMeasure?: string
  locationBin?: string | null
  initialMovementReason?: string
  externalId?: string | null
  externalSource?: string | null
}

export type UpdateInventoryItemInput = Partial<Omit<CreateInventoryItemInput, 'productId' | 'warehouseId'>>

export interface AdjustInventoryStockInput {
  type: 'Ajuste positivo' | 'Ajuste negativo' | 'Ajuste'
  quantity: number
  deltaQuantity?: number
  reason: string
  referenceDoc?: string | null
}

export interface UpdateInventoryThresholdInput {
  minStock: number
  thresholdSource?: string
}

export interface CreateStockMovementInput {
  folio?: string
  movementDate?: string
  productId: string
  sku?: string | null
  productName?: string | null
  warehouseId: string
  targetWarehouseId?: string | null
  movementType: StockMovementType
  quantity: number
  referenceDoc?: string | null
  reason?: string | null
  notes?: string | null
  applyInventory?: boolean
  externalId?: string | null
  externalSource?: string | null
}

export interface CreateTransferItemInput {
  inventoryItemId?: string | null
  productId: string
  sku?: string
  name?: string
  unitOfMeasure?: string
  quantity: number
  unitCost?: number
  sourceBin?: string | null
  targetBin?: string | null
}

export interface CreateInventoryTransferInput {
  folio?: string
  transferDate?: string
  expectedArrival?: string | null
  fromWarehouseId: string
  toWarehouseId: string
  mode?: 'immediate' | 'in_transit'
  transferMode?: string
  carrierOrMethod?: string
  responsibleUser?: string
  items: CreateTransferItemInput[]
  notes?: string | null
  externalId?: string | null
  externalSource?: string | null
}

export interface CreateShipmentInput {
  folio?: string
  orderId?: string | null
  orderFolio?: string | null
  clientId?: string | null
  clientCompany?: string | null
  clientName?: string | null
  warehouseId?: string | null
  warehouseName?: string | null
  carrier: string
  trackingNumber?: string | null
  status?: ShipmentStatus
  shippingDate?: string
  estimatedDelivery?: string | null
  actualDeliveryDate?: string | null
  address?: string | null
  packages?: number
  notes?: string | null
  externalId?: string | null
  externalSource?: string | null
}

export type UpdateShipmentInput = Partial<CreateShipmentInput>

export interface UpdateShipmentStatusInput {
  status: ShipmentStatus
  trackingNumber?: string | null
  actualDeliveryDate?: string | null
  note?: string | null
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

export class OperacionesService {
  private readonly opsRepo = new OperacionesRepository()
  private readonly mappingsRepo = new ExternalMappingsRepository()
  private readonly auditRepo = new AuditRepository()
  private readonly compraService = new CompraService()

  // =========================================================================
  // RESUMEN DE OPERACIONES
  // =========================================================================

  async getSummary(ctx: TenantContext) {
    return this.opsRepo.getSummary(ctx.organizationId)
  }

  // =========================================================================
  // ALMACENES
  // =========================================================================

  async listWarehouses(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string }
  ) {
    return this.opsRepo.listWarehouses(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getWarehouse(ctx: TenantContext, id: string) {
    const wh = await this.opsRepo.findWarehouseById(ctx.organizationId, id)
    if (!wh) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Almacén no encontrado.')
    }
    return wh
  }

  async getWarehouseByExternal(ctx: TenantContext, externalSource: string, externalId: string) {
    const wh = await this.opsRepo.findWarehouseByExternal(ctx.organizationId, externalSource, externalId)
    if (!wh) {
      throw new AppError(
        404,
        'RESOURCE_NOT_FOUND',
        `No existe almacén vinculado a ${externalSource}:${externalId}.`
      )
    }
    return wh
  }

  async createWarehouse(ctx: TenantContext, input: CreateWarehouseInput) {
    const normCode = input.code.trim().toUpperCase()
    const codeCollision = await this.opsRepo.findWarehouseByCode(ctx.organizationId, normCode)
    if (codeCollision) {
      throw new AppError(409, 'DUPLICATE_FOLIO', `Ya existe un almacén con el código '${normCode}'.`)
    }

    let locationType = input.locationType?.trim() || null
    let city = input.city?.trim() || null
    let state = input.state?.trim() || null
    if (input.locationId) {
      const location = await this.opsRepo.findLocationById(ctx.organizationId, input.locationId)
      if (!location) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'La ubicación especificada no existe en la organización.')
      }
      locationType = locationType || location.type
      city = city || location.city
      state = state || location.state
    }

    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const extCollision = await this.opsRepo.findWarehouseByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (extCollision) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe un almacén vinculado a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const resolvedActive =
      input.status !== undefined ? input.status === 'Activo' : (input.active ?? true)
    const resolvedStatus: 'Activo' | 'Inactivo' = resolvedActive ? 'Activo' : 'Inactivo'

    const created = await this.opsRepo.createWarehouse(ctx.organizationId, {
      code: normCode,
      name: input.name.trim(),
      locationId: input.locationId ?? null,
      locationType: locationType || 'Almacén',
      city,
      state,
      address: input.address?.trim() || null,
      capacityPercentage: input.capacityPercentage ?? 0,
      isDefault: input.isDefault ?? false,
      active: resolvedActive,
      manager: input.manager?.trim() || null,
      status: resolvedStatus,
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Almacén',
      entityId: created.id,
      summary: `Alta de almacén ${created.code} (${created.name}).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateWarehouse(ctx: TenantContext, id: string, input: UpdateWarehouseInput) {
    const existing = await this.getWarehouse(ctx, id)

    if (input.code !== undefined) {
      const normCode = input.code.trim().toUpperCase()
      const collision = await this.opsRepo.findWarehouseByCode(ctx.organizationId, normCode)
      if (collision && collision.id !== id) {
        throw new AppError(409, 'DUPLICATE_FOLIO', `El código '${normCode}' pertenece a otro almacén.`)
      }
    }

    let locationType = input.locationType !== undefined ? input.locationType?.trim() || null : existing.locationType
    let city = input.city !== undefined ? input.city?.trim() || null : existing.city
    let state = input.state !== undefined ? input.state?.trim() || null : existing.state

    if (input.locationId) {
      const location = await this.opsRepo.findLocationById(ctx.organizationId, input.locationId)
      if (!location) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'La ubicación especificada no existe en la organización.')
      }
      if (input.locationType === undefined) locationType = location.type
      if (input.city === undefined) city = location.city
      if (input.state === undefined) state = location.state
    }

    const extPatch = await normalizeExternalForUpdate(
      ctx,
      'warehouse',
      id,
      input,
      existing,
      (orgId, src, extId) => this.opsRepo.findWarehouseByExternal(orgId, src, extId),
      this.mappingsRepo
    )

    let activePatch: boolean | undefined
    let statusPatch: 'Activo' | 'Inactivo' | undefined
    if (input.status !== undefined) {
      statusPatch = input.status
      activePatch = input.status === 'Activo'
    } else if (input.active !== undefined) {
      activePatch = input.active
      statusPatch = input.active ? 'Activo' : 'Inactivo'
    }

    const updated = await this.opsRepo.updateWarehouse(ctx.organizationId, id, {
      ...(input.code !== undefined ? { code: input.code.trim().toUpperCase() } : {}),
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.locationId !== undefined ? { locationId: input.locationId } : {}),
      ...(input.locationType !== undefined || input.locationId !== undefined ? { locationType } : {}),
      ...(input.city !== undefined || input.locationId !== undefined ? { city } : {}),
      ...(input.state !== undefined || input.locationId !== undefined ? { state } : {}),
      ...(input.address !== undefined ? { address: input.address?.trim() || null } : {}),
      ...(input.capacityPercentage !== undefined
        ? { capacityPercentage: input.capacityPercentage }
        : {}),
      ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
      ...(activePatch !== undefined ? { active: activePatch } : {}),
      ...(statusPatch !== undefined ? { status: statusPatch } : {}),
      ...(input.manager !== undefined ? { manager: input.manager?.trim() || null } : {}),
      ...extPatch,
    })

    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Almacén no encontrado.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Almacén',
      entityId: id,
      summary: `Actualización de almacén ${updated.code} (${updated.name}).`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    return updated
  }

  async deleteWarehouse(ctx: TenantContext, id: string) {
    const existing = await this.getWarehouse(ctx, id)
    const inv = await this.opsRepo.listInventory(
      ctx.organizationId,
      { page: 1, pageSize: 200, search: '', sortBy: 'updatedAt', sortDir: 'desc', includeDeleted: false },
      ctx.requestId,
      { warehouseId: id }
    )
    const hasActiveStock = inv.data.some(
      (item) => item.stockQuantity > 0 || item.reservedQuantity > 0 || item.inTransitQuantity > 0
    )
    if (hasActiveStock) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `No se puede desactivar el almacén ${existing.code} porque aún tiene existencias, reservas o unidades en tránsito.`
      )
    }

    await this.opsRepo.softDeleteWarehouse(ctx.organizationId, id)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Almacén',
      entityId: id,
      summary: `Baja lógica de almacén ${existing.code} (${existing.name}).`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }

  // =========================================================================
  // INVENTARIO
  // =========================================================================

  async listInventory(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { warehouseId?: string; lowStockOnly?: boolean; category?: string }
  ) {
    return this.opsRepo.listInventory(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getInventoryItem(ctx: TenantContext, id: string) {
    const item = await this.opsRepo.findInventoryById(ctx.organizationId, id)
    if (!item) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Registro de inventario no encontrado.')
    }
    return item
  }

  async getInventoryByExternal(ctx: TenantContext, externalSource: string, externalId: string) {
    const item = await this.opsRepo.findInventoryByExternal(ctx.organizationId, externalSource, externalId)
    if (!item) {
      throw new AppError(
        404,
        'RESOURCE_NOT_FOUND',
        `No existe registro de inventario vinculado a ${externalSource}:${externalId}.`
      )
    }
    return item
  }

  async createInventoryItem(ctx: TenantContext, input: CreateInventoryItemInput) {
    const product = await this.opsRepo.findCatalogProductById(ctx.organizationId, input.productId)
    if (!product) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El producto especificado no existe en el catálogo.')
    }

    const warehouse = await this.opsRepo.findWarehouseById(ctx.organizationId, input.warehouseId)
    if (!warehouse) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El almacén especificado no existe en la organización.')
    }

    const existingPair = await this.opsRepo.findInventoryByProductAndWarehouse(
      ctx.organizationId,
      product.id,
      warehouse.id
    )
    if (existingPair) {
      throw new AppError(
        409,
        'DUPLICATE_FOLIO',
        `El SKU ${product.sku} ya está dado de alta en el almacén '${warehouse.name}'.`
      )
    }

    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const extCollision = await this.opsRepo.findInventoryByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (extCollision) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe inventario vinculado a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const stockQuantity = input.stockQuantity ?? 0
    const reservedQuantity = input.reservedQuantity ?? 0
    if (reservedQuantity > stockQuantity) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'La cantidad reservada no puede superar la existencia física inicial.'
      )
    }

    const created = await this.opsRepo.createInventoryItem(ctx.organizationId, {
      productId: product.id,
      sku: input.sku?.trim() || product.sku,
      productName: input.productName?.trim() || product.name,
      category: input.category?.trim() || product.category,
      warehouseId: warehouse.id,
      warehouseName: input.warehouseName?.trim() || warehouse.name,
      stockQuantity,
      reservedQuantity,
      inTransitQuantity: input.inTransitQuantity ?? 0,
      minStock: input.minStock ?? 5,
      thresholdSource: input.thresholdSource?.trim() || 'sku',
      unitCost: input.unitCost ?? product.costPrice,
      unitOfMeasure: input.unitOfMeasure?.trim() || product.unit || 'Pza',
      locationBin: input.locationBin?.trim() || null,
      actorName: ctx.actorName,
      initialMovementReason: input.initialMovementReason,
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Inventario',
      entityId: created.id,
      summary: `Alta de inventario ${created.sku} en '${created.warehouseName || warehouse.name}' (stock: ${created.stockQuantity}).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateInventoryItem(ctx: TenantContext, id: string, input: UpdateInventoryItemInput) {
    const existing = await this.getInventoryItem(ctx, id)

    const nextStock = input.stockQuantity ?? existing.stockQuantity
    const nextReserved = input.reservedQuantity ?? existing.reservedQuantity
    if (nextReserved > nextStock) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'La cantidad reservada no puede superar la existencia física.'
      )
    }

    const extPatch = await normalizeExternalForUpdate(
      ctx,
      'inventory_item',
      id,
      input,
      existing,
      (orgId, src, extId) => this.opsRepo.findInventoryByExternal(orgId, src, extId),
      this.mappingsRepo
    )

    const updated = await this.opsRepo.updateInventoryItem(ctx.organizationId, id, {
      ...(input.sku !== undefined ? { sku: input.sku.trim() } : {}),
      ...(input.productName !== undefined ? { productName: input.productName?.trim() || null } : {}),
      ...(input.category !== undefined ? { category: input.category?.trim() || null } : {}),
      ...(input.warehouseName !== undefined ? { warehouseName: input.warehouseName?.trim() || null } : {}),
      ...(input.stockQuantity !== undefined ? { stockQuantity: input.stockQuantity } : {}),
      ...(input.reservedQuantity !== undefined ? { reservedQuantity: input.reservedQuantity } : {}),
      ...(input.inTransitQuantity !== undefined ? { inTransitQuantity: input.inTransitQuantity } : {}),
      ...(input.minStock !== undefined ? { minStock: input.minStock } : {}),
      ...(input.thresholdSource !== undefined ? { thresholdSource: input.thresholdSource.trim() } : {}),
      ...(input.unitCost !== undefined ? { unitCost: input.unitCost } : {}),
      ...(input.unitOfMeasure !== undefined ? { unitOfMeasure: input.unitOfMeasure.trim() } : {}),
      ...(input.locationBin !== undefined ? { locationBin: input.locationBin?.trim() || null } : {}),
      ...extPatch,
    })

    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Registro de inventario no encontrado.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Inventario',
      entityId: id,
      summary: `Actualización de inventario ${updated.sku} (stock: ${updated.stockQuantity}).`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    if (updated.stockQuantity <= updated.minStock) {
      void notificacionesService.notifyLowStockBreach(ctx.organizationId, {
        sku: updated.sku,
        name: updated.productName || updated.sku,
        stock: updated.stockQuantity,
        minStock: updated.minStock,
        unitOfMeasure: updated.unitOfMeasure || 'Pza',
        warehouseName: updated.warehouseName || undefined,
      })
    }

    return updated
  }

  async adjustStock(ctx: TenantContext, id: string, input: AdjustInventoryStockInput) {
    const existing = await this.getInventoryItem(ctx, id)

    let deltaQuantity = 0
    let movementType: StockMovementType = 'Ajuste'
    if (input.type === 'Ajuste positivo') {
      deltaQuantity = Math.abs(input.quantity)
      movementType = 'Entrada'
    } else if (input.type === 'Ajuste negativo') {
      deltaQuantity = -Math.abs(input.quantity)
      movementType = 'Salida'
    } else {
      deltaQuantity = input.deltaQuantity !== undefined ? input.deltaQuantity : input.quantity
      movementType = 'Ajuste'
    }

    if (deltaQuantity === 0) {
      throw new AppError(422, 'VALIDATION_ERROR', 'El ajuste debe modificar al menos una unidad.')
    }

    const resultingStock = round2(existing.stockQuantity + deltaQuantity)
    if (resultingStock < 0) {
      throw new AppError(
        409,
        'INSUFFICIENT_STOCK',
        `Existencia insuficiente para ${existing.sku}. Stock actual: ${existing.stockQuantity}, ajuste solicitado: ${deltaQuantity}.`
      )
    }
    if (resultingStock < existing.reservedQuantity) {
      throw new AppError(
        409,
        'INSUFFICIENT_STOCK',
        `El stock resultante (${resultingStock}) no puede ser menor que las unidades reservadas (${existing.reservedQuantity}) para ${existing.sku}.`
      )
    }

    const adjusted = await this.opsRepo.adjustInventoryStock(ctx.organizationId, id, {
      deltaQuantity,
      movementType,
      reason: input.reason.trim(),
      referenceDoc: input.referenceDoc?.trim() || 'AJUSTE-INV',
      actorName: ctx.actorName,
    })

    if (!adjusted) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Registro de inventario no encontrado.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Inventario',
      entityId: id,
      summary: `Ajuste ${deltaQuantity > 0 ? `+${deltaQuantity}` : deltaQuantity} para ${existing.sku} (${adjusted.movement.folio}): ${input.reason.trim()}.`,
    })

    if (adjusted.item.stockQuantity <= adjusted.item.minStock) {
      void notificacionesService.notifyLowStockBreach(ctx.organizationId, {
        sku: adjusted.item.sku,
        name: adjusted.item.productName || adjusted.item.sku,
        stock: adjusted.item.stockQuantity,
        minStock: adjusted.item.minStock,
        unitOfMeasure: adjusted.item.unitOfMeasure || 'Pza',
        warehouseName: adjusted.item.warehouseName || undefined,
      })
    }

    return adjusted
  }

  async updateThreshold(ctx: TenantContext, id: string, input: UpdateInventoryThresholdInput) {
    const existing = await this.getInventoryItem(ctx, id)
    const updated = await this.opsRepo.updateInventoryItem(ctx.organizationId, id, {
      minStock: input.minStock,
      thresholdSource: input.thresholdSource?.trim() || 'sku',
    })
    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Registro de inventario no encontrado.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Inventario',
      entityId: id,
      summary: `Actualización de mínimo de stock para ${existing.sku} de ${existing.minStock} a ${input.minStock}.`,
    })

    if (updated.stockQuantity <= updated.minStock) {
      void notificacionesService.notifyLowStockBreach(ctx.organizationId, {
        sku: updated.sku,
        name: updated.productName || updated.sku,
        stock: updated.stockQuantity,
        minStock: updated.minStock,
        unitOfMeasure: updated.unitOfMeasure || 'Pza',
        warehouseName: updated.warehouseName || undefined,
      })
    }

    return updated
  }

  async deleteInventoryItem(ctx: TenantContext, id: string) {
    const existing = await this.getInventoryItem(ctx, id)
    if (existing.stockQuantity > 0 || existing.reservedQuantity > 0 || existing.inTransitQuantity > 0) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `No se puede eliminar el registro ${existing.sku} mientras mantenga stock, reservas o unidades en tránsito.`
      )
    }

    await this.opsRepo.softDeleteInventoryItem(ctx.organizationId, id)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Inventario',
      entityId: id,
      summary: `Baja lógica de inventario ${existing.sku}.`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }

  // =========================================================================
  // KARDEX / MOVIMIENTOS DE INVENTARIO
  // =========================================================================

  async listMovements(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { movementType?: string; warehouseId?: string; productId?: string }
  ) {
    return this.opsRepo.listMovements(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getMovement(ctx: TenantContext, id: string) {
    const mov = await this.opsRepo.findMovementById(ctx.organizationId, id)
    if (!mov) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Movimiento de inventario no encontrado.')
    }
    return mov
  }

  async getMovementByExternal(ctx: TenantContext, externalSource: string, externalId: string) {
    const mov = await this.opsRepo.findMovementByExternal(ctx.organizationId, externalSource, externalId)
    if (!mov) {
      throw new AppError(
        404,
        'RESOURCE_NOT_FOUND',
        `No existe movimiento vinculado a ${externalSource}:${externalId}.`
      )
    }
    return mov
  }

  async createMovement(ctx: TenantContext, input: CreateStockMovementInput) {
    const product = await this.opsRepo.findCatalogProductById(ctx.organizationId, input.productId)
    if (!product) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El producto especificado no existe en el catálogo.')
    }

    const sourceWh = await this.opsRepo.findWarehouseById(ctx.organizationId, input.warehouseId)
    if (!sourceWh) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El almacén origen especificado no existe en la organización.')
    }

    let targetWhName: string | null = null
    if (input.movementType === 'Transferencia') {
      if (!input.targetWarehouseId) {
        throw new AppError(
          422,
          'VALIDATION_ERROR',
          'Los movimientos de transferencia requieren targetWarehouseId.'
        )
      }
      if (input.targetWarehouseId === input.warehouseId) {
        throw new AppError(
          422,
          'VALIDATION_ERROR',
          'El almacén destino no puede ser igual al almacén origen.'
        )
      }
    }

    if (input.targetWarehouseId) {
      const targetWh = await this.opsRepo.findWarehouseById(ctx.organizationId, input.targetWarehouseId)
      if (!targetWh) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El almacén destino especificado no existe en la organización.')
      }
      targetWhName = targetWh.name
    }

    if (input.applyInventory && input.movementType === 'Salida') {
      const inv = await this.opsRepo.findInventoryByProductAndWarehouse(
        ctx.organizationId,
        product.id,
        sourceWh.id
      )
      const available = inv ? inv.stockQuantity - inv.reservedQuantity : 0
      if (available < Math.abs(input.quantity)) {
        throw new AppError(
          409,
          'INSUFFICIENT_STOCK',
          `Stock disponible insuficiente para ${product.sku} en '${sourceWh.name}'. Disponible: ${available}, solicitado: ${Math.abs(input.quantity)}.`
        )
      }
    }

    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const extCollision = await this.opsRepo.findMovementByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (extCollision) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe un movimiento vinculado a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const created = await this.opsRepo.createMovement(ctx.organizationId, {
      ...(input.folio ? { folio: input.folio } : {}),
      movementDate: input.movementDate || new Date().toISOString(),
      productId: product.id,
      sku: input.sku?.trim() || product.sku,
      productName: input.productName?.trim() || product.name,
      warehouseId: sourceWh.id,
      sourceWarehouseName: sourceWh.name,
      targetWarehouseId: input.targetWarehouseId ?? null,
      targetWarehouseName: targetWhName,
      movementType: input.movementType,
      quantity: input.quantity,
      referenceDoc: input.referenceDoc?.trim() || null,
      reason: input.reason?.trim() || null,
      notes: input.notes?.trim() || null,
      actorName: ctx.actorName,
      applyInventory: input.applyInventory ?? false,
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Movimiento de Stock',
      entityId: created.id,
      summary: `Registro de movimiento ${created.folio} (${created.movementType}) para ${created.sku || product.sku} por ${created.quantity} unidades.`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    if (input.applyInventory) {
      const updatedInv = await this.opsRepo.findInventoryByProductAndWarehouse(
        ctx.organizationId,
        product.id,
        sourceWh.id
      )
      if (updatedInv && updatedInv.stockQuantity <= updatedInv.minStock) {
        void notificacionesService.notifyLowStockBreach(ctx.organizationId, {
          sku: updatedInv.sku,
          name: updatedInv.productName || product.name,
          stock: updatedInv.stockQuantity,
          minStock: updatedInv.minStock,
          unitOfMeasure: updatedInv.unitOfMeasure || 'Pza',
          warehouseName: updatedInv.warehouseName || sourceWh.name,
        })
      }
    }

    return created
  }

  // =========================================================================
  // TRASLADOS ENTRE ALMACENES
  // =========================================================================

  async listTransfers(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; fromWarehouseId?: string; toWarehouseId?: string }
  ) {
    return this.opsRepo.listTransfers(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getTransfer(ctx: TenantContext, id: string) {
    const trf = await this.opsRepo.findTransferById(ctx.organizationId, id)
    if (!trf) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Traslado de inventario no encontrado.')
    }
    return trf
  }

  async getTransferByExternal(ctx: TenantContext, externalSource: string, externalId: string) {
    const trf = await this.opsRepo.findTransferByExternal(ctx.organizationId, externalSource, externalId)
    if (!trf) {
      throw new AppError(
        404,
        'RESOURCE_NOT_FOUND',
        `No existe traslado vinculado a ${externalSource}:${externalId}.`
      )
    }
    return trf
  }

  async createTransfer(ctx: TenantContext, input: CreateInventoryTransferInput) {
    if (input.fromWarehouseId === input.toWarehouseId) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'El almacén de destino debe ser distinto al almacén de origen.'
      )
    }

    const fromWh = await this.opsRepo.findWarehouseById(ctx.organizationId, input.fromWarehouseId)
    if (!fromWh) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El almacén origen no existe en la organización.')
    }

    const toWh = await this.opsRepo.findWarehouseById(ctx.organizationId, input.toWarehouseId)
    if (!toWh) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El almacén destino no existe en la organización.')
    }

    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const extCollision = await this.opsRepo.findTransferByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (extCollision) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe un traslado vinculado a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const normalizedItems: InventoryTransferItemEntity[] = []
    const qtyByProduct = new Map<string, number>()

    for (const raw of input.items) {
      const product = await this.opsRepo.findCatalogProductById(ctx.organizationId, raw.productId)
      if (!product) {
        throw new AppError(
          404,
          'RESOURCE_NOT_FOUND',
          `Producto ${raw.productId} no encontrado en el catálogo de la organización.`
        )
      }
      const srcInv = await this.opsRepo.findInventoryByProductAndWarehouse(
        ctx.organizationId,
        product.id,
        fromWh.id
      )

      const accQty = (qtyByProduct.get(product.id) ?? 0) + raw.quantity
      qtyByProduct.set(product.id, accQty)

      const available = srcInv ? srcInv.stockQuantity - srcInv.reservedQuantity : 0
      if (available < accQty) {
        throw new AppError(
          409,
          'INSUFFICIENT_STOCK',
          `Existencia disponible insuficiente para ${product.sku} en '${fromWh.name}'. Disponible: ${available}, solicitado: ${accQty}.`
        )
      }

      normalizedItems.push({
        id: crypto.randomUUID(),
        inventoryItemId: raw.inventoryItemId ?? srcInv?.id ?? null,
        productId: product.id,
        sku: raw.sku?.trim() || product.sku,
        name: raw.name?.trim() || product.name,
        unitOfMeasure: raw.unitOfMeasure?.trim() || srcInv?.unitOfMeasure || product.unit || 'Pza',
        quantity: raw.quantity,
        unitCost: raw.unitCost ?? srcInv?.unitCost ?? product.costPrice,
        sourceBin: raw.sourceBin ?? srcInv?.locationBin ?? null,
        targetBin: raw.targetBin ?? null,
      })
    }

    const immediate = input.mode === 'immediate' || input.transferMode === 'Inmediato'
    const status: InventoryTransferStatus = immediate ? 'Completado' : 'En tránsito'
    const transferDate = input.transferDate || new Date().toISOString().slice(0, 10)
    const totalUnits = normalizedItems.reduce((acc, item) => acc + item.quantity, 0)
    const totalValue = round2(
      normalizedItems.reduce((acc, item) => acc + item.quantity * item.unitCost, 0)
    )

    const created = await this.opsRepo.createTransferWithStockSync(ctx.organizationId, {
      ...(input.folio ? { folio: input.folio } : {}),
      transferDate,
      expectedArrival: input.expectedArrival ?? null,
      completedDate: immediate ? transferDate : null,
      fromWarehouseId: fromWh.id,
      sourceWarehouseName: fromWh.name,
      toWarehouseId: toWh.id,
      targetWarehouseName: toWh.name,
      status,
      transferMode: input.transferMode?.trim() || (immediate ? 'Inmediato' : 'En tránsito'),
      carrierOrMethod: input.carrierOrMethod?.trim() || 'Transporte Interno',
      responsibleUser: input.responsibleUser?.trim() || ctx.actorName,
      totalUnits,
      totalValue,
      items: normalizedItems,
      notes: input.notes?.trim() || null,
      immediate,
      actorName: ctx.actorName,
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Traslado de Inventario',
      entityId: created.id,
      summary: `Traslado ${created.folio} de '${fromWh.name}' a '${toWh.name}' (${created.status}, ${totalUnits} uds).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async completeTransfer(ctx: TenantContext, id: string, note?: string) {
    const existing = await this.getTransfer(ctx, id)
    if (existing.status !== 'En tránsito' && existing.status !== 'Solicitado') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Solo se pueden confirmar recepciones de traslados en tránsito o solicitados (estado actual: '${existing.status}').`
      )
    }

    const updated = await this.opsRepo.completeTransferWithStockSync(ctx.organizationId, id, note)
    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Traslado de inventario no encontrado.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Traslado de Inventario',
      entityId: id,
      summary: `Recepción confirmada de traslado ${updated.folio} en '${updated.targetWarehouseName || 'almacén destino'}'.`,
    })

    return updated
  }

  async cancelTransfer(ctx: TenantContext, id: string, note?: string) {
    const existing = await this.getTransfer(ctx, id)
    if (existing.status === 'Completado' || existing.status === 'Cancelado') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `No se puede cancelar un traslado en estado '${existing.status}'.`
      )
    }

    const updated = await this.opsRepo.cancelTransferWithStockRollback(ctx.organizationId, id, note)
    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Traslado de inventario no encontrado.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Traslado de Inventario',
      entityId: id,
      summary: `Cancelación de traslado ${updated.folio} con retorno de stock a '${updated.sourceWarehouseName || 'almacén origen'}'.`,
    })

    return updated
  }

  async deleteTransfer(ctx: TenantContext, id: string) {
    const existing = await this.getTransfer(ctx, id)
    if (existing.status === 'En tránsito') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'Debe completar o cancelar el traslado en tránsito antes de eliminarlo.'
      )
    }

    await this.opsRepo.softDeleteTransfer(ctx.organizationId, id)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Traslado de Inventario',
      entityId: id,
      summary: `Baja lógica de traslado ${existing.folio}.`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }

  // =========================================================================
  // COMPRAS EN OPERACIONES (DELEGADO A COMPRA SERVICE COMO ÚNICA FUENTE)
  // =========================================================================

  async listPurchaseOrders(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; supplierId?: string; warehouseId?: string }
  ) {
    return this.compraService.listCompras(ctx, query, filters)
  }

  async getPurchaseOrder(ctx: TenantContext, id: string) {
    return this.compraService.getCompra(ctx, id)
  }

  async receivePurchaseOrder(
    ctx: TenantContext,
    purchaseOrderId: string,
    input: Omit<CreateReceptionInput, 'purchaseOrderId'>
  ) {
    return this.compraService.createReception(ctx, {
      ...input,
      purchaseOrderId,
    })
  }

  // =========================================================================
  // ENTREGAS / EMBARQUES
  // =========================================================================

  async listShipments(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; orderId?: string; warehouseId?: string }
  ) {
    return this.opsRepo.listShipments(ctx.organizationId, query, ctx.requestId, filters)
  }

  async getShipment(ctx: TenantContext, id: string) {
    const shipment = await this.opsRepo.findShipmentById(ctx.organizationId, id)
    if (!shipment) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Entrega / embarque no encontrado.')
    }
    return shipment
  }

  async getShipmentByExternal(ctx: TenantContext, externalSource: string, externalId: string) {
    const shipment = await this.opsRepo.findShipmentByExternal(ctx.organizationId, externalSource, externalId)
    if (!shipment) {
      throw new AppError(
        404,
        'RESOURCE_NOT_FOUND',
        `No existe embarque vinculado a ${externalSource}:${externalId}.`
      )
    }
    return shipment
  }

  async createShipment(ctx: TenantContext, input: CreateShipmentInput) {
    let orderFolio = input.orderFolio?.trim() || null
    let clientId = input.clientId ?? null
    let clientName = input.clientName?.trim() || null
    if (input.orderId) {
      const order = await this.opsRepo.findSalesOrderById(ctx.organizationId, input.orderId)
      if (!order) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El pedido de venta especificado no existe en la organización.')
      }
      orderFolio = orderFolio || order.folio
      clientId = clientId ?? order.clientId
      clientName = clientName || order.clientName
    }

    let clientCompany = input.clientCompany?.trim() || null
    if (clientId) {
      const client = await this.opsRepo.findClientById(ctx.organizationId, clientId)
      if (!client) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El cliente especificado no existe en la organización.')
      }
      clientCompany = clientCompany || client.company
      clientName = clientName || client.name
    }

    let warehouseName = input.warehouseName?.trim() || null
    if (input.warehouseId) {
      const wh = await this.opsRepo.findWarehouseById(ctx.organizationId, input.warehouseId)
      if (!wh) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'El almacén especificado no existe en la organización.')
      }
      warehouseName = warehouseName || wh.name
    }

    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const extCollision = await this.opsRepo.findShipmentByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (extCollision) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe un embarque vinculado a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const status: ShipmentStatus = input.status || 'Preparando'
    const shippingDate = input.shippingDate || new Date().toISOString().slice(0, 10)
    const nowIso = new Date().toISOString()
    const shippedAt = status === 'En ruta' || status === 'Entregado' ? nowIso : null
    const deliveredAt = status === 'Entregado' ? nowIso : null
    const actualDeliveryDate =
      status === 'Entregado' ? input.actualDeliveryDate || shippingDate : input.actualDeliveryDate ?? null

    const created = await this.opsRepo.createShipment(ctx.organizationId, {
      ...(input.folio ? { folio: input.folio } : {}),
      orderId: input.orderId ?? null,
      orderFolio,
      clientId,
      clientCompany,
      clientName,
      warehouseId: input.warehouseId ?? null,
      warehouseName,
      carrier: input.carrier.trim(),
      trackingNumber: input.trackingNumber?.trim() || null,
      status,
      shippingDate,
      estimatedDelivery: input.estimatedDelivery ?? null,
      actualDeliveryDate,
      address: input.address?.trim() || null,
      packages: input.packages ?? 1,
      notes: input.notes?.trim() || null,
      shippedAt,
      deliveredAt,
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Entrega / Embarque',
      entityId: created.id,
      summary: `Programación de entrega ${created.folio} con paquetería '${created.carrier}' (${created.status}).`,
      externalId: ext.externalId,
      externalSource: ext.externalSource,
      externalSyncedAt: ext.externalSyncedAt,
    })

    return created
  }

  async updateShipment(ctx: TenantContext, id: string, input: UpdateShipmentInput) {
    const existing = await this.getShipment(ctx, id)

    let warehouseName = input.warehouseName !== undefined ? input.warehouseName?.trim() || null : existing.warehouseName
    if (input.warehouseId !== undefined) {
      if (input.warehouseId) {
        const wh = await this.opsRepo.findWarehouseById(ctx.organizationId, input.warehouseId)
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
      'shipment',
      id,
      input,
      existing,
      (orgId, src, extId) => this.opsRepo.findShipmentByExternal(orgId, src, extId),
      this.mappingsRepo
    )

    const nowIso = new Date().toISOString()
    const nextStatus = input.status ?? existing.status
    const shippedAtPatch =
      nextStatus === 'En ruta' && !existing.shippedAt
        ? nowIso
        : nextStatus === 'Entregado' && !existing.shippedAt
          ? nowIso
          : existing.shippedAt
    const deliveredAtPatch =
      nextStatus === 'Entregado' && !existing.deliveredAt ? nowIso : existing.deliveredAt
    const actualDeliveryPatch =
      nextStatus === 'Entregado'
        ? input.actualDeliveryDate || existing.actualDeliveryDate || nowIso.slice(0, 10)
        : input.actualDeliveryDate

    const updated = await this.opsRepo.updateShipment(ctx.organizationId, id, {
      ...(input.warehouseId !== undefined ? { warehouseId: input.warehouseId } : {}),
      ...(input.warehouseId !== undefined || input.warehouseName !== undefined ? { warehouseName } : {}),
      ...(input.carrier !== undefined ? { carrier: input.carrier.trim() } : {}),
      ...(input.trackingNumber !== undefined ? { trackingNumber: input.trackingNumber?.trim() || null } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.estimatedDelivery !== undefined ? { estimatedDelivery: input.estimatedDelivery } : {}),
      ...(actualDeliveryPatch !== undefined ? { actualDeliveryDate: actualDeliveryPatch } : {}),
      ...(input.address !== undefined ? { address: input.address?.trim() || null } : {}),
      ...(input.packages !== undefined ? { packages: input.packages } : {}),
      ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
      ...(shippedAtPatch !== existing.shippedAt ? { shippedAt: shippedAtPatch } : {}),
      ...(deliveredAtPatch !== existing.deliveredAt ? { deliveredAt: deliveredAtPatch } : {}),
      ...extPatch,
    })

    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Entrega / embarque no encontrado.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Entrega / Embarque',
      entityId: id,
      summary: `Actualización de entrega ${updated.folio} (${updated.status}).`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })

    return updated
  }

  async updateShipmentStatus(ctx: TenantContext, id: string, input: UpdateShipmentStatusInput) {
    const existing = await this.getShipment(ctx, id)
    if (existing.status === 'Entregado' && input.status === 'Preparando') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No se puede regresar una entrega ya concluida al estado Preparando.'
      )
    }

    const nowIso = new Date().toISOString()
    const shippedAt =
      (input.status === 'En ruta' || input.status === 'Entregado') && !existing.shippedAt
        ? nowIso
        : existing.shippedAt
    const deliveredAt = input.status === 'Entregado' ? nowIso : existing.deliveredAt
    const actualDeliveryDate =
      input.status === 'Entregado'
        ? input.actualDeliveryDate || existing.actualDeliveryDate || nowIso.slice(0, 10)
        : existing.actualDeliveryDate

    const updated = await this.opsRepo.updateShipment(ctx.organizationId, id, {
      status: input.status,
      ...(input.trackingNumber !== undefined ? { trackingNumber: input.trackingNumber?.trim() || null } : {}),
      ...(input.note !== undefined ? { notes: input.note?.trim() || existing.notes } : {}),
      shippedAt,
      deliveredAt,
      actualDeliveryDate,
    })

    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Entrega / embarque no encontrado.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Entrega / Embarque',
      entityId: id,
      summary: `Entrega ${updated.folio} cambió a estado '${updated.status}'.`,
    })

    return updated
  }

  async deleteShipment(ctx: TenantContext, id: string) {
    const existing = await this.getShipment(ctx, id)
    if (existing.status === 'En ruta') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        'No se puede eliminar un embarque que se encuentra actualmente en ruta.'
      )
    }

    await this.opsRepo.softDeleteShipment(ctx.organizationId, id)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'inventory',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Entrega / Embarque',
      entityId: id,
      summary: `Baja lógica de entrega ${existing.folio}.`,
      externalId: existing.externalId,
      externalSource: existing.externalSource,
      externalSyncedAt: existing.externalSyncedAt,
    })
  }
}
