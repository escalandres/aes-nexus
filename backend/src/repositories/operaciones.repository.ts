import crypto from 'node:crypto'
import type {
  InventoryItem,
  InventoryTransfer,
  Prisma,
  Shipment,
  StockMovement,
  Warehouse,
} from '@prisma/client'
import { getPrismaClientReady } from '../db/prisma.ts'
import {
  nextFolio,
  paginateArray,
  persistDb,
  readDb,
  type InventoryItemEntity,
  type InventoryTransferEntity,
  type InventoryTransferItemEntity,
  type InventoryTransferStatus,
  type ShipmentEntity,
  type ShipmentStatus,
  type StockMovementEntity,
  type StockMovementType,
  type WarehouseEntity,
} from '../db/storage.ts'
import type { PaginatedResult, PaginationQuery } from '../types/common.ts'

async function allocatePrismaFolio(
  tx: Prisma.TransactionClient,
  organizationId: string,
  prefix: string,
  year = new Date().getUTCFullYear()
): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ current_value: number }>>`
    INSERT INTO sys_folio_sequences (organization_id, prefix, fiscal_year, current_value)
    VALUES (${organizationId}::uuid, ${prefix}, ${year}, 1)
    ON CONFLICT (organization_id, prefix, fiscal_year)
    DO UPDATE SET current_value = sys_folio_sequences.current_value + 1
    RETURNING current_value
  `
  const seq = rows[0]?.current_value ?? 1
  return `${prefix}-${year}-${String(seq).padStart(3, '0')}`
}

const WAREHOUSE_SORT_MAP: Record<string, keyof Prisma.WarehouseOrderByWithRelationInput> = {
  code: 'code',
  name: 'name',
  city: 'city',
  status: 'status',
  capacityPercentage: 'capacityPercentage',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const INVENTORY_SORT_MAP: Record<string, keyof Prisma.InventoryItemOrderByWithRelationInput> = {
  sku: 'sku',
  productName: 'productName',
  warehouseName: 'warehouseName',
  stockQuantity: 'stockQuantity',
  reservedQuantity: 'reservedQuantity',
  inTransitQuantity: 'inTransitQuantity',
  minStock: 'minStock',
  unitCost: 'unitCost',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const MOVEMENT_SORT_MAP: Record<string, keyof Prisma.StockMovementOrderByWithRelationInput> = {
  folio: 'folio',
  movementDate: 'movementDate',
  sku: 'sku',
  movementType: 'movementType',
  quantity: 'quantity',
  createdAt: 'createdAt',
}

const TRANSFER_SORT_MAP: Record<string, keyof Prisma.InventoryTransferOrderByWithRelationInput> = {
  folio: 'folio',
  transferDate: 'transferDate',
  expectedArrival: 'expectedArrival',
  status: 'status',
  totalUnits: 'totalUnits',
  totalValue: 'totalValue',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const SHIPMENT_SORT_MAP: Record<string, keyof Prisma.ShipmentOrderByWithRelationInput> = {
  folio: 'folio',
  orderFolio: 'orderFolio',
  clientCompany: 'clientCompany',
  carrier: 'carrier',
  status: 'status',
  shippingDate: 'shippingDate',
  estimatedDelivery: 'estimatedDelivery',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

function mapPrismaWarehouse(row: Warehouse): WarehouseEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    code: row.code,
    name: row.name,
    locationId: row.locationId,
    locationType: row.locationType,
    city: row.city,
    state: row.state,
    address: row.address,
    capacityPercentage: row.capacityPercentage,
    isDefault: row.isDefault,
    active: row.active,
    manager: row.manager,
    status: row.status as 'Activo' | 'Inactivo',
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

function mapPrismaInventoryItem(row: InventoryItem): InventoryItemEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    productId: row.productId,
    sku: row.sku,
    productName: row.productName,
    category: row.category,
    warehouseId: row.warehouseId,
    warehouseName: row.warehouseName,
    stockQuantity: Number(row.stockQuantity),
    reservedQuantity: Number(row.reservedQuantity),
    inTransitQuantity: Number(row.inTransitQuantity),
    minStock: Number(row.minStock),
    thresholdSource: row.thresholdSource,
    unitCost: Number(row.unitCost),
    unitOfMeasure: row.unitOfMeasure,
    locationBin: row.locationBin,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

function mapPrismaStockMovement(row: StockMovement): StockMovementEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    folio: row.folio,
    movementDate: row.movementDate.toISOString(),
    productId: row.productId,
    sku: row.sku,
    productName: row.productName,
    warehouseId: row.warehouseId,
    sourceWarehouseName: row.sourceWarehouseName,
    targetWarehouseId: row.targetWarehouseId,
    targetWarehouseName: row.targetWarehouseName,
    movementType: row.movementType as StockMovementType,
    quantity: Number(row.quantity),
    referenceDoc: row.referenceDoc,
    reason: row.reason,
    notes: row.notes,
    actorName: row.actorName,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.createdAt.toISOString(),
    deletedAt: null,
  }
}

function mapPrismaTransfer(row: InventoryTransfer): InventoryTransferEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    folio: row.folio,
    transferDate: row.transferDate.toISOString().slice(0, 10),
    expectedArrival: row.expectedArrival ? row.expectedArrival.toISOString().slice(0, 10) : null,
    completedDate: row.completedDate ? row.completedDate.toISOString().slice(0, 10) : null,
    fromWarehouseId: row.fromWarehouseId,
    sourceWarehouseName: row.sourceWarehouseName,
    toWarehouseId: row.toWarehouseId,
    targetWarehouseName: row.targetWarehouseName,
    status: (row.status === 'Completada'
      ? 'Completado'
      : row.status === 'Cancelada'
        ? 'Cancelado'
        : row.status) as InventoryTransferStatus,
    transferMode: row.transferMode,
    carrierOrMethod: row.carrierOrMethod,
    responsibleUser: row.responsibleUser,
    totalUnits: Number(row.totalUnits),
    totalValue: Number(row.totalValue),
    items: Array.isArray(row.items) ? (row.items as unknown as InventoryTransferItemEntity[]) : [],
    notes: row.notes,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

function mapPrismaShipment(row: Shipment): ShipmentEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    folio: row.folio,
    orderId: row.orderId,
    orderFolio: row.orderFolio,
    clientId: row.clientId,
    clientCompany: row.clientCompany,
    clientName: row.clientName,
    warehouseId: row.warehouseId,
    warehouseName: row.warehouseName,
    carrier: row.carrier,
    trackingNumber: row.trackingNumber,
    status: row.status as ShipmentStatus,
    shippingDate: row.shippingDate.toISOString().slice(0, 10),
    estimatedDelivery: row.estimatedDelivery ? row.estimatedDelivery.toISOString().slice(0, 10) : null,
    actualDeliveryDate: row.actualDeliveryDate ? row.actualDeliveryDate.toISOString().slice(0, 10) : null,
    address: row.address,
    packages: row.packages,
    notes: row.notes,
    shippedAt: row.shippedAt ? row.shippedAt.toISOString() : null,
    deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

export interface OperationsSummaryData {
  warehouses: {
    totalCount: number
    activeCount: number
  }
  inventory: {
    skuLocationsCount: number
    totalUnits: number
    reservedUnits: number
    availableUnits: number
    inTransitUnits: number
    lowStockCount: number
    totalValuation: number
  }
  transfers: {
    totalCount: number
    inTransitCount: number
    completedCount: number
    cancelledCount: number
  }
  shipments: {
    totalCount: number
    preparingCount: number
    inRouteCount: number
    deliveredCount: number
    returnedCount: number
  }
  movementsCount: number
  openPurchaseOrdersCount: number
  warehousesBreakdown: Array<{
    warehouseId: string
    code: string
    name: string
    skuCount: number
    totalUnits: number
    valuation: number
    lowStockCount: number
  }>
}

export class OperacionesRepository {
  // --- Cross-entity tenant-safe lookups ---
  async findCatalogProductById(
    organizationId: string,
    id: string
  ): Promise<{ id: string; sku: string; name: string; category: string; unit: string; costPrice: number } | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.catalogItem.findFirst({
        where: { id, organizationId, deletedAt: null },
        select: { id: true, sku: true, name: true, category: true, unit: true, costPrice: true },
      })
      return row ? { ...row, costPrice: Number(row.costPrice) } : undefined
    }

    const db = readDb()
    const item = db.catalogItems.find(
      (p) => p.organizationId === organizationId && p.id === id && !p.deletedAt
    )
    return item
      ? {
          id: item.id,
          sku: item.sku,
          name: item.name,
          category: item.category,
          unit: item.unit,
          costPrice: item.costPrice,
        }
      : undefined
  }

  async findLocationById(
    organizationId: string,
    id: string
  ): Promise<{ id: string; name: string; type: string; city: string; state: string } | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.location.findFirst({
        where: { id, organizationId, deletedAt: null },
        select: { id: true, name: true, type: true, city: true, state: true },
      })
      return row ?? undefined
    }

    const db = readDb()
    const loc = db.locations.find((l) => l.organizationId === organizationId && l.id === id && !l.deletedAt)
    return loc ? { id: loc.id, name: loc.name, type: loc.type, city: loc.city, state: loc.state } : undefined
  }

  async findSalesOrderById(
    organizationId: string,
    id: string
  ): Promise<{ id: string; folio: string; clientId: string | null; clientName: string } | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.salesOrder.findFirst({
        where: { id, organizationId, deletedAt: null },
        select: { id: true, folio: true, clientId: true, clientName: true },
      })
      return row ?? undefined
    }

    const db = readDb()
    const ord = db.orders.find((o) => o.organizationId === organizationId && o.id === id && !o.deletedAt)
    return ord ? { id: ord.id, folio: ord.folio, clientId: ord.clientId, clientName: ord.clientName } : undefined
  }

  async findClientById(
    organizationId: string,
    id: string
  ): Promise<{ id: string; company: string; name: string } | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.client.findFirst({
        where: { id, organizationId, deletedAt: null },
        select: { id: true, company: true, name: true },
      })
      return row ?? undefined
    }

    const db = readDb()
    const cli = db.clients.find((c) => c.organizationId === organizationId && c.id === id && !c.deletedAt)
    return cli ? { id: cli.id, company: cli.company, name: cli.name } : undefined
  }

  // --- Summary ---
  async getSummary(organizationId: string): Promise<OperationsSummaryData> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const [warehouses, inv, transfers, shipments, movementsCount, openPurchaseOrdersCount] =
        await Promise.all([
          prisma.warehouse.findMany({
            where: { organizationId, deletedAt: null },
            select: { id: true, code: true, name: true, active: true },
          }),
          prisma.inventoryItem.findMany({
            where: { organizationId, deletedAt: null },
            select: {
              warehouseId: true,
              stockQuantity: true,
              reservedQuantity: true,
              inTransitQuantity: true,
              minStock: true,
              unitCost: true,
            },
          }),
          prisma.inventoryTransfer.findMany({
            where: { organizationId, deletedAt: null },
            select: { status: true },
          }),
          prisma.shipment.findMany({
            where: { organizationId, deletedAt: null },
            select: { status: true },
          }),
          prisma.stockMovement.count({ where: { organizationId } }),
          prisma.purchaseOrder.count({
            where: {
              organizationId,
              deletedAt: null,
              status: { in: ['Borrador', 'Emitida', 'Aprobada', 'Parcial'] },
            },
          }),
        ])

      const totalUnits = inv.reduce((acc, i) => acc + Number(i.stockQuantity), 0)
      const reservedUnits = inv.reduce((acc, i) => acc + Number(i.reservedQuantity), 0)
      const inTransitUnits = inv.reduce((acc, i) => acc + Number(i.inTransitQuantity), 0)
      const lowStockCount = inv.filter(
        (i) => Number(i.stockQuantity) - Number(i.reservedQuantity) <= Number(i.minStock)
      ).length
      const totalValuation = inv.reduce(
        (acc, i) => acc + Number(i.stockQuantity) * Number(i.unitCost),
        0
      )

      const warehousesBreakdown = warehouses.map((w) => {
        const items = inv.filter((i) => i.warehouseId === w.id)
        return {
          warehouseId: w.id,
          code: w.code,
          name: w.name,
          skuCount: items.length,
          totalUnits: items.reduce((acc, i) => acc + Number(i.stockQuantity), 0),
          valuation: items.reduce((acc, i) => acc + Number(i.stockQuantity) * Number(i.unitCost), 0),
          lowStockCount: items.filter(
            (i) => Number(i.stockQuantity) - Number(i.reservedQuantity) <= Number(i.minStock)
          ).length,
        }
      })

      return {
        warehouses: {
          totalCount: warehouses.length,
          activeCount: warehouses.filter((w) => w.active).length,
        },
        inventory: {
          skuLocationsCount: inv.length,
          totalUnits,
          reservedUnits,
          availableUnits: Math.max(totalUnits - reservedUnits, 0),
          inTransitUnits,
          lowStockCount,
          totalValuation,
        },
        transfers: {
          totalCount: transfers.length,
          inTransitCount: transfers.filter((t) => t.status === 'En tránsito' || t.status === 'Solicitado').length,
          completedCount: transfers.filter((t) => t.status === 'Completado' || t.status === 'Completada').length,
          cancelledCount: transfers.filter((t) => t.status === 'Cancelado' || t.status === 'Cancelada').length,
        },
        shipments: {
          totalCount: shipments.length,
          preparingCount: shipments.filter((s) => s.status === 'Preparando').length,
          inRouteCount: shipments.filter((s) => s.status === 'En ruta').length,
          deliveredCount: shipments.filter((s) => s.status === 'Entregado').length,
          returnedCount: shipments.filter((s) => s.status === 'Devuelto').length,
        },
        movementsCount,
        openPurchaseOrdersCount,
        warehousesBreakdown,
      }
    }

    const db = readDb()
    const warehouses = (db.warehouses || []).filter((w) => w.organizationId === organizationId && !w.deletedAt)
    const inv = (db.inventoryItems || []).filter((i) => i.organizationId === organizationId && !i.deletedAt)
    const transfers = (db.transfers || []).filter((t) => t.organizationId === organizationId && !t.deletedAt)
    const shipments = (db.shipments || []).filter((s) => s.organizationId === organizationId && !s.deletedAt)
    const movementsCount = (db.stockMovements || []).filter((m) => m.organizationId === organizationId).length
    const openPurchaseOrdersCount = (db.purchaseOrders || []).filter(
      (o) =>
        o.organizationId === organizationId &&
        !o.deletedAt &&
        ['Borrador', 'Emitida', 'Aprobada', 'Parcial'].includes(o.status)
    ).length

    const totalUnits = inv.reduce((acc, i) => acc + i.stockQuantity, 0)
    const reservedUnits = inv.reduce((acc, i) => acc + i.reservedQuantity, 0)
    const inTransitUnits = inv.reduce((acc, i) => acc + (i.inTransitQuantity || 0), 0)

    return {
      warehouses: {
        totalCount: warehouses.length,
        activeCount: warehouses.filter((w) => w.active).length,
      },
      inventory: {
        skuLocationsCount: inv.length,
        totalUnits,
        reservedUnits,
        availableUnits: Math.max(totalUnits - reservedUnits, 0),
        inTransitUnits,
        lowStockCount: inv.filter((i) => i.stockQuantity - i.reservedQuantity <= i.minStock).length,
        totalValuation: inv.reduce((acc, i) => acc + i.stockQuantity * i.unitCost, 0),
      },
      transfers: {
        totalCount: transfers.length,
        inTransitCount: transfers.filter((t) => t.status === 'En tránsito' || t.status === 'Solicitado').length,
        completedCount: transfers.filter((t) => t.status === 'Completado').length,
        cancelledCount: transfers.filter((t) => t.status === 'Cancelado').length,
      },
      shipments: {
        totalCount: shipments.length,
        preparingCount: shipments.filter((s) => s.status === 'Preparando').length,
        inRouteCount: shipments.filter((s) => s.status === 'En ruta').length,
        deliveredCount: shipments.filter((s) => s.status === 'Entregado').length,
        returnedCount: shipments.filter((s) => s.status === 'Devuelto').length,
      },
      movementsCount,
      openPurchaseOrdersCount,
      warehousesBreakdown: warehouses.map((w) => {
        const items = inv.filter((i) => i.warehouseId === w.id)
        return {
          warehouseId: w.id,
          code: w.code,
          name: w.name,
          skuCount: items.length,
          totalUnits: items.reduce((acc, i) => acc + i.stockQuantity, 0),
          valuation: items.reduce((acc, i) => acc + i.stockQuantity * i.unitCost, 0),
          lowStockCount: items.filter((i) => i.stockQuantity - i.reservedQuantity <= i.minStock).length,
        }
      }),
    }
  }

  // --- Warehouses ---
  async listWarehouses(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { status?: string }
  ): Promise<PaginatedResult<WarehouseEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.WarehouseWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(filters?.status ? { status: filters.status } : {}),
        ...(search
          ? {
              OR: [
                { code: { contains: search, mode: 'insensitive' } },
                { name: { contains: search, mode: 'insensitive' } },
                { city: { contains: search, mode: 'insensitive' } },
                { manager: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.warehouse.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = WAREHOUSE_SORT_MAP[query.sortBy] || 'name'
      const sortDir: Prisma.SortOrder = query.sortDir === 'desc' ? 'desc' : 'asc'

      const rows = await prisma.warehouse.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaWarehouse),
        meta: {
          page: safePage,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: safePage < totalPages,
          hasPrev: safePage > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = (db.warehouses || []).filter((w) => {
      if (w.organizationId !== organizationId) return false
      if (filters?.status && w.status !== filters.status) return false
      return true
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['code', 'name', 'city', 'manager', 'externalId']
    ) as unknown as PaginatedResult<WarehouseEntity>
  }

  async findWarehouseById(organizationId: string, id: string): Promise<WarehouseEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.warehouse.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaWarehouse(row) : undefined
    }

    const db = readDb()
    return (db.warehouses || []).find((w) => w.organizationId === organizationId && w.id === id && !w.deletedAt)
  }

  async findWarehouseByCode(organizationId: string, code: string): Promise<WarehouseEntity | undefined> {
    const norm = code.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.warehouse.findFirst({
        where: { organizationId, code: { equals: norm, mode: 'insensitive' }, deletedAt: null },
      })
      return row ? mapPrismaWarehouse(row) : undefined
    }

    const db = readDb()
    return (db.warehouses || []).find(
      (w) =>
        w.organizationId === organizationId &&
        !w.deletedAt &&
        w.code.trim().toLowerCase() === norm.toLowerCase()
    )
  }

  async findWarehouseByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<WarehouseEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.warehouse.findFirst({
        where: { organizationId, externalSource: src, externalId: extId, deletedAt: null },
      })
      return row ? mapPrismaWarehouse(row) : undefined
    }

    const db = readDb()
    return (db.warehouses || []).find(
      (w) => w.organizationId === organizationId && !w.deletedAt && w.externalSource === src && w.externalId === extId
    )
  }

  async createWarehouse(
    organizationId: string,
    input: Omit<WarehouseEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<WarehouseEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        if (input.isDefault) {
          await tx.warehouse.updateMany({
            where: { organizationId, deletedAt: null },
            data: { isDefault: false },
          })
        }

        const record = await tx.warehouse.create({
          data: {
            organizationId,
            code: input.code,
            name: input.name,
            locationId: input.locationId,
            locationType: input.locationType,
            city: input.city,
            state: input.state,
            address: input.address,
            capacityPercentage: input.capacityPercentage,
            isDefault: input.isDefault,
            active: input.active,
            manager: input.manager,
            status: input.status,
            externalId: input.externalId ?? null,
            externalSource: input.externalSource ?? null,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })

        if (record.externalId && record.externalSource) {
          await tx.externalIdMapping.upsert({
            where: {
              organizationId_entityType_entityId_externalSystem: {
                organizationId,
                entityType: 'warehouse',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'warehouse',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return record
      })
      return mapPrismaWarehouse(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    if (input.isDefault) {
      db.warehouses = (db.warehouses || []).map((w) =>
        w.organizationId === organizationId ? { ...w, isDefault: false } : w
      )
    }
    const entity: WarehouseEntity = {
      ...input,
      id: crypto.randomUUID(),
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.warehouses = [entity, ...(db.warehouses || [])]
    persistDb(db)
    return entity
  }

  async updateWarehouse(
    organizationId: string,
    id: string,
    patch: Partial<WarehouseEntity>
  ): Promise<WarehouseEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.warehouse.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined

      const updated = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        if (patch.isDefault) {
          await tx.warehouse.updateMany({
            where: { organizationId, deletedAt: null, NOT: { id } },
            data: { isDefault: false },
          })
        }

        return tx.warehouse.update({
          where: { id },
          data: {
            ...(patch.code !== undefined ? { code: patch.code } : {}),
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.locationId !== undefined ? { locationId: patch.locationId } : {}),
            ...(patch.locationType !== undefined ? { locationType: patch.locationType } : {}),
            ...(patch.city !== undefined ? { city: patch.city } : {}),
            ...(patch.state !== undefined ? { state: patch.state } : {}),
            ...(patch.address !== undefined ? { address: patch.address } : {}),
            ...(patch.capacityPercentage !== undefined
              ? { capacityPercentage: patch.capacityPercentage }
              : {}),
            ...(patch.isDefault !== undefined ? { isDefault: patch.isDefault } : {}),
            ...(patch.active !== undefined ? { active: patch.active } : {}),
            ...(patch.manager !== undefined ? { manager: patch.manager } : {}),
            ...(patch.status !== undefined ? { status: patch.status } : {}),
            ...(patch.externalId !== undefined ? { externalId: patch.externalId } : {}),
            ...(patch.externalSource !== undefined ? { externalSource: patch.externalSource } : {}),
            ...(patch.externalSyncedAt !== undefined
              ? { externalSyncedAt: patch.externalSyncedAt ? new Date(patch.externalSyncedAt) : null }
              : {}),
          },
        })
      })
      return mapPrismaWarehouse(updated)
    }

    const db = readDb()
    const list = db.warehouses || []
    const idx = list.findIndex((w) => w.organizationId === organizationId && w.id === id && !w.deletedAt)
    if (idx < 0) return undefined
    const now = new Date().toISOString()
    if (patch.isDefault) {
      for (let i = 0; i < list.length; i++) {
        if (list[i].organizationId === organizationId && list[i].id !== id) {
          list[i] = { ...list[i], isDefault: false }
        }
      }
    }
    const updated: WarehouseEntity = {
      ...list[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: now,
    }
    list[idx] = updated
    db.warehouses = list
    persistDb(db)
    return updated
  }

  async softDeleteWarehouse(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.warehouse.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date(), active: false, status: 'Inactivo' },
      })
      return res.count > 0
    }

    const db = readDb()
    const list = db.warehouses || []
    const idx = list.findIndex((w) => w.organizationId === organizationId && w.id === id && !w.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], active: false, status: 'Inactivo', deletedAt: now, updatedAt: now }
    db.warehouses = list
    persistDb(db)
    return true
  }

  // --- Inventory Items ---
  async listInventory(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { warehouseId?: string; lowStockOnly?: boolean; category?: string }
  ): Promise<PaginatedResult<InventoryItemEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.InventoryItemWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(filters?.warehouseId ? { warehouseId: filters.warehouseId } : {}),
        ...(filters?.category ? { category: filters.category } : {}),
        ...(search
          ? {
              OR: [
                { sku: { contains: search, mode: 'insensitive' } },
                { productName: { contains: search, mode: 'insensitive' } },
                { warehouseName: { contains: search, mode: 'insensitive' } },
                { locationBin: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      if (filters?.lowStockOnly) {
        const allRows = await prisma.inventoryItem.findMany({
          where,
          orderBy: [{ sku: 'asc' }, { id: 'desc' }],
        })
        const mapped = allRows
          .map(mapPrismaInventoryItem)
          .filter((item) => item.stockQuantity - item.reservedQuantity <= item.minStock)
        const totalItems = mapped.length
        const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
        const safePage = Math.min(Math.max(1, query.page), totalPages)
        const offset = (safePage - 1) * query.pageSize
        return {
          data: mapped.slice(offset, offset + query.pageSize),
          meta: {
            page: safePage,
            pageSize: query.pageSize,
            totalItems,
            totalPages,
            hasNext: safePage < totalPages,
            hasPrev: safePage > 1,
            requestId,
          },
        }
      }

      const totalItems = await prisma.inventoryItem.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = INVENTORY_SORT_MAP[query.sortBy] || 'updatedAt'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = await prisma.inventoryItem.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaInventoryItem),
        meta: {
          page: safePage,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: safePage < totalPages,
          hasPrev: safePage > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = (db.inventoryItems || []).filter((i) => {
      if (i.organizationId !== organizationId) return false
      if (filters?.warehouseId && i.warehouseId !== filters.warehouseId) return false
      if (filters?.category && i.category !== filters.category) return false
      if (filters?.lowStockOnly && i.stockQuantity - i.reservedQuantity > i.minStock) return false
      return true
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['sku', 'productName', 'warehouseName', 'locationBin', 'externalId']
    ) as unknown as PaginatedResult<InventoryItemEntity>
  }

  async findInventoryById(organizationId: string, id: string): Promise<InventoryItemEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.inventoryItem.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaInventoryItem(row) : undefined
    }

    const db = readDb()
    return (db.inventoryItems || []).find((i) => i.organizationId === organizationId && i.id === id && !i.deletedAt)
  }

  async findInventoryByProductAndWarehouse(
    organizationId: string,
    productId: string,
    warehouseId: string
  ): Promise<InventoryItemEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.inventoryItem.findFirst({
        where: { organizationId, productId, warehouseId, deletedAt: null },
      })
      return row ? mapPrismaInventoryItem(row) : undefined
    }

    const db = readDb()
    return (db.inventoryItems || []).find(
      (i) =>
        i.organizationId === organizationId &&
        i.productId === productId &&
        i.warehouseId === warehouseId &&
        !i.deletedAt
    )
  }

  async findInventoryByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<InventoryItemEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.inventoryItem.findFirst({
        where: { organizationId, externalSource: src, externalId: extId, deletedAt: null },
      })
      return row ? mapPrismaInventoryItem(row) : undefined
    }

    const db = readDb()
    return (db.inventoryItems || []).find(
      (i) => i.organizationId === organizationId && !i.deletedAt && i.externalSource === src && i.externalId === extId
    )
  }

  async createInventoryItem(
    organizationId: string,
    input: Omit<InventoryItemEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
      actorName: string
      initialMovementReason?: string
    }
  ): Promise<InventoryItemEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const record = await tx.inventoryItem.create({
          data: {
            organizationId,
            productId: input.productId,
            sku: input.sku,
            productName: input.productName,
            category: input.category,
            warehouseId: input.warehouseId,
            warehouseName: input.warehouseName,
            stockQuantity: input.stockQuantity,
            reservedQuantity: input.reservedQuantity,
            inTransitQuantity: input.inTransitQuantity,
            minStock: input.minStock,
            thresholdSource: input.thresholdSource,
            unitCost: input.unitCost,
            unitOfMeasure: input.unitOfMeasure,
            locationBin: input.locationBin,
            externalId: input.externalId ?? null,
            externalSource: input.externalSource ?? null,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })

        if (input.stockQuantity > 0) {
          const movFolio = await allocatePrismaFolio(tx, organizationId, 'MOV')
          await tx.stockMovement.create({
            data: {
              organizationId,
              folio: movFolio,
              productId: record.productId,
              sku: record.sku,
              productName: record.productName,
              warehouseId: record.warehouseId,
              sourceWarehouseName: record.warehouseName,
              movementType: 'Entrada',
              quantity: input.stockQuantity,
              referenceDoc: 'ALTA-INICIAL',
              reason: input.initialMovementReason || `Alta inicial de SKU ${record.sku} en almacén.`,
              actorName: input.actorName,
            },
          })
        }

        if (record.externalId && record.externalSource) {
          await tx.externalIdMapping.upsert({
            where: {
              organizationId_entityType_entityId_externalSystem: {
                organizationId,
                entityType: 'inventory_item',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'inventory_item',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return record
      })

      return mapPrismaInventoryItem(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const entity: InventoryItemEntity = {
      id: crypto.randomUUID(),
      organizationId,
      productId: input.productId,
      sku: input.sku,
      productName: input.productName,
      category: input.category,
      warehouseId: input.warehouseId,
      warehouseName: input.warehouseName,
      stockQuantity: input.stockQuantity,
      reservedQuantity: input.reservedQuantity,
      inTransitQuantity: input.inTransitQuantity,
      minStock: input.minStock,
      thresholdSource: input.thresholdSource,
      unitCost: input.unitCost,
      unitOfMeasure: input.unitOfMeasure,
      locationBin: input.locationBin,
      externalId: input.externalId,
      externalSource: input.externalSource,
      externalSyncedAt: input.externalSyncedAt,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.inventoryItems = [entity, ...(db.inventoryItems || [])]
    if (input.stockQuantity > 0) {
      db.stockMovements = [
        {
          id: crypto.randomUUID(),
          organizationId,
          folio: nextFolio(organizationId, 'MOV'),
          movementDate: now,
          productId: entity.productId,
          sku: entity.sku,
          productName: entity.productName,
          warehouseId: entity.warehouseId,
          sourceWarehouseName: entity.warehouseName,
          targetWarehouseId: null,
          targetWarehouseName: null,
          movementType: 'Entrada',
          quantity: entity.stockQuantity,
          referenceDoc: 'ALTA-INICIAL',
          reason: input.initialMovementReason || `Alta inicial de SKU ${entity.sku} en almacén.`,
          notes: null,
          actorName: input.actorName,
          externalId: null,
          externalSource: null,
          externalSyncedAt: null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        },
        ...(db.stockMovements || []),
      ]
    }
    persistDb(db)
    return entity
  }

  async updateInventoryItem(
    organizationId: string,
    id: string,
    patch: Partial<InventoryItemEntity>
  ): Promise<InventoryItemEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.inventoryItem.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined

      const updated = await prisma.inventoryItem.update({
        where: { id },
        data: {
          ...(patch.sku !== undefined ? { sku: patch.sku } : {}),
          ...(patch.productName !== undefined ? { productName: patch.productName } : {}),
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.warehouseName !== undefined ? { warehouseName: patch.warehouseName } : {}),
          ...(patch.stockQuantity !== undefined ? { stockQuantity: patch.stockQuantity } : {}),
          ...(patch.reservedQuantity !== undefined ? { reservedQuantity: patch.reservedQuantity } : {}),
          ...(patch.inTransitQuantity !== undefined ? { inTransitQuantity: patch.inTransitQuantity } : {}),
          ...(patch.minStock !== undefined ? { minStock: patch.minStock } : {}),
          ...(patch.thresholdSource !== undefined ? { thresholdSource: patch.thresholdSource } : {}),
          ...(patch.unitCost !== undefined ? { unitCost: patch.unitCost } : {}),
          ...(patch.unitOfMeasure !== undefined ? { unitOfMeasure: patch.unitOfMeasure } : {}),
          ...(patch.locationBin !== undefined ? { locationBin: patch.locationBin } : {}),
          ...(patch.externalId !== undefined ? { externalId: patch.externalId } : {}),
          ...(patch.externalSource !== undefined ? { externalSource: patch.externalSource } : {}),
          ...(patch.externalSyncedAt !== undefined
            ? { externalSyncedAt: patch.externalSyncedAt ? new Date(patch.externalSyncedAt) : null }
            : {}),
        },
      })
      return mapPrismaInventoryItem(updated)
    }

    const db = readDb()
    const list = db.inventoryItems || []
    const idx = list.findIndex((i) => i.organizationId === organizationId && i.id === id && !i.deletedAt)
    if (idx < 0) return undefined
    const updated: InventoryItemEntity = {
      ...list[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    list[idx] = updated
    db.inventoryItems = list
    persistDb(db)
    return updated
  }

  async adjustInventoryStock(
    organizationId: string,
    id: string,
    input: {
      deltaQuantity: number
      movementType: StockMovementType
      reason: string
      referenceDoc?: string | null
      actorName: string
    }
  ): Promise<{ item: InventoryItemEntity; movement: StockMovementEntity } | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const existing = await tx.inventoryItem.findFirst({
          where: { id, organizationId, deletedAt: null },
        })
        if (!existing) return undefined

        const nextStock = Number(existing.stockQuantity) + input.deltaQuantity
        const updatedItem = await tx.inventoryItem.update({
          where: { id },
          data: { stockQuantity: nextStock },
        })

        const folio = await allocatePrismaFolio(tx, organizationId, 'MOV')
        const movement = await tx.stockMovement.create({
          data: {
            organizationId,
            folio,
            productId: existing.productId,
            sku: existing.sku,
            productName: existing.productName,
            warehouseId: existing.warehouseId,
            sourceWarehouseName: existing.warehouseName,
            movementType: input.movementType,
            quantity: input.deltaQuantity,
            referenceDoc: input.referenceDoc ?? 'AJUSTE-INV',
            reason: input.reason,
            actorName: input.actorName,
          },
        })

        return {
          item: mapPrismaInventoryItem(updatedItem),
          movement: mapPrismaStockMovement(movement),
        }
      })
    }

    const db = readDb()
    const list = db.inventoryItems || []
    const idx = list.findIndex((i) => i.organizationId === organizationId && i.id === id && !i.deletedAt)
    if (idx < 0) return undefined
    const now = new Date().toISOString()
    const nextItem: InventoryItemEntity = {
      ...list[idx],
      stockQuantity: list[idx].stockQuantity + input.deltaQuantity,
      updatedAt: now,
    }
    list[idx] = nextItem
    const movement: StockMovementEntity = {
      id: crypto.randomUUID(),
      organizationId,
      folio: nextFolio(organizationId, 'MOV'),
      movementDate: now,
      productId: nextItem.productId,
      sku: nextItem.sku,
      productName: nextItem.productName,
      warehouseId: nextItem.warehouseId,
      sourceWarehouseName: nextItem.warehouseName,
      targetWarehouseId: null,
      targetWarehouseName: null,
      movementType: input.movementType,
      quantity: input.deltaQuantity,
      referenceDoc: input.referenceDoc ?? 'AJUSTE-INV',
      reason: input.reason,
      notes: null,
      actorName: input.actorName,
      externalId: null,
      externalSource: null,
      externalSyncedAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.inventoryItems = list
    db.stockMovements = [movement, ...(db.stockMovements || [])]
    persistDb(db)
    return { item: nextItem, movement }
  }

  async softDeleteInventoryItem(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.inventoryItem.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }

    const db = readDb()
    const list = db.inventoryItems || []
    const idx = list.findIndex((i) => i.organizationId === organizationId && i.id === id && !i.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now }
    db.inventoryItems = list
    persistDb(db)
    return true
  }

  // --- Stock Movements / Kardex ---
  async listMovements(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { movementType?: string; warehouseId?: string; productId?: string }
  ): Promise<PaginatedResult<StockMovementEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.StockMovementWhereInput = {
        organizationId,
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(filters?.movementType ? { movementType: filters.movementType } : {}),
        ...(filters?.warehouseId
          ? { OR: [{ warehouseId: filters.warehouseId }, { targetWarehouseId: filters.warehouseId }] }
          : {}),
        ...(filters?.productId ? { productId: filters.productId } : {}),
        ...(search
          ? {
              OR: [
                { folio: { contains: search, mode: 'insensitive' } },
                { sku: { contains: search, mode: 'insensitive' } },
                { productName: { contains: search, mode: 'insensitive' } },
                { referenceDoc: { contains: search, mode: 'insensitive' } },
                { reason: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.stockMovement.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = MOVEMENT_SORT_MAP[query.sortBy] || 'movementDate'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = await prisma.stockMovement.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaStockMovement),
        meta: {
          page: safePage,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: safePage < totalPages,
          hasPrev: safePage > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = (db.stockMovements || []).filter((m) => {
      if (m.organizationId !== organizationId) return false
      if (filters?.movementType && m.movementType !== filters.movementType) return false
      if (
        filters?.warehouseId &&
        m.warehouseId !== filters.warehouseId &&
        m.targetWarehouseId !== filters.warehouseId
      ) {
        return false
      }
      if (filters?.productId && m.productId !== filters.productId) return false
      return true
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['folio', 'sku', 'productName', 'referenceDoc', 'reason', 'externalId']
    ) as unknown as PaginatedResult<StockMovementEntity>
  }

  async findMovementById(organizationId: string, id: string): Promise<StockMovementEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.stockMovement.findFirst({ where: { id, organizationId } })
      return row ? mapPrismaStockMovement(row) : undefined
    }

    const db = readDb()
    return (db.stockMovements || []).find((m) => m.organizationId === organizationId && m.id === id)
  }

  async findMovementByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<StockMovementEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.stockMovement.findFirst({
        where: { organizationId, externalSource: src, externalId: extId },
      })
      return row ? mapPrismaStockMovement(row) : undefined
    }

    const db = readDb()
    return (db.stockMovements || []).find(
      (m) => m.organizationId === organizationId && m.externalSource === src && m.externalId === extId
    )
  }

  async createMovement(
    organizationId: string,
    input: Omit<
      StockMovementEntity,
      'id' | 'folio' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'
    > & { folio?: string; applyInventory?: boolean }
  ): Promise<StockMovementEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const folio = input.folio?.trim().toUpperCase() || (await allocatePrismaFolio(tx, organizationId, 'MOV'))

        if (input.applyInventory) {
          const inv = await tx.inventoryItem.findFirst({
            where: {
              organizationId,
              productId: input.productId,
              warehouseId: input.warehouseId,
              deletedAt: null,
            },
          })
          const delta =
            input.movementType === 'Salida' ? -Math.abs(input.quantity) : input.movementType === 'Entrada' ? Math.abs(input.quantity) : input.quantity
          if (inv) {
            await tx.inventoryItem.update({
              where: { id: inv.id },
              data: { stockQuantity: Math.max(Number(inv.stockQuantity) + delta, 0) },
            })
          } else if (delta > 0) {
            await tx.inventoryItem.create({
              data: {
                organizationId,
                productId: input.productId,
                sku: input.sku || 'SKU',
                productName: input.productName,
                warehouseId: input.warehouseId,
                warehouseName: input.sourceWarehouseName,
                stockQuantity: delta,
              },
            })
          }
        }

        const record = await tx.stockMovement.create({
          data: {
            organizationId,
            folio,
            movementDate: new Date(input.movementDate),
            productId: input.productId,
            sku: input.sku,
            productName: input.productName,
            warehouseId: input.warehouseId,
            sourceWarehouseName: input.sourceWarehouseName,
            targetWarehouseId: input.targetWarehouseId,
            targetWarehouseName: input.targetWarehouseName,
            movementType: input.movementType,
            quantity: input.quantity,
            referenceDoc: input.referenceDoc,
            reason: input.reason,
            notes: input.notes,
            actorName: input.actorName,
            externalId: input.externalId ?? null,
            externalSource: input.externalSource ?? null,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })

        if (record.externalId && record.externalSource) {
          await tx.externalIdMapping.upsert({
            where: {
              organizationId_entityType_entityId_externalSystem: {
                organizationId,
                entityType: 'stock_movement',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'stock_movement',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return record
      })
      return mapPrismaStockMovement(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const folio = input.folio?.trim().toUpperCase() || nextFolio(organizationId, 'MOV')
    const entity: StockMovementEntity = {
      id: crypto.randomUUID(),
      organizationId,
      folio,
      movementDate: input.movementDate,
      productId: input.productId,
      sku: input.sku,
      productName: input.productName,
      warehouseId: input.warehouseId,
      sourceWarehouseName: input.sourceWarehouseName,
      targetWarehouseId: input.targetWarehouseId,
      targetWarehouseName: input.targetWarehouseName,
      movementType: input.movementType,
      quantity: input.quantity,
      referenceDoc: input.referenceDoc,
      reason: input.reason,
      notes: input.notes,
      actorName: input.actorName,
      externalId: input.externalId,
      externalSource: input.externalSource,
      externalSyncedAt: input.externalSyncedAt,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.stockMovements = [entity, ...(db.stockMovements || [])]
    persistDb(db)
    return entity
  }

  // --- Transfers ---
  async listTransfers(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { status?: string; fromWarehouseId?: string; toWarehouseId?: string }
  ): Promise<PaginatedResult<InventoryTransferEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.InventoryTransferWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.fromWarehouseId ? { fromWarehouseId: filters.fromWarehouseId } : {}),
        ...(filters?.toWarehouseId ? { toWarehouseId: filters.toWarehouseId } : {}),
        ...(search
          ? {
              OR: [
                { folio: { contains: search, mode: 'insensitive' } },
                { sourceWarehouseName: { contains: search, mode: 'insensitive' } },
                { targetWarehouseName: { contains: search, mode: 'insensitive' } },
                { responsibleUser: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.inventoryTransfer.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = TRANSFER_SORT_MAP[query.sortBy] || 'updatedAt'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = await prisma.inventoryTransfer.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaTransfer),
        meta: {
          page: safePage,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: safePage < totalPages,
          hasPrev: safePage > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = (db.transfers || []).filter((t) => {
      if (t.organizationId !== organizationId) return false
      if (filters?.status && t.status !== filters.status) return false
      if (filters?.fromWarehouseId && t.fromWarehouseId !== filters.fromWarehouseId) return false
      if (filters?.toWarehouseId && t.toWarehouseId !== filters.toWarehouseId) return false
      return true
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['folio', 'sourceWarehouseName', 'targetWarehouseName', 'responsibleUser', 'externalId']
    ) as unknown as PaginatedResult<InventoryTransferEntity>
  }

  async findTransferById(organizationId: string, id: string): Promise<InventoryTransferEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.inventoryTransfer.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaTransfer(row) : undefined
    }

    const db = readDb()
    return (db.transfers || []).find((t) => t.organizationId === organizationId && t.id === id && !t.deletedAt)
  }

  async findTransferByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<InventoryTransferEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.inventoryTransfer.findFirst({
        where: { organizationId, externalSource: src, externalId: extId, deletedAt: null },
      })
      return row ? mapPrismaTransfer(row) : undefined
    }

    const db = readDb()
    return (db.transfers || []).find(
      (t) => t.organizationId === organizationId && !t.deletedAt && t.externalSource === src && t.externalId === extId
    )
  }

  async createTransferWithStockSync(
    organizationId: string,
    input: Omit<
      InventoryTransferEntity,
      'id' | 'folio' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'
    > & { folio?: string; immediate: boolean; actorName: string }
  ): Promise<InventoryTransferEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const folio = input.folio?.trim().toUpperCase() || (await allocatePrismaFolio(tx, organizationId, 'TRF'))

        for (const item of input.items) {
          const srcInv = await tx.inventoryItem.findFirst({
            where: {
              organizationId,
              warehouseId: input.fromWarehouseId,
              productId: item.productId,
              deletedAt: null,
            },
          })

          if (srcInv) {
            await tx.inventoryItem.update({
              where: { id: srcInv.id },
              data: { stockQuantity: Math.max(Number(srcInv.stockQuantity) - item.quantity, 0) },
            })
          }

          const destInv = await tx.inventoryItem.findFirst({
            where: {
              organizationId,
              warehouseId: input.toWarehouseId,
              productId: item.productId,
              deletedAt: null,
            },
          })

          if (destInv) {
            await tx.inventoryItem.update({
              where: { id: destInv.id },
              data: input.immediate
                ? { stockQuantity: Number(destInv.stockQuantity) + item.quantity }
                : { inTransitQuantity: Number(destInv.inTransitQuantity) + item.quantity },
            })
          } else {
            await tx.inventoryItem.create({
              data: {
                organizationId,
                productId: item.productId,
                sku: item.sku,
                productName: item.name,
                warehouseId: input.toWarehouseId,
                warehouseName: input.targetWarehouseName,
                stockQuantity: input.immediate ? item.quantity : 0,
                inTransitQuantity: input.immediate ? 0 : item.quantity,
                unitCost: item.unitCost,
                unitOfMeasure: item.unitOfMeasure || 'Pza',
                locationBin: item.targetBin || 'Recepción 01',
              },
            })
          }

          const movFolio = await allocatePrismaFolio(tx, organizationId, 'MOV')
          await tx.stockMovement.create({
            data: {
              organizationId,
              folio: movFolio,
              productId: item.productId,
              sku: item.sku,
              productName: item.name,
              warehouseId: input.fromWarehouseId,
              sourceWarehouseName: input.sourceWarehouseName,
              targetWarehouseId: input.toWarehouseId,
              targetWarehouseName: input.targetWarehouseName,
              movementType: 'Transferencia',
              quantity: item.quantity,
              referenceDoc: folio,
              reason: input.immediate
                ? `Traslado inmediato hacia ${input.targetWarehouseName || 'almacén destino'}`
                : `Envío en tránsito hacia ${input.targetWarehouseName || 'almacén destino'}`,
              actorName: input.actorName,
            },
          })
        }

        const record = await tx.inventoryTransfer.create({
          data: {
            organizationId,
            folio,
            transferDate: new Date(input.transferDate),
            expectedArrival: input.expectedArrival ? new Date(input.expectedArrival) : null,
            completedDate: input.completedDate ? new Date(input.completedDate) : null,
            fromWarehouseId: input.fromWarehouseId,
            sourceWarehouseName: input.sourceWarehouseName,
            toWarehouseId: input.toWarehouseId,
            targetWarehouseName: input.targetWarehouseName,
            status: input.status,
            transferMode: input.transferMode,
            carrierOrMethod: input.carrierOrMethod,
            responsibleUser: input.responsibleUser,
            totalUnits: input.totalUnits,
            totalValue: input.totalValue,
            items: input.items as unknown as Prisma.InputJsonValue,
            notes: input.notes,
            externalId: input.externalId ?? null,
            externalSource: input.externalSource ?? null,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })

        if (record.externalId && record.externalSource) {
          await tx.externalIdMapping.upsert({
            where: {
              organizationId_entityType_entityId_externalSystem: {
                organizationId,
                entityType: 'inventory_transfer',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'inventory_transfer',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return record
      })

      return mapPrismaTransfer(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const folio = input.folio?.trim().toUpperCase() || nextFolio(organizationId, 'TRF')
    for (const item of input.items) {
      const srcIdx = (db.inventoryItems || []).findIndex(
        (i) =>
          i.organizationId === organizationId &&
          i.warehouseId === input.fromWarehouseId &&
          i.productId === item.productId &&
          !i.deletedAt
      )
      if (srcIdx >= 0) {
        db.inventoryItems[srcIdx] = {
          ...db.inventoryItems[srcIdx],
          stockQuantity: Math.max(db.inventoryItems[srcIdx].stockQuantity - item.quantity, 0),
          updatedAt: now,
        }
      }
      const destIdx = (db.inventoryItems || []).findIndex(
        (i) =>
          i.organizationId === organizationId &&
          i.warehouseId === input.toWarehouseId &&
          i.productId === item.productId &&
          !i.deletedAt
      )
      if (destIdx >= 0) {
        db.inventoryItems[destIdx] = {
          ...db.inventoryItems[destIdx],
          ...(input.immediate
            ? { stockQuantity: db.inventoryItems[destIdx].stockQuantity + item.quantity }
            : { inTransitQuantity: (db.inventoryItems[destIdx].inTransitQuantity || 0) + item.quantity }),
          updatedAt: now,
        }
      } else {
        db.inventoryItems.unshift({
          id: crypto.randomUUID(),
          organizationId,
          productId: item.productId,
          sku: item.sku,
          productName: item.name,
          category: null,
          warehouseId: input.toWarehouseId,
          warehouseName: input.targetWarehouseName,
          stockQuantity: input.immediate ? item.quantity : 0,
          reservedQuantity: 0,
          inTransitQuantity: input.immediate ? 0 : item.quantity,
          minStock: 0,
          thresholdSource: 'sku',
          unitCost: item.unitCost,
          unitOfMeasure: item.unitOfMeasure || 'Pza',
          locationBin: item.targetBin || 'Recepción 01',
          externalId: null,
          externalSource: null,
          externalSyncedAt: null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        })
      }
      db.stockMovements = [
        {
          id: crypto.randomUUID(),
          organizationId,
          folio: nextFolio(organizationId, 'MOV'),
          movementDate: now,
          productId: item.productId,
          sku: item.sku,
          productName: item.name,
          warehouseId: input.fromWarehouseId,
          sourceWarehouseName: input.sourceWarehouseName,
          targetWarehouseId: input.toWarehouseId,
          targetWarehouseName: input.targetWarehouseName,
          movementType: 'Transferencia',
          quantity: item.quantity,
          referenceDoc: folio,
          reason: input.immediate
            ? `Traslado inmediato hacia ${input.targetWarehouseName || 'almacén destino'}`
            : `Envío en tránsito hacia ${input.targetWarehouseName || 'almacén destino'}`,
          notes: null,
          actorName: input.actorName,
          externalId: null,
          externalSource: null,
          externalSyncedAt: null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        },
        ...(db.stockMovements || []),
      ]
    }

    const entity: InventoryTransferEntity = {
      id: crypto.randomUUID(),
      organizationId,
      folio,
      transferDate: input.transferDate,
      expectedArrival: input.expectedArrival,
      completedDate: input.completedDate,
      fromWarehouseId: input.fromWarehouseId,
      sourceWarehouseName: input.sourceWarehouseName,
      toWarehouseId: input.toWarehouseId,
      targetWarehouseName: input.targetWarehouseName,
      status: input.status,
      transferMode: input.transferMode,
      carrierOrMethod: input.carrierOrMethod,
      responsibleUser: input.responsibleUser,
      totalUnits: input.totalUnits,
      totalValue: input.totalValue,
      items: input.items,
      notes: input.notes,
      externalId: input.externalId,
      externalSource: input.externalSource,
      externalSyncedAt: input.externalSyncedAt,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.transfers = [entity, ...(db.transfers || [])]
    persistDb(db)
    return entity
  }

  async completeTransferWithStockSync(
    organizationId: string,
    id: string,
    note?: string
  ): Promise<InventoryTransferEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const existing = await tx.inventoryTransfer.findFirst({
          where: { id, organizationId, deletedAt: null },
        })
        if (!existing) return undefined
        const items = Array.isArray(existing.items)
          ? (existing.items as unknown as InventoryTransferItemEntity[])
          : []

        for (const item of items) {
          const destInv = await tx.inventoryItem.findFirst({
            where: {
              organizationId,
              warehouseId: existing.toWarehouseId,
              productId: item.productId,
              deletedAt: null,
            },
          })
          if (destInv) {
            await tx.inventoryItem.update({
              where: { id: destInv.id },
              data: {
                stockQuantity: Number(destInv.stockQuantity) + item.quantity,
                inTransitQuantity: Math.max(Number(destInv.inTransitQuantity) - item.quantity, 0),
              },
            })
          }
        }

        const updated = await tx.inventoryTransfer.update({
          where: { id },
          data: {
            status: 'Completado',
            completedDate: new Date(),
            ...(note?.trim() ? { notes: note.trim() } : {}),
          },
        })
        return mapPrismaTransfer(updated)
      })
    }

    const db = readDb()
    const list = db.transfers || []
    const idx = list.findIndex((t) => t.organizationId === organizationId && t.id === id && !t.deletedAt)
    if (idx < 0) return undefined
    const existing = list[idx]
    const now = new Date().toISOString()

    for (const item of existing.items) {
      const destIdx = (db.inventoryItems || []).findIndex(
        (i) =>
          i.organizationId === organizationId &&
          i.warehouseId === existing.toWarehouseId &&
          i.productId === item.productId &&
          !i.deletedAt
      )
      if (destIdx >= 0) {
        db.inventoryItems[destIdx] = {
          ...db.inventoryItems[destIdx],
          stockQuantity: db.inventoryItems[destIdx].stockQuantity + item.quantity,
          inTransitQuantity: Math.max((db.inventoryItems[destIdx].inTransitQuantity || 0) - item.quantity, 0),
          updatedAt: now,
        }
      }
    }

    const updated: InventoryTransferEntity = {
      ...existing,
      status: 'Completado',
      completedDate: now.slice(0, 10),
      ...(note?.trim() ? { notes: note.trim() } : {}),
      updatedAt: now,
    }
    list[idx] = updated
    db.transfers = list
    persistDb(db)
    return updated
  }

  async cancelTransferWithStockRollback(
    organizationId: string,
    id: string,
    note?: string
  ): Promise<InventoryTransferEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const existing = await tx.inventoryTransfer.findFirst({
          where: { id, organizationId, deletedAt: null },
        })
        if (!existing) return undefined
        const items = Array.isArray(existing.items)
          ? (existing.items as unknown as InventoryTransferItemEntity[])
          : []

        for (const item of items) {
          const srcInv = await tx.inventoryItem.findFirst({
            where: {
              organizationId,
              warehouseId: existing.fromWarehouseId,
              productId: item.productId,
              deletedAt: null,
            },
          })
          if (srcInv) {
            await tx.inventoryItem.update({
              where: { id: srcInv.id },
              data: { stockQuantity: Number(srcInv.stockQuantity) + item.quantity },
            })
          }

          const destInv = await tx.inventoryItem.findFirst({
            where: {
              organizationId,
              warehouseId: existing.toWarehouseId,
              productId: item.productId,
              deletedAt: null,
            },
          })
          if (destInv) {
            await tx.inventoryItem.update({
              where: { id: destInv.id },
              data: { inTransitQuantity: Math.max(Number(destInv.inTransitQuantity) - item.quantity, 0) },
            })
          }
        }

        const updated = await tx.inventoryTransfer.update({
          where: { id },
          data: {
            status: 'Cancelado',
            ...(note?.trim() ? { notes: note.trim() } : {}),
          },
        })
        return mapPrismaTransfer(updated)
      })
    }

    const db = readDb()
    const list = db.transfers || []
    const idx = list.findIndex((t) => t.organizationId === organizationId && t.id === id && !t.deletedAt)
    if (idx < 0) return undefined
    const existing = list[idx]
    const now = new Date().toISOString()

    for (const item of existing.items) {
      const srcIdx = (db.inventoryItems || []).findIndex(
        (i) =>
          i.organizationId === organizationId &&
          i.warehouseId === existing.fromWarehouseId &&
          i.productId === item.productId &&
          !i.deletedAt
      )
      if (srcIdx >= 0) {
        db.inventoryItems[srcIdx] = {
          ...db.inventoryItems[srcIdx],
          stockQuantity: db.inventoryItems[srcIdx].stockQuantity + item.quantity,
          updatedAt: now,
        }
      }
      const destIdx = (db.inventoryItems || []).findIndex(
        (i) =>
          i.organizationId === organizationId &&
          i.warehouseId === existing.toWarehouseId &&
          i.productId === item.productId &&
          !i.deletedAt
      )
      if (destIdx >= 0) {
        db.inventoryItems[destIdx] = {
          ...db.inventoryItems[destIdx],
          inTransitQuantity: Math.max((db.inventoryItems[destIdx].inTransitQuantity || 0) - item.quantity, 0),
          updatedAt: now,
        }
      }
    }

    const updated: InventoryTransferEntity = {
      ...existing,
      status: 'Cancelado',
      ...(note?.trim() ? { notes: note.trim() } : {}),
      updatedAt: now,
    }
    list[idx] = updated
    db.transfers = list
    persistDb(db)
    return updated
  }

  async softDeleteTransfer(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.inventoryTransfer.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }

    const db = readDb()
    const list = db.transfers || []
    const idx = list.findIndex((t) => t.organizationId === organizationId && t.id === id && !t.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now }
    db.transfers = list
    persistDb(db)
    return true
  }

  // --- Shipments / Entregas ---
  async listShipments(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { status?: string; orderId?: string; warehouseId?: string }
  ): Promise<PaginatedResult<ShipmentEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.ShipmentWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.orderId ? { orderId: filters.orderId } : {}),
        ...(filters?.warehouseId ? { warehouseId: filters.warehouseId } : {}),
        ...(search
          ? {
              OR: [
                { folio: { contains: search, mode: 'insensitive' } },
                { orderFolio: { contains: search, mode: 'insensitive' } },
                { clientCompany: { contains: search, mode: 'insensitive' } },
                { clientName: { contains: search, mode: 'insensitive' } },
                { carrier: { contains: search, mode: 'insensitive' } },
                { trackingNumber: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.shipment.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = SHIPMENT_SORT_MAP[query.sortBy] || 'updatedAt'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = await prisma.shipment.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaShipment),
        meta: {
          page: safePage,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: safePage < totalPages,
          hasPrev: safePage > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = (db.shipments || []).filter((s) => {
      if (s.organizationId !== organizationId) return false
      if (filters?.status && s.status !== filters.status) return false
      if (filters?.orderId && s.orderId !== filters.orderId) return false
      if (filters?.warehouseId && s.warehouseId !== filters.warehouseId) return false
      return true
    })
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['folio', 'orderFolio', 'clientCompany', 'clientName', 'carrier', 'trackingNumber', 'externalId']
    ) as unknown as PaginatedResult<ShipmentEntity>
  }

  async findShipmentById(organizationId: string, id: string): Promise<ShipmentEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.shipment.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaShipment(row) : undefined
    }

    const db = readDb()
    return (db.shipments || []).find((s) => s.organizationId === organizationId && s.id === id && !s.deletedAt)
  }

  async findShipmentByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<ShipmentEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.shipment.findFirst({
        where: { organizationId, externalSource: src, externalId: extId, deletedAt: null },
      })
      return row ? mapPrismaShipment(row) : undefined
    }

    const db = readDb()
    return (db.shipments || []).find(
      (s) => s.organizationId === organizationId && !s.deletedAt && s.externalSource === src && s.externalId === extId
    )
  }

  async createShipment(
    organizationId: string,
    input: Omit<ShipmentEntity, 'id' | 'folio' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
      folio?: string
    }
  ): Promise<ShipmentEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const folio = input.folio?.trim().toUpperCase() || (await allocatePrismaFolio(tx, organizationId, 'DESP'))
        const record = await tx.shipment.create({
          data: {
            organizationId,
            folio,
            orderId: input.orderId,
            orderFolio: input.orderFolio,
            clientId: input.clientId,
            clientCompany: input.clientCompany,
            clientName: input.clientName,
            warehouseId: input.warehouseId,
            warehouseName: input.warehouseName,
            carrier: input.carrier,
            trackingNumber: input.trackingNumber,
            status: input.status,
            shippingDate: new Date(input.shippingDate),
            estimatedDelivery: input.estimatedDelivery ? new Date(input.estimatedDelivery) : null,
            actualDeliveryDate: input.actualDeliveryDate ? new Date(input.actualDeliveryDate) : null,
            address: input.address,
            packages: input.packages,
            notes: input.notes,
            shippedAt: input.shippedAt ? new Date(input.shippedAt) : null,
            deliveredAt: input.deliveredAt ? new Date(input.deliveredAt) : null,
            externalId: input.externalId ?? null,
            externalSource: input.externalSource ?? null,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })

        if (record.externalId && record.externalSource) {
          await tx.externalIdMapping.upsert({
            where: {
              organizationId_entityType_entityId_externalSystem: {
                organizationId,
                entityType: 'shipment',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'shipment',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return record
      })
      return mapPrismaShipment(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const folio = input.folio?.trim().toUpperCase() || nextFolio(organizationId, 'DESP')
    const entity: ShipmentEntity = {
      ...input,
      id: crypto.randomUUID(),
      folio,
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.shipments = [entity, ...(db.shipments || [])]
    persistDb(db)
    return entity
  }

  async updateShipment(
    organizationId: string,
    id: string,
    patch: Partial<ShipmentEntity>
  ): Promise<ShipmentEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.shipment.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined

      const updated = await prisma.shipment.update({
        where: { id },
        data: {
          ...(patch.warehouseId !== undefined ? { warehouseId: patch.warehouseId } : {}),
          ...(patch.warehouseName !== undefined ? { warehouseName: patch.warehouseName } : {}),
          ...(patch.carrier !== undefined ? { carrier: patch.carrier } : {}),
          ...(patch.trackingNumber !== undefined ? { trackingNumber: patch.trackingNumber } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.estimatedDelivery !== undefined
            ? { estimatedDelivery: patch.estimatedDelivery ? new Date(patch.estimatedDelivery) : null }
            : {}),
          ...(patch.actualDeliveryDate !== undefined
            ? { actualDeliveryDate: patch.actualDeliveryDate ? new Date(patch.actualDeliveryDate) : null }
            : {}),
          ...(patch.address !== undefined ? { address: patch.address } : {}),
          ...(patch.packages !== undefined ? { packages: patch.packages } : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
          ...(patch.shippedAt !== undefined
            ? { shippedAt: patch.shippedAt ? new Date(patch.shippedAt) : null }
            : {}),
          ...(patch.deliveredAt !== undefined
            ? { deliveredAt: patch.deliveredAt ? new Date(patch.deliveredAt) : null }
            : {}),
          ...(patch.externalId !== undefined ? { externalId: patch.externalId } : {}),
          ...(patch.externalSource !== undefined ? { externalSource: patch.externalSource } : {}),
          ...(patch.externalSyncedAt !== undefined
            ? { externalSyncedAt: patch.externalSyncedAt ? new Date(patch.externalSyncedAt) : null }
            : {}),
        },
      })
      return mapPrismaShipment(updated)
    }

    const db = readDb()
    const list = db.shipments || []
    const idx = list.findIndex((s) => s.organizationId === organizationId && s.id === id && !s.deletedAt)
    if (idx < 0) return undefined
    const updated: ShipmentEntity = {
      ...list[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    list[idx] = updated
    db.shipments = list
    persistDb(db)
    return updated
  }

  async softDeleteShipment(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.shipment.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }

    const db = readDb()
    const list = db.shipments || []
    const idx = list.findIndex((s) => s.organizationId === organizationId && s.id === id && !s.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now }
    db.shipments = list
    persistDb(db)
    return true
  }
}
