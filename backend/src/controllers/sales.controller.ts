import type { Request, Response } from 'express'
import { z } from 'zod'
import { SalesService } from '../services/sales.service.ts'
import { externalReferenceInputSchema, parsePaginationQuery } from '../validators/common.validator.ts'

const currencyEnum = z.enum(['MXN', 'USD', 'EUR', 'VES', 'COP', 'BRL'])

const lineItemSchema = z.object({
  productId: z.string().max(64).nullable().optional(),
  sku: z.string().max(64).nullable().optional(),
  name: z.string().trim().min(1).max(200),
  quantity: z.number().positive(),
  unitPrice: z.number().min(0),
  discountPct: z.number().min(0).max(100).optional(),
  taxRate: z.number().min(0).max(100).optional(),
})

const createCatalogItemSchema = externalReferenceInputSchema.extend({
  sku: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(200),
  itemType: z.enum(['Producto', 'Servicio']),
  category: z.string().trim().min(1).max(80),
  unit: z.string().max(32).optional(),
  unitPrice: z.number().min(0),
  costPrice: z.number().min(0).optional(),
  taxRate: z.number().min(0).max(100).optional(),
  currency: currencyEnum.optional(),
  billingModel: z.enum(['Único', 'Recurrente']).optional(),
  status: z.enum(['Activo', 'Inactivo']).optional(),
  trackInventory: z.boolean().optional(),
  description: z.string().max(2000).nullable().optional(),
})

const updateCatalogItemSchema = createCatalogItemSchema.partial()

const quoteStatusEnum = z.enum(['Borrador', 'Enviada', 'Aprobada', 'Rechazada', 'Vencida'])

const createQuoteSchema = externalReferenceInputSchema.extend({
  clientId: z.string().max(64).nullable().optional(),
  clientName: z.string().trim().min(1).max(180),
  issueDate: z.string().max(24).optional(),
  validUntil: z.string().trim().min(4).max(24),
  status: quoteStatusEnum.optional(),
  currency: currencyEnum.optional(),
  exchangeRate: z.number().positive().optional(),
  items: z.array(lineItemSchema).min(1),
  notes: z.string().max(2000).nullable().optional(),
})

const updateQuoteSchema = createQuoteSchema.partial()

const updateQuoteStatusSchema = z.object({
  status: quoteStatusEnum,
})

const orderStatusEnum = z.enum([
  'Pendiente',
  'Confirmado',
  'En preparación',
  'Enviado',
  'Entregado',
  'Cancelado',
])

const createOrderSchema = externalReferenceInputSchema.extend({
  quoteId: z.string().max(64).nullable().optional(),
  clientId: z.string().max(64).nullable().optional(),
  clientName: z.string().trim().min(1).max(180),
  orderDate: z.string().max(24).optional(),
  deliveryDate: z.string().max(24).nullable().optional(),
  status: orderStatusEnum.optional(),
  currency: currencyEnum.optional(),
  exchangeRate: z.number().positive().optional(),
  items: z.array(lineItemSchema).min(1),
  notes: z.string().max(2000).nullable().optional(),
})

const updateOrderSchema = createOrderSchema.omit({ quoteId: true, status: true }).partial()

const updateOrderStatusSchema = z.object({
  status: orderStatusEnum,
})

const invoiceStatusEnum = z.enum([
  'Borrador',
  'Emitida',
  'Pendiente',
  'Parcial',
  'Pagada',
  'Vencida',
  'Cancelada',
])

const billingModeEnum = z.enum(['Fiscal', 'Interna', 'Remisión', 'Anticipo'])

const convertOrderToInvoiceSchema = z.object({
  billingMode: billingModeEnum.optional(),
  dueDate: z.string().max(24).optional(),
  paymentMethod: z.string().trim().min(1).max(60).optional(),
  stampCfdi: z.boolean().optional(),
  notes: z.string().max(2000).nullable().optional(),
})

const createInvoiceSchema = externalReferenceInputSchema.extend({
  orderId: z.string().max(64).nullable().optional(),
  clientId: z.string().max(64).nullable().optional(),
  clientName: z.string().trim().min(1).max(180),
  issueDate: z.string().max(24).optional(),
  dueDate: z.string().trim().min(4).max(24),
  status: invoiceStatusEnum.optional(),
  billingMode: billingModeEnum.optional(),
  cfdiUuid: z.string().max(36).nullable().optional(),
  stampCfdi: z.boolean().optional(),
  currency: currencyEnum.optional(),
  exchangeRate: z.number().positive().optional(),
  paidAmount: z.number().min(0).optional(),
  paymentMethod: z.string().trim().min(1).max(60).optional(),
  items: z.array(lineItemSchema).min(1),
  notes: z.string().max(2000).nullable().optional(),
})

const updateInvoiceSchema = createInvoiceSchema
  .omit({ orderId: true, clientId: true, clientName: true, issueDate: true, stampCfdi: true, currency: true, exchangeRate: true })
  .partial()

const cancelInvoiceSchema = z.object({
  reason: z.string().trim().max(500).optional(),
})

const returnLineItemSchema = z.object({
  id: z.string().max(64).optional(),
  sku: z.string().max(64).nullable().optional(),
  name: z.string().trim().min(1).max(200),
  quantity: z.number().positive(),
  unitAmount: z.number().min(0),
  taxRate: z.number().min(0).max(100).optional(),
  unitOfMeasure: z.string().max(32).optional(),
  condition: z.string().max(60).optional(),
  disposition: z.string().max(60).optional(),
})

const returnStatusEnum = z.enum([
  'Solicitada',
  'En tránsito a almacén',
  'Recibida en almacén',
  'Nota de crédito emitida',
  'Rechazada',
])

const createCustomerReturnSchema = externalReferenceInputSchema.extend({
  returnDate: z.string().max(24).optional(),
  orderId: z.string().max(64).nullable().optional(),
  orderFolio: z.string().max(30).nullable().optional(),
  invoiceId: z.string().max(64).nullable().optional(),
  invoiceFolio: z.string().max(30).nullable().optional(),
  clientId: z.string().max(64).nullable().optional(),
  clientName: z.string().trim().min(1).max(180),
  warehouseId: z.string().max(64).nullable().optional(),
  warehouseName: z.string().max(180).nullable().optional(),
  reason: z.string().trim().min(1).max(80),
  resolution: z.string().trim().min(1).max(60),
  currency: currencyEnum.optional(),
  items: z.array(returnLineItemSchema).min(1),
  notes: z.string().max(2000).nullable().optional(),
})

const updateCustomerReturnSchema = z
  .object({
    warehouseId: z.string().max(64).nullable().optional(),
    warehouseName: z.string().max(180).nullable().optional(),
    reason: z.string().trim().min(1).max(80).optional(),
    resolution: z.string().trim().min(1).max(60).optional(),
    currency: currencyEnum.optional(),
    items: z.array(returnLineItemSchema).min(1).optional(),
    notes: z.string().max(2000).nullable().optional(),
    creditNoteFolio: z.string().max(40).nullable().optional(),
  })
  .merge(externalReferenceInputSchema.partial())

const transitionCustomerReturnSchema = z.object({
  action: z.enum(['transition', 'request_approval', 'approve', 'reject_approval']).optional(),
  targetStatus: returnStatusEnum.optional(),
  note: z.string().max(2000).optional(),
  creditNoteFolio: z.string().max(40).optional(),
})

function optQueryStr(val: unknown): string | undefined {
  return typeof val === 'string' && val.trim() ? val.trim() : undefined
}

export class SalesController {
  private readonly salesService = new SalesService()

  // --- Summary ---
  getSummary = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.salesService.getSummary(req.tenantContext!))
  }

  // --- Catalog ---
  listCatalog = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    res.json(
      await this.salesService.listCatalog(req.tenantContext!, query, {
        status: optQueryStr(req.query.status),
        itemType: optQueryStr(req.query.itemType),
        category: optQueryStr(req.query.category),
      })
    )
  }

  getCatalogItem = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.salesService.getCatalogItem(req.tenantContext!, String(req.params.id)))
  }

  createCatalogItem = async (req: Request, res: Response): Promise<void> => {
    const body = createCatalogItemSchema.parse(req.body)
    res.status(201).json(await this.salesService.createCatalogItem(req.tenantContext!, body))
  }

  updateCatalogItem = async (req: Request, res: Response): Promise<void> => {
    const body = updateCatalogItemSchema.parse(req.body)
    res.json(await this.salesService.updateCatalogItem(req.tenantContext!, String(req.params.id), body))
  }

  deleteCatalogItem = async (req: Request, res: Response): Promise<void> => {
    await this.salesService.deleteCatalogItem(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Quotes ---
  listQuotes = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    res.json(
      await this.salesService.listQuotes(req.tenantContext!, query, {
        status: optQueryStr(req.query.status),
        clientId: optQueryStr(req.query.clientId),
      })
    )
  }

  getQuote = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.salesService.getQuote(req.tenantContext!, String(req.params.id)))
  }

  createQuote = async (req: Request, res: Response): Promise<void> => {
    const body = createQuoteSchema.parse(req.body)
    res.status(201).json(await this.salesService.createQuote(req.tenantContext!, body))
  }

  updateQuote = async (req: Request, res: Response): Promise<void> => {
    const body = updateQuoteSchema.parse(req.body)
    res.json(await this.salesService.updateQuote(req.tenantContext!, String(req.params.id), body))
  }

  updateQuoteStatus = async (req: Request, res: Response): Promise<void> => {
    const body = updateQuoteStatusSchema.parse(req.body)
    res.json(await this.salesService.updateQuoteStatus(req.tenantContext!, String(req.params.id), body.status))
  }

  convertQuoteToOrder = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.salesService.convertQuoteToOrder(req.tenantContext!, String(req.params.id)))
  }

  deleteQuote = async (req: Request, res: Response): Promise<void> => {
    await this.salesService.deleteQuote(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Orders ---
  listOrders = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    res.json(
      await this.salesService.listOrders(req.tenantContext!, query, {
        status: optQueryStr(req.query.status),
        clientId: optQueryStr(req.query.clientId),
      })
    )
  }

  getOrder = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.salesService.getOrder(req.tenantContext!, String(req.params.id)))
  }

  createOrder = async (req: Request, res: Response): Promise<void> => {
    const body = createOrderSchema.parse(req.body)
    res.status(201).json(await this.salesService.createOrder(req.tenantContext!, body))
  }

  updateOrder = async (req: Request, res: Response): Promise<void> => {
    const body = updateOrderSchema.parse(req.body)
    res.json(await this.salesService.updateOrder(req.tenantContext!, String(req.params.id), body))
  }

  updateOrderStatus = async (req: Request, res: Response): Promise<void> => {
    const body = updateOrderStatusSchema.parse(req.body)
    res.json(await this.salesService.updateOrderStatus(req.tenantContext!, String(req.params.id), body.status))
  }

  convertOrderToInvoice = async (req: Request, res: Response): Promise<void> => {
    const body = convertOrderToInvoiceSchema.parse(req.body ?? {})
    res
      .status(201)
      .json(await this.salesService.convertOrderToInvoice(req.tenantContext!, String(req.params.id), body))
  }

  deleteOrder = async (req: Request, res: Response): Promise<void> => {
    await this.salesService.deleteOrder(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Invoices ---
  listInvoices = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    res.json(
      await this.salesService.listInvoices(req.tenantContext!, query, {
        status: optQueryStr(req.query.status),
        clientId: optQueryStr(req.query.clientId),
        orderId: optQueryStr(req.query.orderId),
        billingMode: optQueryStr(req.query.billingMode),
      })
    )
  }

  getInvoice = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.salesService.getInvoice(req.tenantContext!, String(req.params.id)))
  }

  createInvoice = async (req: Request, res: Response): Promise<void> => {
    const body = createInvoiceSchema.parse(req.body)
    res.status(201).json(await this.salesService.createInvoice(req.tenantContext!, body))
  }

  updateInvoice = async (req: Request, res: Response): Promise<void> => {
    const body = updateInvoiceSchema.parse(req.body)
    res.json(await this.salesService.updateInvoice(req.tenantContext!, String(req.params.id), body))
  }

  stampInvoice = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.salesService.stampInvoice(req.tenantContext!, String(req.params.id)))
  }

  cancelInvoice = async (req: Request, res: Response): Promise<void> => {
    const body = cancelInvoiceSchema.parse(req.body ?? {})
    res.json(await this.salesService.cancelInvoice(req.tenantContext!, String(req.params.id), body.reason))
  }

  deleteInvoice = async (req: Request, res: Response): Promise<void> => {
    await this.salesService.deleteInvoice(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Customer Returns ---
  listCustomerReturns = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    res.json(
      await this.salesService.listCustomerReturns(req.tenantContext!, query, {
        status: optQueryStr(req.query.status),
        clientId: optQueryStr(req.query.clientId),
        approvalStatus: optQueryStr(req.query.approvalStatus),
      })
    )
  }

  getCustomerReturn = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.salesService.getCustomerReturn(req.tenantContext!, String(req.params.id)))
  }

  createCustomerReturn = async (req: Request, res: Response): Promise<void> => {
    const body = createCustomerReturnSchema.parse(req.body)
    res.status(201).json(await this.salesService.createCustomerReturn(req.tenantContext!, body))
  }

  updateCustomerReturn = async (req: Request, res: Response): Promise<void> => {
    const body = updateCustomerReturnSchema.parse(req.body)
    res.json(await this.salesService.updateCustomerReturn(req.tenantContext!, String(req.params.id), body))
  }

  transitionCustomerReturn = async (req: Request, res: Response): Promise<void> => {
    const body = transitionCustomerReturnSchema.parse(req.body)
    res.json(
      await this.salesService.transitionCustomerReturn(req.tenantContext!, String(req.params.id), body)
    )
  }

  deleteCustomerReturn = async (req: Request, res: Response): Promise<void> => {
    await this.salesService.deleteCustomerReturn(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }
}
