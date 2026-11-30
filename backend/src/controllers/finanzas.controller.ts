import type { Request, Response } from 'express'
import { z } from 'zod'
import { FinanzasService } from '../services/finanzas.service.ts'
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

// --- Chart of Accounts ---
const chartAccountTypeEnum = z.enum([
  'Activo circulante',
  'Activo no circulante',
  'Pasivo a corto plazo',
  'Pasivo a largo plazo',
  'Capital contable',
  'Ingresos',
  'Costos',
  'Gastos de operación',
  'Gastos financieros',
  'Otros ingresos',
])

const createChartAccountSchema = externalReferenceInputSchema.extend({
  code: z.string().trim().min(4).max(32),
  name: z.string().trim().min(2).max(180),
  type: chartAccountTypeEnum,
  nature: z.enum(['Deudora', 'Acreedora']).optional(),
  balance: z.number().finite().optional(),
  description: z.string().max(1000).nullable().optional(),
  status: z.enum(['Activa', 'Inactiva']).optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

const updateChartAccountSchema = createChartAccountSchema.partial()

// --- Bank Accounts ---
const bankAccountTypeEnum = z.enum(['Cheques / Operativa', 'Concentradora', 'Caja chica'])

const createBankAccountSchema = externalReferenceInputSchema.extend({
  code: z.string().trim().max(30).nullable().optional(),
  bankName: z.string().trim().min(2).max(140),
  accountNumber: z.string().trim().min(1).max(60),
  clabe: z.string().trim().max(24).optional(),
  balance: z.number().finite().optional(),
  currency: z.enum(['MXN', 'USD', 'EUR', 'VES', 'COP', 'BRL']).optional(),
  type: bankAccountTypeEnum.optional(),
  chartAccountId: refIdSchema.nullable().optional(),
  chartAccountCode: z.string().trim().max(32).nullable().optional(),
  bankPackValues: z.record(z.string(), z.record(z.string(), z.string())).optional(),
  isDefault: z.boolean().optional(),
  active: z.boolean().optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

const updateBankAccountSchema = createBankAccountSchema.partial()

const updatePackValuesSchema = z.object({
  packCode: z.string().trim().min(2).max(80),
  values: z.record(z.string(), z.string()),
})

// --- Receivables & Payables ---
const receivableStatusEnum = z.enum(['Pendiente', 'Parcial', 'Pagada', 'Vencida', 'Cancelada'])
const payableStatusEnum = z.enum(['Pendiente', 'Parcial', 'Pagada', 'Vencida', 'Cancelada'])

const lineItemSchema = z.object({
  productId: refIdSchema.nullable().optional(),
  sku: z.string().trim().max(64).nullable().optional(),
  name: z.string().trim().min(1).max(200),
  quantity: z.number().positive(),
  unitPrice: z.number().min(0),
  discountPct: z.number().min(0).max(100).default(0),
  taxRate: z.number().min(0).max(100).default(16),
  lineSubtotal: z.number().min(0),
  lineTax: z.number().min(0),
  lineTotal: z.number().min(0),
})

const createReceivableSchema = externalReferenceInputSchema.extend({
  folio: z.string().trim().min(1).max(40).optional(),
  invoiceId: refIdSchema.nullable().optional(),
  orderId: refIdSchema.nullable().optional(),
  orderFolio: z.string().trim().max(40).nullable().optional(),
  clientId: refIdSchema.nullable().optional(),
  clientCompany: z.string().trim().min(1).max(180).optional(),
  clientName: z.string().trim().min(1).max(180).optional(),
  clientRfc: z.string().trim().max(24).nullable().optional(),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  subtotal: z.number().min(0),
  tax: z.number().min(0).optional(),
  total: z.number().min(0).optional(),
  paidAmount: z.number().min(0).optional(),
  status: receivableStatusEnum.optional(),
  currency: z.string().trim().min(3).max(8).optional(),
  exchangeRate: z.number().positive().optional(),
  paymentMethod: z.string().trim().max(80).optional(),
  paymentTerms: z.string().trim().max(60).nullable().optional(),
  cfdiUse: z.string().trim().max(60).nullable().optional(),
  billingPercentage: z.number().min(0).max(100).nullable().optional(),
  items: z.array(lineItemSchema).optional(),
  notes: z.string().max(2000).nullable().optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

const updateReceivableSchema = createReceivableSchema.partial()

const collectReceivableSchema = z.object({
  bankAccountId: refIdSchema,
  amount: z.number().positive(),
  method: z.string().trim().max(80).optional(),
  reference: z.string().trim().min(1).max(240).optional(),
  notes: z.string().max(1000).nullable().optional(),
  transactionDate: z.string().max(40).optional(),
})

const createPayableSchema = externalReferenceInputSchema.extend({
  folio: z.string().trim().min(1).max(40).optional(),
  billId: refIdSchema.nullable().optional(),
  purchaseOrderId: refIdSchema.nullable().optional(),
  purchaseOrderFolio: z.string().trim().max(40).nullable().optional(),
  supplierId: refIdSchema.nullable().optional(),
  supplierCompany: z.string().trim().min(1).max(180).optional(),
  supplierContact: z.string().trim().max(180).optional(),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  subtotal: z.number().min(0),
  tax: z.number().min(0).optional(),
  total: z.number().min(0).optional(),
  paidAmount: z.number().min(0).optional(),
  status: payableStatusEnum.optional(),
  currency: z.string().trim().min(3).max(8).optional(),
  exchangeRate: z.number().positive().optional(),
  paymentMethod: z.string().trim().max(80).optional(),
  notes: z.string().max(2000).nullable().optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

const updatePayableSchema = createPayableSchema.partial()

const payPayableSchema = z.object({
  bankAccountId: refIdSchema,
  amount: z.number().positive(),
  method: z.string().trim().max(80).optional(),
  reference: z.string().trim().min(1).max(240).optional(),
  notes: z.string().max(1000).nullable().optional(),
  transactionDate: z.string().max(40).optional(),
})

// --- Transactions ---
const txnTypeEnum = z.enum([
  'Cobro de cliente',
  'Pago a proveedor',
  'Gasto operativo',
  'Transferencia',
  'Ajuste',
])

const createTransactionSchema = externalReferenceInputSchema.extend({
  folio: z.string().trim().min(1).max(40).optional(),
  transactionDate: z.string().max(40).optional(),
  type: txnTypeEnum,
  entityName: z.string().trim().min(1).max(180),
  reference: z.string().trim().min(1).max(300),
  amount: z.number().finite().refine((v) => v !== 0, 'El monto debe ser distinto de cero.'),
  currency: z.string().trim().min(3).max(8).optional(),
  method: z.string().trim().max(80).optional(),
  bankAccountId: refIdSchema.nullable().optional(),
  accountName: z.string().trim().max(180).optional(),
  notes: z.string().max(2000).nullable().optional(),
  applyToBankBalance: z.boolean().optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

// --- EBP Format Packs ---
const createEbpPackSchema = externalReferenceInputSchema.extend({
  packCode: z.string().trim().min(2).max(80),
  version: z.string().trim().max(32).optional(),
  name: z.string().trim().min(2).max(180),
  bankName: z.string().trim().min(2).max(120),
  country: z.string().trim().max(20).optional(),
  operationType: z.enum(['payroll', 'vendor_payment', 'both']).optional(),
  channel: z.enum(['same_bank', 'interbank_spei', 'mixed']).optional(),
  description: z.string().max(2000).optional(),
  companyBankSchema: z.array(z.record(z.string(), z.unknown())).optional(),
  beneficiaryBankSchema: z.array(z.record(z.string(), z.unknown())).optional(),
  embeddedCatalogs: z.record(z.string(), z.unknown()).optional(),
  templateBody: z.string().min(1),
  encoding: z.string().trim().max(24).optional(),
  outputExtension: z.string().trim().max(12).optional(),
  lineEnding: z.enum(['CRLF', 'LF']).optional(),
  filenamePattern: z.string().trim().max(200).optional(),
  supportedCurrencies: z.array(z.string().trim().min(3).max(8)).optional(),
  licenseTier: z.enum(['included', 'promo', 'paid']).optional(),
  promoBadge: z.string().trim().max(80).nullable().optional(),
  priceLabel: z.string().trim().max(80).optional(),
  installed: z.boolean().optional(),
  licenseActive: z.boolean().optional(),
  changelog: z.string().max(2000).nullable().optional(),
  isCustomPack: z.boolean().optional(),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

const updateEbpPackSchema = createEbpPackSchema.omit({ packCode: true }).partial()

// --- EBP Batches ---
const ebpBillAllocationSchema = z.object({
  billId: refIdSchema,
  billFolio: z.string().trim().min(1).max(40),
  purchaseOrderFolio: z.string().trim().max(40).nullable().optional(),
  dueDate: z.string().max(40).nullable().optional(),
  currency: z.string().max(8).optional(),
  originalBalance: z.number().min(0).optional(),
  amountToPay: z.number().positive(),
})

const ebpBatchLineSchema = z.object({
  id: z.string().trim().min(1).max(80),
  sourceLineId: z.string().trim().min(1).max(80),
  beneficiaryName: z.string().trim().min(1).max(180),
  beneficiaryCode: z.string().trim().max(80).default(''),
  rfc: z.string().trim().max(24).nullable().optional(),
  bankName: z.string().trim().max(120).default(''),
  clabe: z.string().trim().max(30).default(''),
  accountNumber: z.string().trim().max(60).nullable().optional(),
  amount: z.number().nonnegative(),
  reference: z.string().trim().max(200).default(''),
  concept: z.string().trim().max(240).default(''),
  isSameBank: z.boolean().default(false),
  customValues: z.record(z.string(), z.string()).default({}),
  validationErrors: z.array(z.string()).default([]),
  included: z.boolean().default(true),
  aggregationMode: z.enum(['individual', 'consolidated']).optional(),
  selectedBankAccountId: z.string().nullable().optional(),
  selectedBankAlias: z.string().nullable().optional(),
  paymentReason: z.string().nullable().optional(),
  billAllocations: z.array(ebpBillAllocationSchema).optional(),
})

const createEbpBatchSchema = externalReferenceInputSchema.extend({
  folio: z.string().trim().min(1).max(40).optional(),
  batchType: z.enum(['Nómina', 'Proveedores']),
  aggregationMode: z.enum(['individual', 'consolidated']).nullable().optional(),
  packId: refIdSchema.nullable().optional(),
  packCode: z.string().trim().max(80).nullable().optional(),
  packName: z.string().trim().max(180).optional(),
  packVersion: z.string().trim().max(32).optional(),
  bankAccountId: refIdSchema,
  currency: z.string().trim().min(3).max(8).optional(),
  sourceRefId: z.string().trim().max(80).nullable().optional(),
  sourceFolio: z.string().trim().max(120).optional(),
  executionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(['Validado', 'Archivo generado']).optional(),
  generatedFilename: z.string().trim().max(240).optional(),
  generatedContent: z.string().optional(),
  encoding: z.string().trim().max(24).optional(),
  lines: z.array(ebpBatchLineSchema).min(1),
  external_id: z.string().trim().min(1).max(120).nullable().optional(),
  external_source: externalSourceSlugSchema.nullable().optional(),
})

const rejectBatchSchema = z.object({
  reason: z.string().trim().max(500).optional(),
})

export class FinanzasController {
  private readonly service = new FinanzasService()

  // --- Summary ---
  getSummary = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getSummary(req.tenantContext!))
  }

  // --- Chart of Accounts ---
  listChartAccounts = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const type = typeof req.query.type === 'string' && req.query.type ? req.query.type : undefined
    const nature = typeof req.query.nature === 'string' && req.query.nature ? req.query.nature : undefined
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined
    res.json(await this.service.listChartAccounts(req.tenantContext!, query, { type, nature, status }))
  }

  getChartAccountsSummary = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getChartAccountsSummary(req.tenantContext!))
  }

  getChartAccountById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getChartAccount(req.tenantContext!, String(req.params.id)))
  }

  getChartAccountByExternal = async (req: Request, res: Response): Promise<void> => {
    const externalSource = externalSourceSlugSchema.parse(String(req.params.externalSource))
    const externalId = externalIdParamSchema.parse(String(req.params.externalId))
    res.json(
      await this.service.getChartAccountByExternal(req.tenantContext!, externalSource, externalId)
    )
  }

  createChartAccount = async (req: Request, res: Response): Promise<void> => {
    const body = createChartAccountSchema.parse(req.body)
    res
      .status(201)
      .json(await this.service.createChartAccount(req.tenantContext!, normalizeExternalPayload(body)))
  }

  updateChartAccount = async (req: Request, res: Response): Promise<void> => {
    const body = updateChartAccountSchema.parse(req.body)
    res.json(
      await this.service.updateChartAccount(
        req.tenantContext!,
        String(req.params.id),
        normalizeExternalPayload(body)
      )
    )
  }

  deleteChartAccount = async (req: Request, res: Response): Promise<void> => {
    await this.service.deleteChartAccount(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Bank Accounts ---
  listBankAccounts = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const currency =
      typeof req.query.currency === 'string' && req.query.currency ? req.query.currency : undefined
    const type = typeof req.query.type === 'string' && req.query.type ? req.query.type : undefined
    const activeOnly = req.query.activeOnly === 'true'
    res.json(
      await this.service.listBankAccounts(req.tenantContext!, query, {
        currency,
        type,
        activeOnly,
      })
    )
  }

  getBankAccountById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getBankAccount(req.tenantContext!, String(req.params.id)))
  }

  getBankAccountByExternal = async (req: Request, res: Response): Promise<void> => {
    const externalSource = externalSourceSlugSchema.parse(String(req.params.externalSource))
    const externalId = externalIdParamSchema.parse(String(req.params.externalId))
    res.json(
      await this.service.getBankAccountByExternal(req.tenantContext!, externalSource, externalId)
    )
  }

  createBankAccount = async (req: Request, res: Response): Promise<void> => {
    const body = createBankAccountSchema.parse(req.body)
    res
      .status(201)
      .json(await this.service.createBankAccount(req.tenantContext!, normalizeExternalPayload(body)))
  }

  updateBankAccount = async (req: Request, res: Response): Promise<void> => {
    const body = updateBankAccountSchema.parse(req.body)
    res.json(
      await this.service.updateBankAccount(
        req.tenantContext!,
        String(req.params.id),
        normalizeExternalPayload(body)
      )
    )
  }

  updateBankAccountPackValues = async (req: Request, res: Response): Promise<void> => {
    const body = updatePackValuesSchema.parse(req.body)
    res.json(
      await this.service.updateBankAccountPackValues(req.tenantContext!, String(req.params.id), body)
    )
  }

  deleteBankAccount = async (req: Request, res: Response): Promise<void> => {
    await this.service.deleteBankAccount(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Receivables ---
  listReceivables = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined
    const clientId =
      typeof req.query.clientId === 'string' && req.query.clientId ? req.query.clientId : undefined
    const currency =
      typeof req.query.currency === 'string' && req.query.currency ? req.query.currency : undefined
    res.json(
      await this.service.listReceivables(req.tenantContext!, query, { status, clientId, currency })
    )
  }

  getReceivableById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getReceivable(req.tenantContext!, String(req.params.id)))
  }

  getReceivableByExternal = async (req: Request, res: Response): Promise<void> => {
    const externalSource = externalSourceSlugSchema.parse(String(req.params.externalSource))
    const externalId = externalIdParamSchema.parse(String(req.params.externalId))
    res.json(await this.service.getReceivableByExternal(req.tenantContext!, externalSource, externalId))
  }

  createReceivable = async (req: Request, res: Response): Promise<void> => {
    const body = createReceivableSchema.parse(req.body)
    res
      .status(201)
      .json(await this.service.createReceivable(req.tenantContext!, normalizeExternalPayload(body)))
  }

  updateReceivable = async (req: Request, res: Response): Promise<void> => {
    const body = updateReceivableSchema.parse(req.body)
    res.json(
      await this.service.updateReceivable(
        req.tenantContext!,
        String(req.params.id),
        normalizeExternalPayload(body)
      )
    )
  }

  collectReceivable = async (req: Request, res: Response): Promise<void> => {
    const body = collectReceivableSchema.parse(req.body)
    res.json(
      await this.service.collectReceivable(req.tenantContext!, String(req.params.id), body)
    )
  }

  deleteReceivable = async (req: Request, res: Response): Promise<void> => {
    await this.service.deleteReceivable(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Payables ---
  listPayables = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined
    const supplierId =
      typeof req.query.supplierId === 'string' && req.query.supplierId
        ? req.query.supplierId
        : undefined
    const currency =
      typeof req.query.currency === 'string' && req.query.currency ? req.query.currency : undefined
    res.json(
      await this.service.listPayables(req.tenantContext!, query, { status, supplierId, currency })
    )
  }

  getPayableById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getPayable(req.tenantContext!, String(req.params.id)))
  }

  getPayableByExternal = async (req: Request, res: Response): Promise<void> => {
    const externalSource = externalSourceSlugSchema.parse(String(req.params.externalSource))
    const externalId = externalIdParamSchema.parse(String(req.params.externalId))
    res.json(await this.service.getPayableByExternal(req.tenantContext!, externalSource, externalId))
  }

  createPayable = async (req: Request, res: Response): Promise<void> => {
    const body = createPayableSchema.parse(req.body)
    res
      .status(201)
      .json(await this.service.createPayable(req.tenantContext!, normalizeExternalPayload(body)))
  }

  updatePayable = async (req: Request, res: Response): Promise<void> => {
    const body = updatePayableSchema.parse(req.body)
    res.json(
      await this.service.updatePayable(
        req.tenantContext!,
        String(req.params.id),
        normalizeExternalPayload(body)
      )
    )
  }

  payPayable = async (req: Request, res: Response): Promise<void> => {
    const body = payPayableSchema.parse(req.body)
    res.json(await this.service.payPayable(req.tenantContext!, String(req.params.id), body))
  }

  deletePayable = async (req: Request, res: Response): Promise<void> => {
    await this.service.deletePayable(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Transactions ---
  listTransactions = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const type = typeof req.query.type === 'string' && req.query.type ? req.query.type : undefined
    const bankAccountId =
      typeof req.query.bankAccountId === 'string' && req.query.bankAccountId
        ? req.query.bankAccountId
        : undefined
    const currency =
      typeof req.query.currency === 'string' && req.query.currency ? req.query.currency : undefined
    res.json(
      await this.service.listTransactions(req.tenantContext!, query, {
        type,
        bankAccountId,
        currency,
      })
    )
  }

  getTransactionById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getTransaction(req.tenantContext!, String(req.params.id)))
  }

  getTransactionByExternal = async (req: Request, res: Response): Promise<void> => {
    const externalSource = externalSourceSlugSchema.parse(String(req.params.externalSource))
    const externalId = externalIdParamSchema.parse(String(req.params.externalId))
    res.json(await this.service.getTransactionByExternal(req.tenantContext!, externalSource, externalId))
  }

  createTransaction = async (req: Request, res: Response): Promise<void> => {
    const body = createTransactionSchema.parse(req.body)
    res
      .status(201)
      .json(await this.service.createTransaction(req.tenantContext!, normalizeExternalPayload(body)))
  }

  // --- EBP Format Packs ---
  listEbpPacks = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const operationType =
      typeof req.query.operationType === 'string' && req.query.operationType
        ? req.query.operationType
        : undefined
    const installedOnly = req.query.installedOnly === 'true'
    const bankName =
      typeof req.query.bankName === 'string' && req.query.bankName ? req.query.bankName : undefined
    res.json(
      await this.service.listEbpPacks(req.tenantContext!, query, {
        operationType,
        installedOnly,
        bankName,
      })
    )
  }

  getEbpPackById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getEbpPack(req.tenantContext!, String(req.params.id)))
  }

  createEbpPack = async (req: Request, res: Response): Promise<void> => {
    const body = createEbpPackSchema.parse(req.body)
    res
      .status(201)
      .json(await this.service.createEbpPack(req.tenantContext!, normalizeExternalPayload(body)))
  }

  updateEbpPack = async (req: Request, res: Response): Promise<void> => {
    const body = updateEbpPackSchema.parse(req.body)
    res.json(
      await this.service.updateEbpPack(
        req.tenantContext!,
        String(req.params.id),
        normalizeExternalPayload(body)
      )
    )
  }

  installEbpPack = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.setEbpPackInstalled(req.tenantContext!, String(req.params.id), true))
  }

  uninstallEbpPack = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.setEbpPackInstalled(req.tenantContext!, String(req.params.id), false))
  }

  deleteEbpPack = async (req: Request, res: Response): Promise<void> => {
    await this.service.deleteEbpPack(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- EBP Batches ---
  listEbpBatches = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined
    const batchType =
      typeof req.query.batchType === 'string' && req.query.batchType ? req.query.batchType : undefined
    const bankAccountId =
      typeof req.query.bankAccountId === 'string' && req.query.bankAccountId
        ? req.query.bankAccountId
        : undefined
    res.json(
      await this.service.listEbpBatches(req.tenantContext!, query, {
        status,
        batchType,
        bankAccountId,
      })
    )
  }

  getEbpBatchById = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getEbpBatch(req.tenantContext!, String(req.params.id)))
  }

  getEbpBatchByExternal = async (req: Request, res: Response): Promise<void> => {
    const externalSource = externalSourceSlugSchema.parse(String(req.params.externalSource))
    const externalId = externalIdParamSchema.parse(String(req.params.externalId))
    res.json(await this.service.getEbpBatchByExternal(req.tenantContext!, externalSource, externalId))
  }

  createEbpBatch = async (req: Request, res: Response): Promise<void> => {
    const body = createEbpBatchSchema.parse(req.body)
    res
      .status(201)
      .json(await this.service.createEbpBatch(req.tenantContext!, normalizeExternalPayload(body)))
  }

  applyEbpBatch = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.applyEbpBatch(req.tenantContext!, String(req.params.id)))
  }

  rejectEbpBatch = async (req: Request, res: Response): Promise<void> => {
    const body = rejectBatchSchema.parse(req.body ?? {})
    res.json(await this.service.rejectEbpBatch(req.tenantContext!, String(req.params.id), body.reason))
  }

  deleteEbpBatch = async (req: Request, res: Response): Promise<void> => {
    await this.service.deleteEbpBatch(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }
}
