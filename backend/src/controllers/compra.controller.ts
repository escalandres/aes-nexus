import type { Request, Response } from 'express'
import { z } from 'zod'
import { CompraService } from '../services/compra.service.ts'
import { externalReferenceInputSchema, parsePaginationQuery } from '../validators/common.validator.ts'

const currencyEnum = z.enum(['MXN', 'USD', 'EUR', 'VES', 'COP', 'BRL'])

const externalSourceSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9][a-z0-9_.-]*$/, 'Solo minúsculas, números, guion, punto o guion bajo.')

const lineItemSchema = z.object({
  productId: z.string().uuid().nullable().optional(),
  sku: z.string().trim().max(64).nullable().optional(),
  name: z.string().trim().min(1).max(200),
  quantity: z.number().positive(),
  unitPrice: z.number().min(0),
  discountPct: z.number().min(0).max(100).optional(),
  taxRate: z.number().min(0).max(100).optional(),
  receivedQty: z.number().min(0).optional(),
})

// --- Requisitions ---
const requisitionPriorityEnum = z.enum(['Baja', 'Normal', 'Media', 'Alta', 'Urgente'])
const requisitionStatusEnum = z.enum(['Pendiente', 'Aprobada', 'Convertida a OC', 'Rechazada'])

const createRequisitionSchema = externalReferenceInputSchema.extend({
  folio: z.string().trim().min(1).max(30).optional(),
  requestDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  requesterName: z.string().trim().min(1).max(150),
  departmentId: z.string().uuid().nullable().optional(),
  departmentName: z.string().trim().max(140).nullable().optional(),
  warehouseId: z.string().uuid().nullable().optional(),
  warehouseName: z.string().trim().max(180).nullable().optional(),
  priority: requisitionPriorityEnum.optional(),
  status: requisitionStatusEnum.optional(),
  neededBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  currency: currencyEnum.optional(),
  items: z.array(lineItemSchema).min(1),
  notes: z.string().max(2000).nullable().optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

const updateRequisitionSchema = createRequisitionSchema.partial()

const updateRequisitionStatusSchema = z.object({
  status: requisitionStatusEnum,
  note: z.string().max(1000).optional(),
})

const convertRequisitionToOrderSchema = z.object({
  supplierId: z.string().uuid().nullable().optional(),
  supplierName: z.string().trim().min(1).max(180),
  warehouseId: z.string().uuid().nullable().optional(),
  expectedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  currency: currencyEnum.optional(),
  exchangeRate: z.number().positive().optional(),
  notes: z.string().max(2000).nullable().optional(),
})

// --- Purchase Orders ---
const purchaseOrderStatusEnum = z.enum([
  'Borrador',
  'Emitida',
  'Aprobada',
  'Parcial',
  'Recibida',
  'Cancelada',
])

const createCompraSchema = externalReferenceInputSchema.extend({
  folio: z.string().trim().min(1).max(30).optional(),
  requisitionId: z.string().uuid().nullable().optional(),
  supplierId: z.string().uuid().nullable().optional(),
  supplierName: z.string().trim().min(1).max(180),
  warehouseId: z.string().uuid().nullable().optional(),
  warehouseName: z.string().trim().max(180).nullable().optional(),
  orderDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  expectedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  status: purchaseOrderStatusEnum.optional(),
  currency: currencyEnum.optional(),
  exchangeRate: z.number().positive().optional(),
  items: z.array(lineItemSchema).min(1),
  notes: z.string().max(2000).nullable().optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

const updateCompraSchema = createCompraSchema.partial()

const updateCompraStatusSchema = z.object({
  status: purchaseOrderStatusEnum,
})

// --- Receptions ---
const receptionLineSchema = z.object({
  productId: z.string().uuid().nullable().optional(),
  sku: z.string().trim().max(64).nullable().optional(),
  name: z.string().trim().min(1).max(200),
  orderedQty: z.number().min(0).optional(),
  receivedQty: z.number().min(0),
  unitCost: z.number().min(0).optional(),
})

const createReceptionSchema = externalReferenceInputSchema.extend({
  folio: z.string().trim().min(1).max(30).optional(),
  purchaseOrderId: z.string().uuid(),
  warehouseId: z.string().uuid().nullable().optional(),
  receivedBy: z.string().trim().min(1).max(150).optional(),
  receivedAt: z.string().max(40).optional(),
  status: z.enum(['Parcial', 'Completada', 'Cancelada']).optional(),
  lines: z.array(receptionLineSchema).min(1),
  notes: z.string().max(2000).nullable().optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

// --- Supplier Bills ---
const supplierBillStatusEnum = z.enum(['Pendiente', 'Parcial', 'Pagada', 'Vencida', 'Cancelada'])

const createSupplierBillSchema = externalReferenceInputSchema.extend({
  folio: z.string().trim().min(1).max(40).optional(),
  supplierInvoiceRef: z.string().trim().max(80).nullable().optional(),
  purchaseOrderId: z.string().uuid().nullable().optional(),
  supplierId: z.string().uuid().nullable().optional(),
  supplierName: z.string().trim().min(1).max(180),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: supplierBillStatusEnum.optional(),
  currency: currencyEnum.optional(),
  exchangeRate: z.number().positive().optional(),
  paidAmount: z.number().min(0).optional(),
  paymentMethod: z.string().trim().min(1).max(60).optional(),
  items: z.array(lineItemSchema).min(1),
  notes: z.string().max(2000).nullable().optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

const updateSupplierBillSchema = createSupplierBillSchema.partial()

const createBillFromOrderSchema = z.object({
  supplierInvoiceRef: z.string().trim().max(80).nullable().optional(),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  paymentMethod: z.string().trim().min(1).max(60).optional(),
  paidAmount: z.number().min(0).optional(),
  notes: z.string().max(2000).nullable().optional(),
})

const cancelBillSchema = z.object({
  note: z.string().max(1000).optional(),
})

// --- Supplier Returns ---
const supplierReturnStatusEnum = z.enum([
  'Borrador',
  'Solicitada',
  'Autorizada por proveedor',
  'Enviada a proveedor',
  'Acreditada / compensada',
  'Cancelada',
])

const returnLineSchema = z.object({
  id: z.string().max(64).optional(),
  sku: z.string().trim().max(64).nullable().optional(),
  name: z.string().trim().min(1).max(200),
  quantity: z.number().positive(),
  unitAmount: z.number().min(0),
  taxRate: z.number().min(0).max(100).optional(),
  unitOfMeasure: z.string().trim().max(24).optional(),
  condition: z.string().trim().max(120).optional(),
  disposition: z.string().trim().max(120).optional(),
})

const createSupplierReturnSchema = externalReferenceInputSchema.extend({
  returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  purchaseOrderId: z.string().uuid().nullable().optional(),
  billId: z.string().uuid().nullable().optional(),
  supplierId: z.string().uuid().nullable().optional(),
  supplierName: z.string().trim().min(1).max(180),
  warehouseId: z.string().uuid().nullable().optional(),
  reason: z.string().trim().min(1).max(250),
  resolution: z.string().trim().min(1).max(250),
  status: supplierReturnStatusEnum.optional(),
  currency: currencyEnum.optional(),
  rmaSupplierCode: z.string().trim().max(60).nullable().optional(),
  creditNoteFolio: z.string().trim().max(40).nullable().optional(),
  items: z.array(returnLineSchema).min(1),
  notes: z.string().max(2000).nullable().optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

const updateSupplierReturnSchema = externalReferenceInputSchema.extend({
  warehouseId: z.string().uuid().nullable().optional(),
  reason: z.string().trim().min(1).max(250).optional(),
  resolution: z.string().trim().min(1).max(250).optional(),
  currency: currencyEnum.optional(),
  rmaSupplierCode: z.string().trim().max(60).nullable().optional(),
  creditNoteFolio: z.string().trim().max(40).nullable().optional(),
  items: z.array(returnLineSchema).min(1).optional(),
  notes: z.string().max(2000).nullable().optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

const transitionSupplierReturnSchema = z.object({
  action: z.enum(['transition', 'request_approval', 'approve', 'reject_approval']).optional(),
  targetStatus: supplierReturnStatusEnum.optional(),
  note: z.string().max(1000).optional(),
  creditNoteFolio: z.string().trim().max(40).optional(),
  rmaSupplierCode: z.string().trim().max(60).optional(),
})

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

function queryString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

export class CompraController {
  private readonly compraService = new CompraService()

  // --- Summary ---
  getSummary = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.compraService.getSummary(req.tenantContext!))
  }

  // --- Requisitions ---
  listRequisitions = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const filters = {
      status: queryString(req.query.status),
      priority: queryString(req.query.priority),
      departmentId: queryString(req.query.departmentId),
    }
    res.json(await this.compraService.listRequisitions(req.tenantContext!, query, filters))
  }

  getRequisitionById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.compraService.getRequisition(req.tenantContext!, String(req.params.id)))
  }

  createRequisition = async (req: Request, res: Response): Promise<void> => {
    const body = createRequisitionSchema.parse(req.body)
    const created = await this.compraService.createRequisition(
      req.tenantContext!,
      normalizeExternalPayload(body)
    )
    res.status(201).json(created)
  }

  updateRequisition = async (req: Request, res: Response): Promise<void> => {
    const body = updateRequisitionSchema.parse(req.body)
    const updated = await this.compraService.updateRequisition(
      req.tenantContext!,
      String(req.params.id),
      normalizeExternalPayload(body)
    )
    res.json(updated)
  }

  updateRequisitionStatus = async (req: Request, res: Response): Promise<void> => {
    const body = updateRequisitionStatusSchema.parse(req.body)
    const updated = await this.compraService.updateRequisitionStatus(
      req.tenantContext!,
      String(req.params.id),
      body.status,
      body.note
    )
    res.json(updated)
  }

  convertRequisitionToOrder = async (req: Request, res: Response): Promise<void> => {
    const body = convertRequisitionToOrderSchema.parse(req.body)
    const result = await this.compraService.convertRequisitionToOrder(
      req.tenantContext!,
      String(req.params.id),
      body
    )
    res.status(201).json(result)
  }

  deleteRequisition = async (req: Request, res: Response): Promise<void> => {
    await this.compraService.deleteRequisition(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Purchase Orders ---
  list = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const filters = {
      status: queryString(req.query.status),
      supplierId: queryString(req.query.supplierId),
    }
    res.json(await this.compraService.listCompras(req.tenantContext!, query, filters))
  }

  getById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.compraService.getCompra(req.tenantContext!, String(req.params.id)))
  }

  getByExternal = async (req: Request, res: Response): Promise<void> => {
    const externalSource = externalSourceSlugSchema.parse(String(req.params.externalSource))
    const externalId = z.string().trim().min(1).max(120).parse(String(req.params.externalId))
    res.json(
      await this.compraService.getCompraByExternal(
        req.tenantContext!,
        externalSource,
        externalId
      )
    )
  }

  create = async (req: Request, res: Response): Promise<void> => {
    const body = createCompraSchema.parse(req.body)
    const created = await this.compraService.createCompra(
      req.tenantContext!,
      normalizeExternalPayload(body)
    )
    res.status(201).json(created)
  }

  update = async (req: Request, res: Response): Promise<void> => {
    const body = updateCompraSchema.parse(req.body)
    const updated = await this.compraService.updateCompra(
      req.tenantContext!,
      String(req.params.id),
      normalizeExternalPayload(body)
    )
    res.json(updated)
  }

  updateStatus = async (req: Request, res: Response): Promise<void> => {
    const body = updateCompraStatusSchema.parse(req.body)
    const updated = await this.compraService.updateCompraStatus(
      req.tenantContext!,
      String(req.params.id),
      body.status
    )
    res.json(updated)
  }

  delete = async (req: Request, res: Response): Promise<void> => {
    await this.compraService.deleteCompra(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Receptions ---
  listReceptions = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const filters = {
      purchaseOrderId: queryString(req.query.purchaseOrderId),
      warehouseId: queryString(req.query.warehouseId),
      status: queryString(req.query.status),
    }
    res.json(await this.compraService.listReceptions(req.tenantContext!, query, filters))
  }

  getReceptionById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.compraService.getReception(req.tenantContext!, String(req.params.id)))
  }

  createReception = async (req: Request, res: Response): Promise<void> => {
    const body = createReceptionSchema.parse(req.body)
    const created = await this.compraService.createReception(
      req.tenantContext!,
      normalizeExternalPayload(body)
    )
    res.status(201).json(created)
  }

  deleteReception = async (req: Request, res: Response): Promise<void> => {
    await this.compraService.deleteReception(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Supplier Bills ---
  listBills = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const filters = {
      status: queryString(req.query.status),
      supplierId: queryString(req.query.supplierId),
      purchaseOrderId: queryString(req.query.purchaseOrderId),
    }
    res.json(await this.compraService.listBills(req.tenantContext!, query, filters))
  }

  getBillById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.compraService.getBill(req.tenantContext!, String(req.params.id)))
  }

  createBill = async (req: Request, res: Response): Promise<void> => {
    const body = createSupplierBillSchema.parse(req.body)
    const created = await this.compraService.createBill(
      req.tenantContext!,
      normalizeExternalPayload(body)
    )
    res.status(201).json(created)
  }

  createBillFromOrder = async (req: Request, res: Response): Promise<void> => {
    const body = createBillFromOrderSchema.parse(req.body ?? {})
    const created = await this.compraService.createBillFromOrder(
      req.tenantContext!,
      String(req.params.id),
      body
    )
    res.status(201).json(created)
  }

  updateBill = async (req: Request, res: Response): Promise<void> => {
    const body = updateSupplierBillSchema.parse(req.body)
    const updated = await this.compraService.updateBill(
      req.tenantContext!,
      String(req.params.id),
      normalizeExternalPayload(body)
    )
    res.json(updated)
  }

  cancelBill = async (req: Request, res: Response): Promise<void> => {
    const body = cancelBillSchema.parse(req.body ?? {})
    const updated = await this.compraService.cancelBill(
      req.tenantContext!,
      String(req.params.id),
      body.note
    )
    res.json(updated)
  }

  deleteBill = async (req: Request, res: Response): Promise<void> => {
    await this.compraService.deleteBill(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Supplier Returns ---
  listSupplierReturns = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const filters = {
      status: queryString(req.query.status),
      supplierId: queryString(req.query.supplierId),
      approvalStatus: queryString(req.query.approvalStatus),
    }
    res.json(await this.compraService.listSupplierReturns(req.tenantContext!, query, filters))
  }

  getSupplierReturnById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.compraService.getSupplierReturn(req.tenantContext!, String(req.params.id)))
  }

  createSupplierReturn = async (req: Request, res: Response): Promise<void> => {
    const body = createSupplierReturnSchema.parse(req.body)
    const created = await this.compraService.createSupplierReturn(
      req.tenantContext!,
      normalizeExternalPayload(body)
    )
    res.status(201).json(created)
  }

  updateSupplierReturn = async (req: Request, res: Response): Promise<void> => {
    const body = updateSupplierReturnSchema.parse(req.body)
    const updated = await this.compraService.updateSupplierReturn(
      req.tenantContext!,
      String(req.params.id),
      normalizeExternalPayload(body)
    )
    res.json(updated)
  }

  transitionSupplierReturn = async (req: Request, res: Response): Promise<void> => {
    const body = transitionSupplierReturnSchema.parse(req.body)
    const updated = await this.compraService.transitionSupplierReturn(
      req.tenantContext!,
      String(req.params.id),
      body
    )
    res.json(updated)
  }

  deleteSupplierReturn = async (req: Request, res: Response): Promise<void> => {
    await this.compraService.deleteSupplierReturn(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }
}
