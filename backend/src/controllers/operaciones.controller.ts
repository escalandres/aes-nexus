import type { Request, Response } from 'express'
import { z } from 'zod'
import { OperacionesService } from '../services/operaciones.service.ts'
import { externalReferenceInputSchema, parsePaginationQuery } from '../validators/common.validator.ts'

const externalSourceSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9][a-z0-9_.-]*$/, 'Solo minúsculas, números, guion, punto o guion bajo.')

const externalIdParamSchema = z.string().trim().min(1).max(120)
const refIdSchema = z.string().trim().min(1).max(64)

function normalizeExternalPayload<
  T extends {
    externalId?: string | null
    external_id?: string | null
    externalSource?: string | null
    external_source?: string | null
  },
>(body: T) {
  const { external_id, external_source, ...rest } = body
  const resolvedExternalId = body.externalId !== undefined ? body.externalId : external_id
  const resolvedExternalSource =
    body.externalSource !== undefined ? body.externalSource : external_source
  return {
    ...rest,
    ...(resolvedExternalId !== undefined ? { externalId: resolvedExternalId } : {}),
    ...(resolvedExternalSource !== undefined ? { externalSource: resolvedExternalSource } : {}),
  }
}

// --- Warehouses ---
const createWarehouseSchema = externalReferenceInputSchema.extend({
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(180),
  locationId: refIdSchema.nullable().optional(),
  locationType: z.string().trim().max(80).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  state: z.string().trim().max(120).nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  capacityPercentage: z.number().int().min(0).max(100).optional(),
  isDefault: z.boolean().optional(),
  active: z.boolean().optional(),
  manager: z.string().trim().max(150).nullable().optional(),
  status: z.enum(['Activo', 'Inactivo']).optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

const updateWarehouseSchema = createWarehouseSchema.partial()

// --- Inventory ---
const createInventoryItemSchema = externalReferenceInputSchema.extend({
  productId: refIdSchema,
  sku: z.string().trim().min(1).max(64).optional(),
  productName: z.string().trim().max(200).nullable().optional(),
  category: z.string().trim().max(100).nullable().optional(),
  warehouseId: refIdSchema,
  warehouseName: z.string().trim().max(180).nullable().optional(),
  stockQuantity: z.number().min(0).optional(),
  reservedQuantity: z.number().min(0).optional(),
  inTransitQuantity: z.number().min(0).optional(),
  minStock: z.number().min(0).optional(),
  thresholdSource: z.string().trim().min(1).max(30).optional(),
  unitCost: z.number().min(0).optional(),
  unitOfMeasure: z.string().trim().min(1).max(32).optional(),
  locationBin: z.string().trim().max(80).nullable().optional(),
  initialMovementReason: z.string().trim().max(300).optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

const updateInventoryItemSchema = createInventoryItemSchema
  .omit({ productId: true, warehouseId: true, initialMovementReason: true })
  .partial()

const adjustStockSchema = z.object({
  type: z.enum(['Ajuste positivo', 'Ajuste negativo', 'Ajuste']).default('Ajuste'),
  quantity: z.number().finite(),
  deltaQuantity: z.number().finite().optional(),
  reason: z.string().trim().min(2).max(500),
  referenceDoc: z.string().trim().max(80).nullable().optional(),
})

const updateThresholdSchema = z.object({
  minStock: z.number().min(0),
  thresholdSource: z.string().trim().min(1).max(30).optional(),
})

// --- Stock Movements ---
const movementTypeEnum = z.enum(['Entrada', 'Salida', 'Transferencia', 'Ajuste'])

const createMovementSchema = externalReferenceInputSchema.extend({
  folio: z.string().trim().min(1).max(30).optional(),
  movementDate: z.string().max(40).optional(),
  productId: refIdSchema,
  sku: z.string().trim().max(64).nullable().optional(),
  productName: z.string().trim().max(200).nullable().optional(),
  warehouseId: refIdSchema,
  targetWarehouseId: refIdSchema.nullable().optional(),
  movementType: movementTypeEnum,
  quantity: z.number().finite().refine((val) => val !== 0, 'La cantidad debe ser distinta de cero.'),
  referenceDoc: z.string().trim().max(80).nullable().optional(),
  reason: z.string().trim().max(500).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  applyInventory: z.boolean().optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

// --- Inventory Transfers ---
const transferItemSchema = z.object({
  inventoryItemId: refIdSchema.nullable().optional(),
  productId: refIdSchema,
  sku: z.string().trim().max(64).optional(),
  name: z.string().trim().max(200).optional(),
  unitOfMeasure: z.string().trim().max(32).optional(),
  quantity: z.number().positive(),
  unitCost: z.number().min(0).optional(),
  sourceBin: z.string().trim().max(80).nullable().optional(),
  targetBin: z.string().trim().max(80).nullable().optional(),
})

const createTransferSchema = externalReferenceInputSchema.extend({
  folio: z.string().trim().min(1).max(30).optional(),
  transferDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  expectedArrival: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  fromWarehouseId: refIdSchema,
  toWarehouseId: refIdSchema,
  mode: z.enum(['immediate', 'in_transit']).optional(),
  transferMode: z.string().trim().max(40).optional(),
  carrierOrMethod: z.string().trim().max(120).optional(),
  responsibleUser: z.string().trim().max(150).optional(),
  items: z.array(transferItemSchema).min(1),
  notes: z.string().max(2000).nullable().optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

const transferNoteSchema = z.object({
  note: z.string().max(1000).optional(),
})

// --- Receive Purchase Order (Compras operational wrapper) ---
const receivePurchaseLineSchema = z.object({
  productId: refIdSchema.nullable().optional(),
  sku: z.string().trim().max(64).nullable().optional(),
  name: z.string().trim().min(1).max(200),
  orderedQty: z.number().min(0).optional(),
  receivedQty: z.number().min(0),
  unitCost: z.number().min(0).optional(),
})

const receivePurchaseOrderSchema = externalReferenceInputSchema.extend({
  folio: z.string().trim().min(1).max(30).optional(),
  warehouseId: refIdSchema.nullable().optional(),
  receivedBy: z.string().trim().min(1).max(150).optional(),
  receivedAt: z.string().max(40).optional(),
  status: z.enum(['Parcial', 'Completada', 'Cancelada']).optional(),
  lines: z.array(receivePurchaseLineSchema).min(1),
  notes: z.string().max(2000).nullable().optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

// --- Shipments ---
const shipmentStatusEnum = z.enum(['Preparando', 'En ruta', 'Entregado', 'Devuelto'])

const createShipmentSchema = externalReferenceInputSchema.extend({
  folio: z.string().trim().min(1).max(30).optional(),
  orderId: refIdSchema.nullable().optional(),
  orderFolio: z.string().trim().max(40).nullable().optional(),
  clientId: refIdSchema.nullable().optional(),
  clientCompany: z.string().trim().max(180).nullable().optional(),
  clientName: z.string().trim().max(180).nullable().optional(),
  warehouseId: refIdSchema.nullable().optional(),
  warehouseName: z.string().trim().max(180).nullable().optional(),
  carrier: z.string().trim().min(1).max(120),
  trackingNumber: z.string().trim().max(120).nullable().optional(),
  status: shipmentStatusEnum.optional(),
  shippingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  estimatedDelivery: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  actualDeliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  packages: z.number().int().min(1).max(10000).optional(),
  notes: z.string().max(2000).nullable().optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

const updateShipmentSchema = createShipmentSchema.partial()

const updateShipmentStatusSchema = z.object({
  status: shipmentStatusEnum,
  trackingNumber: z.string().trim().max(120).nullable().optional(),
  actualDeliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  note: z.string().max(1000).nullable().optional(),
})

export class OperacionesController {
  private readonly opsService = new OperacionesService()

  // --- Summary ---
  getSummary = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.opsService.getSummary(req.tenantContext!))
  }

  // --- Warehouses ---
  listWarehouses = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined
    res.json(await this.opsService.listWarehouses(req.tenantContext!, query, { status }))
  }

  getWarehouseById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.opsService.getWarehouse(req.tenantContext!, String(req.params.id)))
  }

  getWarehouseByExternal = async (req: Request, res: Response): Promise<void> => {
    const externalSource = externalSourceSlugSchema.parse(String(req.params.externalSource))
    const externalId = externalIdParamSchema.parse(String(req.params.externalId))
    res.json(
      await this.opsService.getWarehouseByExternal(req.tenantContext!, externalSource, externalId)
    )
  }

  createWarehouse = async (req: Request, res: Response): Promise<void> => {
    const body = createWarehouseSchema.parse(req.body)
    res
      .status(201)
      .json(await this.opsService.createWarehouse(req.tenantContext!, normalizeExternalPayload(body)))
  }

  updateWarehouse = async (req: Request, res: Response): Promise<void> => {
    const body = updateWarehouseSchema.parse(req.body)
    res.json(
      await this.opsService.updateWarehouse(
        req.tenantContext!,
        String(req.params.id),
        normalizeExternalPayload(body)
      )
    )
  }

  deleteWarehouse = async (req: Request, res: Response): Promise<void> => {
    await this.opsService.deleteWarehouse(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Inventory ---
  listInventory = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const warehouseId =
      typeof req.query.warehouseId === 'string' && req.query.warehouseId ? req.query.warehouseId : undefined
    const category =
      typeof req.query.category === 'string' && req.query.category ? req.query.category : undefined
    const lowStockOnly = req.query.lowStockOnly === 'true'
    res.json(
      await this.opsService.listInventory(req.tenantContext!, query, {
        warehouseId,
        category,
        lowStockOnly,
      })
    )
  }

  getInventoryById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.opsService.getInventoryItem(req.tenantContext!, String(req.params.id)))
  }

  getInventoryByExternal = async (req: Request, res: Response): Promise<void> => {
    const externalSource = externalSourceSlugSchema.parse(String(req.params.externalSource))
    const externalId = externalIdParamSchema.parse(String(req.params.externalId))
    res.json(
      await this.opsService.getInventoryByExternal(req.tenantContext!, externalSource, externalId)
    )
  }

  createInventory = async (req: Request, res: Response): Promise<void> => {
    const body = createInventoryItemSchema.parse(req.body)
    res
      .status(201)
      .json(await this.opsService.createInventoryItem(req.tenantContext!, normalizeExternalPayload(body)))
  }

  updateInventory = async (req: Request, res: Response): Promise<void> => {
    const body = updateInventoryItemSchema.parse(req.body)
    res.json(
      await this.opsService.updateInventoryItem(
        req.tenantContext!,
        String(req.params.id),
        normalizeExternalPayload(body)
      )
    )
  }

  adjustInventoryStock = async (req: Request, res: Response): Promise<void> => {
    const body = adjustStockSchema.parse(req.body)
    res.json(
      await this.opsService.adjustStock(req.tenantContext!, String(req.params.id), body)
    )
  }

  updateInventoryThreshold = async (req: Request, res: Response): Promise<void> => {
    const body = updateThresholdSchema.parse(req.body)
    res.json(
      await this.opsService.updateThreshold(req.tenantContext!, String(req.params.id), body)
    )
  }

  deleteInventory = async (req: Request, res: Response): Promise<void> => {
    await this.opsService.deleteInventoryItem(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Movements (Kardex) ---
  listMovements = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const movementType =
      typeof req.query.movementType === 'string' && req.query.movementType ? req.query.movementType : undefined
    const warehouseId =
      typeof req.query.warehouseId === 'string' && req.query.warehouseId ? req.query.warehouseId : undefined
    const productId =
      typeof req.query.productId === 'string' && req.query.productId ? req.query.productId : undefined
    res.json(
      await this.opsService.listMovements(req.tenantContext!, query, {
        movementType,
        warehouseId,
        productId,
      })
    )
  }

  getMovementById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.opsService.getMovement(req.tenantContext!, String(req.params.id)))
  }

  getMovementByExternal = async (req: Request, res: Response): Promise<void> => {
    const externalSource = externalSourceSlugSchema.parse(String(req.params.externalSource))
    const externalId = externalIdParamSchema.parse(String(req.params.externalId))
    res.json(
      await this.opsService.getMovementByExternal(req.tenantContext!, externalSource, externalId)
    )
  }

  createMovement = async (req: Request, res: Response): Promise<void> => {
    const body = createMovementSchema.parse(req.body)
    res
      .status(201)
      .json(await this.opsService.createMovement(req.tenantContext!, normalizeExternalPayload(body)))
  }

  // --- Transfers ---
  listTransfers = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined
    const fromWarehouseId =
      typeof req.query.fromWarehouseId === 'string' && req.query.fromWarehouseId
        ? req.query.fromWarehouseId
        : undefined
    const toWarehouseId =
      typeof req.query.toWarehouseId === 'string' && req.query.toWarehouseId
        ? req.query.toWarehouseId
        : undefined
    res.json(
      await this.opsService.listTransfers(req.tenantContext!, query, {
        status,
        fromWarehouseId,
        toWarehouseId,
      })
    )
  }

  getTransferById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.opsService.getTransfer(req.tenantContext!, String(req.params.id)))
  }

  getTransferByExternal = async (req: Request, res: Response): Promise<void> => {
    const externalSource = externalSourceSlugSchema.parse(String(req.params.externalSource))
    const externalId = externalIdParamSchema.parse(String(req.params.externalId))
    res.json(
      await this.opsService.getTransferByExternal(req.tenantContext!, externalSource, externalId)
    )
  }

  createTransfer = async (req: Request, res: Response): Promise<void> => {
    const body = createTransferSchema.parse(req.body)
    res
      .status(201)
      .json(await this.opsService.createTransfer(req.tenantContext!, normalizeExternalPayload(body)))
  }

  completeTransfer = async (req: Request, res: Response): Promise<void> => {
    const body = transferNoteSchema.parse(req.body ?? {})
    res.json(
      await this.opsService.completeTransfer(req.tenantContext!, String(req.params.id), body.note)
    )
  }

  cancelTransfer = async (req: Request, res: Response): Promise<void> => {
    const body = transferNoteSchema.parse(req.body ?? {})
    res.json(
      await this.opsService.cancelTransfer(req.tenantContext!, String(req.params.id), body.note)
    )
  }

  deleteTransfer = async (req: Request, res: Response): Promise<void> => {
    await this.opsService.deleteTransfer(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Operaciones -> Compras ---
  listPurchases = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined
    const supplierId =
      typeof req.query.supplierId === 'string' && req.query.supplierId ? req.query.supplierId : undefined
    const warehouseId =
      typeof req.query.warehouseId === 'string' && req.query.warehouseId ? req.query.warehouseId : undefined
    res.json(
      await this.opsService.listPurchaseOrders(req.tenantContext!, query, {
        status,
        supplierId,
        warehouseId,
      })
    )
  }

  getPurchaseById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.opsService.getPurchaseOrder(req.tenantContext!, String(req.params.id)))
  }

  receivePurchaseOrder = async (req: Request, res: Response): Promise<void> => {
    const body = receivePurchaseOrderSchema.parse(req.body)
    res.status(201).json(
      await this.opsService.receivePurchaseOrder(
        req.tenantContext!,
        String(req.params.id),
        normalizeExternalPayload(body)
      )
    )
  }

  // --- Shipments ---
  listShipments = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined
    const orderId = typeof req.query.orderId === 'string' && req.query.orderId ? req.query.orderId : undefined
    const warehouseId =
      typeof req.query.warehouseId === 'string' && req.query.warehouseId ? req.query.warehouseId : undefined
    res.json(
      await this.opsService.listShipments(req.tenantContext!, query, {
        status,
        orderId,
        warehouseId,
      })
    )
  }

  getShipmentById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.opsService.getShipment(req.tenantContext!, String(req.params.id)))
  }

  getShipmentByExternal = async (req: Request, res: Response): Promise<void> => {
    const externalSource = externalSourceSlugSchema.parse(String(req.params.externalSource))
    const externalId = externalIdParamSchema.parse(String(req.params.externalId))
    res.json(
      await this.opsService.getShipmentByExternal(req.tenantContext!, externalSource, externalId)
    )
  }

  createShipment = async (req: Request, res: Response): Promise<void> => {
    const body = createShipmentSchema.parse(req.body)
    res
      .status(201)
      .json(await this.opsService.createShipment(req.tenantContext!, normalizeExternalPayload(body)))
  }

  updateShipment = async (req: Request, res: Response): Promise<void> => {
    const body = updateShipmentSchema.parse(req.body)
    res.json(
      await this.opsService.updateShipment(
        req.tenantContext!,
        String(req.params.id),
        normalizeExternalPayload(body)
      )
    )
  }

  updateShipmentStatus = async (req: Request, res: Response): Promise<void> => {
    const body = updateShipmentStatusSchema.parse(req.body)
    res.json(
      await this.opsService.updateShipmentStatus(req.tenantContext!, String(req.params.id), body)
    )
  }

  deleteShipment = async (req: Request, res: Response): Promise<void> => {
    await this.opsService.deleteShipment(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }
}
