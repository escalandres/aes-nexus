import crypto from 'node:crypto'
import type {
  BankAccount,
  ChartAccount,
  EbpBatch,
  EbpFormatPack,
  Payable,
  PaymentTransaction,
  Prisma,
  Receivable,
} from '@prisma/client'
import { getPrismaClientReady } from '../db/prisma.ts'
import {
  nextFolio,
  paginateArray,
  persistDb,
  readDb,
  type BankAccountEntity,
  type BankAccountType,
  type ChartAccountEntity,
  type ChartAccountNature,
  type ChartAccountType,
  type EbpBatchEntity,
  type EbpBatchLineEntity,
  type EbpBatchStatus,
  type EbpChannel,
  type EbpFormatPackEntity,
  type EbpLicenseTier,
  type EbpOperationType,
  type PayableEntity,
  type PayableStatus,
  type PaymentTransactionEntity,
  type PaymentTransactionType,
  type ReceivableEntity,
  type ReceivableStatus,
  type SalesLineItemEntity,
} from '../db/storage.ts'
import { AppError } from '../errors/AppError.ts'
import type { PaginatedResult, PaginationQuery } from '../types/common.ts'

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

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

const CHART_SORT_MAP: Record<string, keyof Prisma.ChartAccountOrderByWithRelationInput> = {
  code: 'code',
  name: 'name',
  type: 'type',
  nature: 'nature',
  balance: 'balance',
  status: 'status',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const BANK_SORT_MAP: Record<string, keyof Prisma.BankAccountOrderByWithRelationInput> = {
  code: 'code',
  bankName: 'bankName',
  accountNumber: 'accountNumber',
  balance: 'balance',
  currency: 'currency',
  type: 'type',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const RECEIVABLE_SORT_MAP: Record<string, keyof Prisma.ReceivableOrderByWithRelationInput> = {
  folio: 'folio',
  clientCompany: 'clientCompany',
  issueDate: 'issueDate',
  dueDate: 'dueDate',
  total: 'total',
  balance: 'balance',
  status: 'status',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const PAYABLE_SORT_MAP: Record<string, keyof Prisma.PayableOrderByWithRelationInput> = {
  folio: 'folio',
  supplierCompany: 'supplierCompany',
  issueDate: 'issueDate',
  dueDate: 'dueDate',
  total: 'total',
  balance: 'balance',
  status: 'status',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const TRANSACTION_SORT_MAP: Record<string, keyof Prisma.PaymentTransactionOrderByWithRelationInput> = {
  folio: 'folio',
  transactionDate: 'transactionDate',
  type: 'type',
  entityName: 'entityName',
  amount: 'amount',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const PACK_SORT_MAP: Record<string, keyof Prisma.EbpFormatPackOrderByWithRelationInput> = {
  packCode: 'packCode',
  name: 'name',
  bankName: 'bankName',
  operationType: 'operationType',
  installed: 'installed',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const BATCH_SORT_MAP: Record<string, keyof Prisma.EbpBatchOrderByWithRelationInput> = {
  folio: 'folio',
  batchType: 'batchType',
  executionDate: 'executionDate',
  totalAmount: 'totalAmount',
  status: 'status',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

function mapPrismaChartAccount(row: ChartAccount): ChartAccountEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    code: row.code,
    name: row.name,
    type: row.type as ChartAccountType,
    nature: row.nature as ChartAccountNature,
    balance: Number(row.balance),
    description: row.description,
    status: row.status as 'Activa' | 'Inactiva',
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

function mapPrismaBankAccount(row: BankAccount): BankAccountEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    code: row.code,
    bankName: row.bankName,
    accountNumber: row.accountNumber,
    clabe: row.clabe,
    balance: Number(row.balance),
    currency: row.currency,
    type: row.type as BankAccountType,
    chartAccountId: row.chartAccountId,
    chartAccountCode: row.chartAccountCode,
    bankPackValues:
      row.bankPackValues && typeof row.bankPackValues === 'object' && !Array.isArray(row.bankPackValues)
        ? (row.bankPackValues as Record<string, Record<string, string>>)
        : {},
    isDefault: row.isDefault,
    active: row.active,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

function mapPrismaReceivable(row: Receivable): ReceivableEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    folio: row.folio,
    invoiceId: row.invoiceId,
    orderId: row.orderId,
    orderFolio: row.orderFolio,
    clientId: row.clientId,
    clientCompany: row.clientCompany,
    clientName: row.clientName,
    clientRfc: row.clientRfc,
    issueDate: row.issueDate.toISOString().slice(0, 10),
    dueDate: row.dueDate.toISOString().slice(0, 10),
    subtotal: Number(row.subtotal),
    tax: Number(row.tax),
    total: Number(row.total),
    paidAmount: Number(row.paidAmount),
    balance: Number(row.balance),
    status: row.status as ReceivableStatus,
    currency: row.currency,
    exchangeRate: Number(row.exchangeRate),
    paymentMethod: row.paymentMethod,
    paymentTerms: row.paymentTerms,
    cfdiUse: row.cfdiUse,
    billingPercentage: row.billingPercentage !== null ? Number(row.billingPercentage) : null,
    items: Array.isArray(row.items) ? (row.items as unknown as SalesLineItemEntity[]) : [],
    notes: row.notes,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

function mapPrismaPayable(row: Payable): PayableEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    folio: row.folio,
    billId: row.billId,
    purchaseOrderId: row.purchaseOrderId,
    purchaseOrderFolio: row.purchaseOrderFolio,
    supplierId: row.supplierId,
    supplierCompany: row.supplierCompany,
    supplierContact: row.supplierContact,
    issueDate: row.issueDate.toISOString().slice(0, 10),
    dueDate: row.dueDate.toISOString().slice(0, 10),
    subtotal: Number(row.subtotal),
    tax: Number(row.tax),
    total: Number(row.total),
    paidAmount: Number(row.paidAmount),
    balance: Number(row.balance),
    status: row.status as PayableStatus,
    currency: row.currency,
    exchangeRate: Number(row.exchangeRate),
    paymentMethod: row.paymentMethod,
    notes: row.notes,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

function mapPrismaPack(row: EbpFormatPack): EbpFormatPackEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    packCode: row.packCode,
    version: row.version,
    name: row.name,
    bankName: row.bankName,
    country: row.country,
    operationType: row.operationType as EbpOperationType,
    channel: row.channel as EbpChannel,
    description: row.description,
    companyBankSchema: Array.isArray(row.companyBankSchema)
      ? (row.companyBankSchema as Array<Record<string, unknown>>)
      : [],
    beneficiaryBankSchema: Array.isArray(row.beneficiaryBankSchema)
      ? (row.beneficiaryBankSchema as Array<Record<string, unknown>>)
      : [],
    embeddedCatalogs:
      row.embeddedCatalogs && typeof row.embeddedCatalogs === 'object' && !Array.isArray(row.embeddedCatalogs)
        ? (row.embeddedCatalogs as Record<string, unknown>)
        : {},
    templateBody: row.templateBody,
    encoding: row.encoding,
    outputExtension: row.outputExtension,
    lineEnding: (row.lineEnding === 'LF' ? 'LF' : 'CRLF') as 'CRLF' | 'LF',
    filenamePattern: row.filenamePattern,
    supportedCurrencies: Array.isArray(row.supportedCurrencies)
      ? (row.supportedCurrencies as string[])
      : ['MXN'],
    licenseTier: row.licenseTier as EbpLicenseTier,
    promoBadge: row.promoBadge,
    priceLabel: row.priceLabel,
    installed: row.installed,
    licenseActive: row.licenseActive,
    changelog: row.changelog,
    isCustomPack: row.isCustomPack,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

function mapPrismaBatch(row: EbpBatch): EbpBatchEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    folio: row.folio,
    batchType: (row.batchType === 'Nómina' ? 'Nómina' : 'Proveedores') as 'Nómina' | 'Proveedores',
    aggregationMode: row.aggregationMode,
    packId: row.packId,
    packCode: row.packCode,
    packName: row.packName,
    packVersion: row.packVersion,
    bankAccountId: row.bankAccountId,
    bankAccountName: row.bankAccountName,
    currency: row.currency,
    sourceRefId: row.sourceRefId,
    sourceFolio: row.sourceFolio,
    executionDate: row.executionDate.toISOString().slice(0, 10),
    operationsCount: row.operationsCount,
    totalAmount: Number(row.totalAmount),
    status: row.status as EbpBatchStatus,
    generatedFilename: row.generatedFilename,
    generatedContent: row.generatedContent,
    encoding: row.encoding,
    lines: Array.isArray(row.lines) ? (row.lines as unknown as EbpBatchLineEntity[]) : [],
    appliedAt: row.appliedAt ? row.appliedAt.toISOString() : null,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

function mapPrismaTransaction(row: PaymentTransaction): PaymentTransactionEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    folio: row.folio,
    transactionDate: row.transactionDate.toISOString(),
    type: row.type as PaymentTransactionType,
    entityName: row.entityName,
    reference: row.reference,
    amount: Number(row.amount),
    currency: row.currency,
    method: row.method,
    bankAccountId: row.bankAccountId,
    accountName: row.accountName,
    receivableId: row.receivableId,
    payableId: row.payableId,
    ebpBatchId: row.ebpBatchId,
    notes: row.notes,
    actorName: row.actorName,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

export interface FinanceSummaryData {
  treasury: {
    totalCashBalance: number
    activeBankAccountsCount: number
    balancesByCurrency: Record<string, number>
  }
  receivables: {
    totalCount: number
    openCount: number
    overdueCount: number
    pendingBalance: number
    overdueBalance: number
    collectedTotal: number
  }
  payables: {
    totalCount: number
    openCount: number
    overdueCount: number
    pendingBalance: number
    overdueBalance: number
    paidTotal: number
  }
  workingCapital: number
  ebp: {
    batchesCount: number
    appliedBatchesCount: number
    pendingBatchesCount: number
    appliedTotal: number
    pendingTotal: number
    installedPacksCount: number
  }
  accountingEquation: {
    totalAssets: number
    totalLiabilities: number
    totalEquity: number
    totalRevenue: number
    totalCostsAndExpenses: number
    netIncome: number
    difference: number
    balanced: boolean
  }
  recentTransactions: PaymentTransactionEntity[]
}

function buildFinanceSummaryFromArrays(
  banks: BankAccountEntity[],
  receivables: ReceivableEntity[],
  payables: PayableEntity[],
  batches: EbpBatchEntity[],
  packs: EbpFormatPackEntity[],
  accounts: ChartAccountEntity[],
  transactions: PaymentTransactionEntity[]
): FinanceSummaryData {
  const activeBanks = banks.filter((b) => b.active)
  const balancesByCurrency: Record<string, number> = {}
  let totalCashBalance = 0
  for (const bank of activeBanks) {
    totalCashBalance = round2(totalCashBalance + bank.balance)
    balancesByCurrency[bank.currency] = round2((balancesByCurrency[bank.currency] || 0) + bank.balance)
  }

  const activeRec = receivables.filter((r) => r.status !== 'Cancelada')
  const openRec = activeRec.filter((r) => r.balance > 0)
  const overdueRec = activeRec.filter((r) => r.status === 'Vencida' && r.balance > 0)

  const activePay = payables.filter((p) => p.status !== 'Cancelada')
  const openPay = activePay.filter((p) => p.balance > 0)
  const overduePay = activePay.filter((p) => p.status === 'Vencida' && p.balance > 0)

  const pendingRecBal = round2(activeRec.reduce((s, r) => s + r.balance, 0))
  const pendingPayBal = round2(activePay.reduce((s, p) => s + p.balance, 0))

  const appliedBatches = batches.filter((b) => b.status === 'Aplicado en banco')
  const pendingBatches = batches.filter(
    (b) => b.status === 'Validado' || b.status === 'Archivo generado'
  )

  const activeAccounts = accounts.filter((a) => a.status === 'Activa')
  const sumByTypes = (types: ChartAccountType[]) =>
    round2(activeAccounts.filter((a) => types.includes(a.type)).reduce((s, a) => s + a.balance, 0))

  const totalAssets = sumByTypes(['Activo circulante', 'Activo no circulante'])
  const totalLiabilities = sumByTypes(['Pasivo a corto plazo', 'Pasivo a largo plazo'])
  const totalEquity = sumByTypes(['Capital contable'])
  const totalRevenue = sumByTypes(['Ingresos', 'Otros ingresos'])
  const totalCostsAndExpenses = sumByTypes(['Costos', 'Gastos de operación', 'Gastos financieros'])
  const netIncome = round2(totalRevenue - totalCostsAndExpenses)
  const difference = round2(totalAssets - (totalLiabilities + totalEquity))

  const recentTransactions = [...transactions]
    .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate))
    .slice(0, 10)

  return {
    treasury: {
      totalCashBalance,
      activeBankAccountsCount: activeBanks.length,
      balancesByCurrency,
    },
    receivables: {
      totalCount: activeRec.length,
      openCount: openRec.length,
      overdueCount: overdueRec.length,
      pendingBalance: pendingRecBal,
      overdueBalance: round2(overdueRec.reduce((s, r) => s + r.balance, 0)),
      collectedTotal: round2(activeRec.reduce((s, r) => s + r.paidAmount, 0)),
    },
    payables: {
      totalCount: activePay.length,
      openCount: openPay.length,
      overdueCount: overduePay.length,
      pendingBalance: pendingPayBal,
      overdueBalance: round2(overduePay.reduce((s, p) => s + p.balance, 0)),
      paidTotal: round2(activePay.reduce((s, p) => s + p.paidAmount, 0)),
    },
    workingCapital: round2(totalCashBalance + pendingRecBal - pendingPayBal),
    ebp: {
      batchesCount: batches.length,
      appliedBatchesCount: appliedBatches.length,
      pendingBatchesCount: pendingBatches.length,
      appliedTotal: round2(appliedBatches.reduce((s, b) => s + b.totalAmount, 0)),
      pendingTotal: round2(pendingBatches.reduce((s, b) => s + b.totalAmount, 0)),
      installedPacksCount: packs.filter((p) => p.installed).length,
    },
    accountingEquation: {
      totalAssets,
      totalLiabilities,
      totalEquity,
      totalRevenue,
      totalCostsAndExpenses,
      netIncome,
      difference,
      balanced: Math.abs(difference) < 1,
    },
    recentTransactions,
  }
}

export class FinanzasRepository {
  // ===========================================================================
  // SUMMARY
  // ===========================================================================

  async getSummary(organizationId: string): Promise<FinanceSummaryData> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const [banks, receivables, payables, batches, packs, accounts, transactions] =
        await Promise.all([
          prisma.bankAccount.findMany({ where: { organizationId, deletedAt: null } }),
          prisma.receivable.findMany({ where: { organizationId, deletedAt: null } }),
          prisma.payable.findMany({ where: { organizationId, deletedAt: null } }),
          prisma.ebpBatch.findMany({ where: { organizationId, deletedAt: null } }),
          prisma.ebpFormatPack.findMany({ where: { organizationId, deletedAt: null } }),
          prisma.chartAccount.findMany({ where: { organizationId, deletedAt: null } }),
          prisma.paymentTransaction.findMany({
            where: { organizationId, deletedAt: null },
            orderBy: { transactionDate: 'desc' },
            take: 10,
          }),
        ])
      return buildFinanceSummaryFromArrays(
        banks.map(mapPrismaBankAccount),
        receivables.map(mapPrismaReceivable),
        payables.map(mapPrismaPayable),
        batches.map(mapPrismaBatch),
        packs.map(mapPrismaPack),
        accounts.map(mapPrismaChartAccount),
        transactions.map(mapPrismaTransaction)
      )
    }

    const db = readDb()
    return buildFinanceSummaryFromArrays(
      db.bankAccounts.filter((r) => r.organizationId === organizationId && !r.deletedAt),
      db.receivables.filter((r) => r.organizationId === organizationId && !r.deletedAt),
      db.payables.filter((r) => r.organizationId === organizationId && !r.deletedAt),
      db.ebpBatches.filter((r) => r.organizationId === organizationId && !r.deletedAt),
      db.ebpFormatPacks.filter((r) => r.organizationId === organizationId && !r.deletedAt),
      db.chartAccounts.filter((r) => r.organizationId === organizationId && !r.deletedAt),
      db.paymentTransactions.filter((r) => r.organizationId === organizationId && !r.deletedAt)
    )
  }

  // ===========================================================================
  // CHART OF ACCOUNTS (CUENTAS CONTABLES)
  // ===========================================================================

  async listChartAccounts(
    organizationId: string,
    query: PaginationQuery,
    filters?: { type?: string; nature?: string; status?: string },
    requestId = ''
  ): Promise<PaginatedResult<ChartAccountEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const where: Prisma.ChartAccountWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(filters?.type ? { type: filters.type } : {}),
        ...(filters?.nature ? { nature: filters.nature } : {}),
        ...(filters?.status ? { status: filters.status } : {}),
        ...(query.externalSource ? { externalSource: query.externalSource } : {}),
        ...(query.externalId ? { externalId: query.externalId } : {}),
        ...(query.search.trim()
          ? {
              OR: [
                { code: { contains: query.search.trim(), mode: 'insensitive' } },
                { name: { contains: query.search.trim(), mode: 'insensitive' } },
                { type: { contains: query.search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      }
      const sortKey = CHART_SORT_MAP[query.sortBy] || 'code'
      const [totalItems, rows] = await Promise.all([
        prisma.chartAccount.count({ where }),
        prisma.chartAccount.findMany({
          where,
          orderBy: { [sortKey]: query.sortDir === 'desc' ? 'desc' : 'asc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ])
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      return {
        data: rows.map(mapPrismaChartAccount),
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: query.page < totalPages,
          hasPrev: query.page > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = db.chartAccounts.filter((row) => {
      if (row.organizationId !== organizationId) return false
      if (filters?.type && row.type !== filters.type) return false
      if (filters?.nature && row.nature !== filters.nature) return false
      if (filters?.status && row.status !== filters.status) return false
      return true
    })
    return paginateArray(rows as unknown as Array<Record<string, unknown>>, query, requestId, [
      'code',
      'name',
      'type',
      'description',
    ]) as unknown as PaginatedResult<ChartAccountEntity>
  }

  async findAllChartAccounts(organizationId: string): Promise<ChartAccountEntity[]> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const rows = await prisma.chartAccount.findMany({
        where: { organizationId, deletedAt: null },
        orderBy: { code: 'asc' },
      })
      return rows.map(mapPrismaChartAccount)
    }
    const db = readDb()
    return db.chartAccounts.filter((r) => r.organizationId === organizationId && !r.deletedAt)
  }

  async findChartAccountById(organizationId: string, id: string): Promise<ChartAccountEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.chartAccount.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaChartAccount(row) : undefined
    }
    const db = readDb()
    return db.chartAccounts.find((r) => r.id === id && r.organizationId === organizationId && !r.deletedAt)
  }

  async findChartAccountByCode(
    organizationId: string,
    code: string,
    excludeId?: string
  ): Promise<ChartAccountEntity | undefined> {
    const normCode = code.trim().toLowerCase()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.chartAccount.findFirst({
        where: {
          organizationId,
          code: { equals: code.trim(), mode: 'insensitive' },
          deletedAt: null,
          ...(excludeId ? { id: { not: excludeId } } : {}),
        },
      })
      return row ? mapPrismaChartAccount(row) : undefined
    }
    const db = readDb()
    return db.chartAccounts.find(
      (r) =>
        r.organizationId === organizationId &&
        !r.deletedAt &&
        r.code.trim().toLowerCase() === normCode &&
        r.id !== excludeId
    )
  }

  async findChartAccountByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<ChartAccountEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.chartAccount.findFirst({
        where: { organizationId, externalSource, externalId, deletedAt: null },
      })
      return row ? mapPrismaChartAccount(row) : undefined
    }
    const db = readDb()
    return db.chartAccounts.find(
      (r) =>
        r.organizationId === organizationId &&
        r.externalSource === externalSource &&
        r.externalId === externalId &&
        !r.deletedAt
    )
  }

  async createChartAccount(
    organizationId: string,
    input: Omit<ChartAccountEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<ChartAccountEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.chartAccount.create({
        data: {
          organizationId,
          code: input.code,
          name: input.name,
          type: input.type,
          nature: input.nature,
          balance: input.balance,
          description: input.description,
          status: input.status,
          externalId: input.externalId,
          externalSource: input.externalSource,
          externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
        },
      })
      return mapPrismaChartAccount(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const created: ChartAccountEntity = {
      id: crypto.randomUUID(),
      organizationId,
      ...input,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.chartAccounts.push(created)
    persistDb(db)
    return created
  }

  async updateChartAccount(
    organizationId: string,
    id: string,
    patch: Partial<ChartAccountEntity>
  ): Promise<ChartAccountEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.chartAccount.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined
      const updated = await prisma.chartAccount.update({
        where: { id },
        data: {
          ...(patch.code !== undefined ? { code: patch.code } : {}),
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.type !== undefined ? { type: patch.type } : {}),
          ...(patch.nature !== undefined ? { nature: patch.nature } : {}),
          ...(patch.balance !== undefined ? { balance: patch.balance } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.externalId !== undefined ? { externalId: patch.externalId } : {}),
          ...(patch.externalSource !== undefined ? { externalSource: patch.externalSource } : {}),
          ...(patch.externalSyncedAt !== undefined
            ? { externalSyncedAt: patch.externalSyncedAt ? new Date(patch.externalSyncedAt) : null }
            : {}),
        },
      })
      return mapPrismaChartAccount(updated)
    }

    const db = readDb()
    const idx = db.chartAccounts.findIndex(
      (r) => r.id === id && r.organizationId === organizationId && !r.deletedAt
    )
    if (idx === -1) return undefined
    const next: ChartAccountEntity = {
      ...db.chartAccounts[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    }
    db.chartAccounts[idx] = next
    persistDb(db)
    return next
  }

  async softDeleteChartAccount(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.chartAccount.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }
    const db = readDb()
    const row = db.chartAccounts.find((r) => r.id === id && r.organizationId === organizationId && !r.deletedAt)
    if (!row) return false
    row.deletedAt = new Date().toISOString()
    row.updatedAt = row.deletedAt
    persistDb(db)
    return true
  }

  // ===========================================================================
  // BANK ACCOUNTS (CUENTAS BANCARIAS Y CAJAS)
  // ===========================================================================

  async listBankAccounts(
    organizationId: string,
    query: PaginationQuery,
    filters?: { currency?: string; type?: string; activeOnly?: boolean },
    requestId = ''
  ): Promise<PaginatedResult<BankAccountEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const where: Prisma.BankAccountWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(filters?.currency ? { currency: filters.currency } : {}),
        ...(filters?.type ? { type: filters.type } : {}),
        ...(filters?.activeOnly ? { active: true } : {}),
        ...(query.externalSource ? { externalSource: query.externalSource } : {}),
        ...(query.externalId ? { externalId: query.externalId } : {}),
        ...(query.search.trim()
          ? {
              OR: [
                { bankName: { contains: query.search.trim(), mode: 'insensitive' } },
                { accountNumber: { contains: query.search.trim(), mode: 'insensitive' } },
                { clabe: { contains: query.search.trim(), mode: 'insensitive' } },
                { code: { contains: query.search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      }
      const sortKey = BANK_SORT_MAP[query.sortBy] || 'createdAt'
      const [totalItems, rows] = await Promise.all([
        prisma.bankAccount.count({ where }),
        prisma.bankAccount.findMany({
          where,
          orderBy: { [sortKey]: query.sortDir === 'asc' ? 'asc' : 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ])
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      return {
        data: rows.map(mapPrismaBankAccount),
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: query.page < totalPages,
          hasPrev: query.page > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = db.bankAccounts.filter((row) => {
      if (row.organizationId !== organizationId) return false
      if (filters?.currency && row.currency !== filters.currency) return false
      if (filters?.type && row.type !== filters.type) return false
      if (filters?.activeOnly && !row.active) return false
      return true
    })
    return paginateArray(rows as unknown as Array<Record<string, unknown>>, query, requestId, [
      'code',
      'bankName',
      'accountNumber',
      'clabe',
      'currency',
    ]) as unknown as PaginatedResult<BankAccountEntity>
  }

  async findBankAccountById(organizationId: string, id: string): Promise<BankAccountEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.bankAccount.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaBankAccount(row) : undefined
    }
    const db = readDb()
    return db.bankAccounts.find((r) => r.id === id && r.organizationId === organizationId && !r.deletedAt)
  }

  async findBankAccountByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<BankAccountEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.bankAccount.findFirst({
        where: { organizationId, externalSource, externalId, deletedAt: null },
      })
      return row ? mapPrismaBankAccount(row) : undefined
    }
    const db = readDb()
    return db.bankAccounts.find(
      (r) =>
        r.organizationId === organizationId &&
        r.externalSource === externalSource &&
        r.externalId === externalId &&
        !r.deletedAt
    )
  }

  async createBankAccount(
    organizationId: string,
    input: Omit<BankAccountEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<BankAccountEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.$transaction(async (tx) => {
        if (input.isDefault) {
          await tx.bankAccount.updateMany({
            where: { organizationId, deletedAt: null },
            data: { isDefault: false },
          })
        }
        const code = input.code || (await allocatePrismaFolio(tx, organizationId, 'BNK'))
        const created = await tx.bankAccount.create({
          data: {
            organizationId,
            code,
            bankName: input.bankName,
            accountNumber: input.accountNumber,
            clabe: input.clabe,
            balance: input.balance,
            currency: input.currency,
            type: input.type,
            chartAccountId: input.chartAccountId,
            chartAccountCode: input.chartAccountCode,
            bankPackValues: input.bankPackValues as Prisma.InputJsonValue,
            isDefault: input.isDefault,
            active: input.active,
            externalId: input.externalId,
            externalSource: input.externalSource,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })
        return mapPrismaBankAccount(created)
      })
    }

    const db = readDb()
    const now = new Date().toISOString()
    if (input.isDefault) {
      for (const row of db.bankAccounts) {
        if (row.organizationId === organizationId && !row.deletedAt) {
          row.isDefault = false
        }
      }
    }
    const created: BankAccountEntity = {
      id: crypto.randomUUID(),
      organizationId,
      ...input,
      code: input.code || nextFolio(organizationId, 'BNK'),
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.bankAccounts.push(created)
    persistDb(db)
    return created
  }

  async updateBankAccount(
    organizationId: string,
    id: string,
    patch: Partial<BankAccountEntity>
  ): Promise<BankAccountEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.$transaction(async (tx) => {
        const existing = await tx.bankAccount.findFirst({
          where: { id, organizationId, deletedAt: null },
        })
        if (!existing) return undefined
        if (patch.isDefault) {
          await tx.bankAccount.updateMany({
            where: { organizationId, deletedAt: null, id: { not: id } },
            data: { isDefault: false },
          })
        }
        const updated = await tx.bankAccount.update({
          where: { id },
          data: {
            ...(patch.code !== undefined ? { code: patch.code } : {}),
            ...(patch.bankName !== undefined ? { bankName: patch.bankName } : {}),
            ...(patch.accountNumber !== undefined ? { accountNumber: patch.accountNumber } : {}),
            ...(patch.clabe !== undefined ? { clabe: patch.clabe } : {}),
            ...(patch.balance !== undefined ? { balance: patch.balance } : {}),
            ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
            ...(patch.type !== undefined ? { type: patch.type } : {}),
            ...(patch.chartAccountId !== undefined ? { chartAccountId: patch.chartAccountId } : {}),
            ...(patch.chartAccountCode !== undefined
              ? { chartAccountCode: patch.chartAccountCode }
              : {}),
            ...(patch.bankPackValues !== undefined
              ? { bankPackValues: patch.bankPackValues as Prisma.InputJsonValue }
              : {}),
            ...(patch.isDefault !== undefined ? { isDefault: patch.isDefault } : {}),
            ...(patch.active !== undefined ? { active: patch.active } : {}),
            ...(patch.externalId !== undefined ? { externalId: patch.externalId } : {}),
            ...(patch.externalSource !== undefined ? { externalSource: patch.externalSource } : {}),
            ...(patch.externalSyncedAt !== undefined
              ? { externalSyncedAt: patch.externalSyncedAt ? new Date(patch.externalSyncedAt) : null }
              : {}),
          },
        })
        return mapPrismaBankAccount(updated)
      })
    }

    const db = readDb()
    const idx = db.bankAccounts.findIndex(
      (r) => r.id === id && r.organizationId === organizationId && !r.deletedAt
    )
    if (idx === -1) return undefined
    if (patch.isDefault) {
      for (const row of db.bankAccounts) {
        if (row.organizationId === organizationId && !row.deletedAt && row.id !== id) {
          row.isDefault = false
        }
      }
    }
    const next: BankAccountEntity = {
      ...db.bankAccounts[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    }
    db.bankAccounts[idx] = next
    persistDb(db)
    return next
  }

  async softDeleteBankAccount(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.bankAccount.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date(), active: false },
      })
      return res.count > 0
    }
    const db = readDb()
    const row = db.bankAccounts.find((r) => r.id === id && r.organizationId === organizationId && !r.deletedAt)
    if (!row) return false
    row.deletedAt = new Date().toISOString()
    row.active = false
    row.updatedAt = row.deletedAt
    persistDb(db)
    return true
  }

  async countActiveBatchesForBankAccount(organizationId: string, bankAccountId: string): Promise<number> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.ebpBatch.count({
        where: {
          organizationId,
          bankAccountId,
          deletedAt: null,
          status: { in: ['Validado', 'Archivo generado'] },
        },
      })
    }
    const db = readDb()
    return db.ebpBatches.filter(
      (b) =>
        b.organizationId === organizationId &&
        !b.deletedAt &&
        b.bankAccountId === bankAccountId &&
        (b.status === 'Validado' || b.status === 'Archivo generado')
    ).length
  }

  // ===========================================================================
  // RECEIVABLES (CUENTAS POR COBRAR)
  // ===========================================================================

  async listReceivables(
    organizationId: string,
    query: PaginationQuery,
    filters?: { status?: string; clientId?: string; currency?: string },
    requestId = ''
  ): Promise<PaginatedResult<ReceivableEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const where: Prisma.ReceivableWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.clientId ? { clientId: filters.clientId } : {}),
        ...(filters?.currency ? { currency: filters.currency } : {}),
        ...(query.externalSource ? { externalSource: query.externalSource } : {}),
        ...(query.externalId ? { externalId: query.externalId } : {}),
        ...(query.search.trim()
          ? {
              OR: [
                { folio: { contains: query.search.trim(), mode: 'insensitive' } },
                { orderFolio: { contains: query.search.trim(), mode: 'insensitive' } },
                { clientCompany: { contains: query.search.trim(), mode: 'insensitive' } },
                { clientName: { contains: query.search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      }
      const sortKey = RECEIVABLE_SORT_MAP[query.sortBy] || 'dueDate'
      const [totalItems, rows] = await Promise.all([
        prisma.receivable.count({ where }),
        prisma.receivable.findMany({
          where,
          orderBy: { [sortKey]: query.sortDir === 'asc' ? 'asc' : 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ])
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      return {
        data: rows.map(mapPrismaReceivable),
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: query.page < totalPages,
          hasPrev: query.page > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = db.receivables.filter((row) => {
      if (row.organizationId !== organizationId) return false
      if (filters?.status && row.status !== filters.status) return false
      if (filters?.clientId && row.clientId !== filters.clientId) return false
      if (filters?.currency && row.currency !== filters.currency) return false
      return true
    })
    return paginateArray(rows as unknown as Array<Record<string, unknown>>, query, requestId, [
      'folio',
      'orderFolio',
      'clientCompany',
      'clientName',
      'clientRfc',
    ]) as unknown as PaginatedResult<ReceivableEntity>
  }

  async findReceivableById(organizationId: string, id: string): Promise<ReceivableEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.receivable.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaReceivable(row) : undefined
    }
    const db = readDb()
    return db.receivables.find((r) => r.id === id && r.organizationId === organizationId && !r.deletedAt)
  }

  async findReceivableByFolio(
    organizationId: string,
    folio: string,
    excludeId?: string
  ): Promise<ReceivableEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.receivable.findFirst({
        where: {
          organizationId,
          folio: { equals: folio.trim(), mode: 'insensitive' },
          deletedAt: null,
          ...(excludeId ? { id: { not: excludeId } } : {}),
        },
      })
      return row ? mapPrismaReceivable(row) : undefined
    }
    const db = readDb()
    return db.receivables.find(
      (r) =>
        r.organizationId === organizationId &&
        !r.deletedAt &&
        r.folio.toLowerCase() === folio.trim().toLowerCase() &&
        r.id !== excludeId
    )
  }

  async findReceivableByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<ReceivableEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.receivable.findFirst({
        where: { organizationId, externalSource, externalId, deletedAt: null },
      })
      return row ? mapPrismaReceivable(row) : undefined
    }
    const db = readDb()
    return db.receivables.find(
      (r) =>
        r.organizationId === organizationId &&
        r.externalSource === externalSource &&
        r.externalId === externalId &&
        !r.deletedAt
    )
  }

  async createReceivable(
    organizationId: string,
    input: Omit<ReceivableEntity, 'id' | 'organizationId' | 'folio' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
      folio?: string
    }
  ): Promise<ReceivableEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.$transaction(async (tx) => {
        const folio = input.folio || (await allocatePrismaFolio(tx, organizationId, 'CXC'))
        const created = await tx.receivable.create({
          data: {
            organizationId,
            folio,
            invoiceId: input.invoiceId,
            orderId: input.orderId,
            orderFolio: input.orderFolio,
            clientId: input.clientId,
            clientCompany: input.clientCompany,
            clientName: input.clientName,
            clientRfc: input.clientRfc,
            issueDate: new Date(`${input.issueDate}T00:00:00.000Z`),
            dueDate: new Date(`${input.dueDate}T00:00:00.000Z`),
            subtotal: input.subtotal,
            tax: input.tax,
            total: input.total,
            paidAmount: input.paidAmount,
            balance: input.balance,
            status: input.status,
            currency: input.currency,
            exchangeRate: input.exchangeRate,
            paymentMethod: input.paymentMethod,
            paymentTerms: input.paymentTerms,
            cfdiUse: input.cfdiUse,
            billingPercentage: input.billingPercentage,
            items: input.items as unknown as Prisma.InputJsonValue,
            notes: input.notes,
            externalId: input.externalId,
            externalSource: input.externalSource,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })
        return mapPrismaReceivable(created)
      })
    }

    const db = readDb()
    const now = new Date().toISOString()
    const created: ReceivableEntity = {
      id: crypto.randomUUID(),
      organizationId,
      ...input,
      folio: input.folio || nextFolio(organizationId, 'CXC'),
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.receivables.push(created)
    persistDb(db)
    return created
  }

  async updateReceivable(
    organizationId: string,
    id: string,
    patch: Partial<ReceivableEntity>
  ): Promise<ReceivableEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.receivable.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined
      const updated = await prisma.receivable.update({
        where: { id },
        data: {
          ...(patch.folio !== undefined ? { folio: patch.folio } : {}),
          ...(patch.invoiceId !== undefined ? { invoiceId: patch.invoiceId } : {}),
          ...(patch.orderId !== undefined ? { orderId: patch.orderId } : {}),
          ...(patch.orderFolio !== undefined ? { orderFolio: patch.orderFolio } : {}),
          ...(patch.clientId !== undefined ? { clientId: patch.clientId } : {}),
          ...(patch.clientCompany !== undefined ? { clientCompany: patch.clientCompany } : {}),
          ...(patch.clientName !== undefined ? { clientName: patch.clientName } : {}),
          ...(patch.clientRfc !== undefined ? { clientRfc: patch.clientRfc } : {}),
          ...(patch.issueDate !== undefined
            ? { issueDate: new Date(`${patch.issueDate}T00:00:00.000Z`) }
            : {}),
          ...(patch.dueDate !== undefined
            ? { dueDate: new Date(`${patch.dueDate}T00:00:00.000Z`) }
            : {}),
          ...(patch.subtotal !== undefined ? { subtotal: patch.subtotal } : {}),
          ...(patch.tax !== undefined ? { tax: patch.tax } : {}),
          ...(patch.total !== undefined ? { total: patch.total } : {}),
          ...(patch.paidAmount !== undefined ? { paidAmount: patch.paidAmount } : {}),
          ...(patch.balance !== undefined ? { balance: patch.balance } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
          ...(patch.exchangeRate !== undefined ? { exchangeRate: patch.exchangeRate } : {}),
          ...(patch.paymentMethod !== undefined ? { paymentMethod: patch.paymentMethod } : {}),
          ...(patch.paymentTerms !== undefined ? { paymentTerms: patch.paymentTerms } : {}),
          ...(patch.cfdiUse !== undefined ? { cfdiUse: patch.cfdiUse } : {}),
          ...(patch.billingPercentage !== undefined
            ? { billingPercentage: patch.billingPercentage }
            : {}),
          ...(patch.items !== undefined
            ? { items: patch.items as unknown as Prisma.InputJsonValue }
            : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
          ...(patch.externalId !== undefined ? { externalId: patch.externalId } : {}),
          ...(patch.externalSource !== undefined ? { externalSource: patch.externalSource } : {}),
          ...(patch.externalSyncedAt !== undefined
            ? { externalSyncedAt: patch.externalSyncedAt ? new Date(patch.externalSyncedAt) : null }
            : {}),
        },
      })
      return mapPrismaReceivable(updated)
    }

    const db = readDb()
    const idx = db.receivables.findIndex(
      (r) => r.id === id && r.organizationId === organizationId && !r.deletedAt
    )
    if (idx === -1) return undefined
    const next: ReceivableEntity = {
      ...db.receivables[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    }
    db.receivables[idx] = next
    persistDb(db)
    return next
  }

  async softDeleteReceivable(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.receivable.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }
    const db = readDb()
    const row = db.receivables.find((r) => r.id === id && r.organizationId === organizationId && !r.deletedAt)
    if (!row) return false
    row.deletedAt = new Date().toISOString()
    row.updatedAt = row.deletedAt
    persistDb(db)
    return true
  }

  async collectReceivable(
    organizationId: string,
    receivableId: string,
    input: {
      bankAccountId: string
      amount: number
      method: string
      reference: string
      notes?: string | null
      actorName: string
      transactionDate?: string
    }
  ): Promise<{
    receivable: ReceivableEntity
    bankAccount: BankAccountEntity
    transaction: PaymentTransactionEntity
  }> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.$transaction(async (tx) => {
        const rec = await tx.receivable.findFirst({
          where: { id: receivableId, organizationId, deletedAt: null },
        })
        if (!rec) {
          throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta por cobrar no encontrada.')
        }
        if (rec.status === 'Pagada' || rec.status === 'Cancelada') {
          throw new AppError(
            409,
            'INVALID_STATE_TRANSITION',
            `La cuenta por cobrar ${rec.folio} ya está en estado '${rec.status}'.`
          )
        }
        const currentBalance = Number(rec.balance)
        if (input.amount > currentBalance + 0.01) {
          throw new AppError(
            409,
            'INVALID_STATE_TRANSITION',
            `El cobro (${input.amount}) excede el saldo pendiente (${currentBalance}) de ${rec.folio}.`
          )
        }
        const bank = await tx.bankAccount.findFirst({
          where: { id: input.bankAccountId, organizationId, deletedAt: null, active: true },
        })
        if (!bank) {
          throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria receptora no encontrada o inactiva.')
        }

        const total = Number(rec.total)
        const nextPaid = round2(Number(rec.paidAmount) + input.amount)
        const nextBalance = Math.max(0, round2(total - nextPaid))
        const nextStatus: ReceivableStatus = nextBalance <= 0.005 ? 'Pagada' : 'Parcial'

        const updatedRec = await tx.receivable.update({
          where: { id: rec.id },
          data: {
            paidAmount: nextPaid,
            balance: nextBalance,
            status: nextStatus,
            paymentMethod: input.method,
          },
        })

        const updatedBank = await tx.bankAccount.update({
          where: { id: bank.id },
          data: { balance: round2(Number(bank.balance) + input.amount) },
        })

        if (rec.invoiceId) {
          const inv = await tx.salesInvoice.findFirst({
            where: { id: rec.invoiceId, organizationId, deletedAt: null },
          })
          if (inv) {
            const nextInvPaid = round2(Number(inv.paidAmount) + input.amount)
            const invTotal = Number(inv.total)
            await tx.salesInvoice.update({
              where: { id: inv.id },
              data: {
                paidAmount: Math.min(invTotal, nextInvPaid),
                status: nextInvPaid >= invTotal - 0.005 ? 'Pagada' : 'Parcial',
              },
            })
          }
        }

        const bankAccCode =
          bank.chartAccountCode || (bank.type === 'Caja chica' ? '1001-001' : '1002-001')
        const [bankChartAcc, recChartAcc] = await Promise.all([
          tx.chartAccount.findFirst({ where: { organizationId, code: bankAccCode, deletedAt: null } }),
          tx.chartAccount.findFirst({ where: { organizationId, code: '1005-001', deletedAt: null } }),
        ])
        if (bankChartAcc) {
          await tx.chartAccount.update({
            where: { id: bankChartAcc.id },
            data: { balance: round2(Number(bankChartAcc.balance) + input.amount) },
          })
        }
        if (recChartAcc) {
          await tx.chartAccount.update({
            where: { id: recChartAcc.id },
            data: { balance: Math.max(0, round2(Number(recChartAcc.balance) - input.amount)) },
          })
        }

        const txnFolio = await allocatePrismaFolio(tx, organizationId, 'COB')
        const createdTxn = await tx.paymentTransaction.create({
          data: {
            organizationId,
            folio: txnFolio,
            transactionDate: input.transactionDate ? new Date(input.transactionDate) : new Date(),
            type: 'Cobro de cliente',
            entityName: rec.clientCompany,
            reference: input.reference,
            amount: input.amount,
            currency: rec.currency,
            method: input.method,
            bankAccountId: bank.id,
            accountName: bank.bankName,
            receivableId: rec.id,
            notes: input.notes ?? null,
            actorName: input.actorName,
          },
        })

        return {
          receivable: mapPrismaReceivable(updatedRec),
          bankAccount: mapPrismaBankAccount(updatedBank),
          transaction: mapPrismaTransaction(createdTxn),
        }
      })
    }

    const db = readDb()
    const recIdx = db.receivables.findIndex(
      (r) => r.id === receivableId && r.organizationId === organizationId && !r.deletedAt
    )
    if (recIdx === -1) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta por cobrar no encontrada.')
    }
    const rec = db.receivables[recIdx]
    if (rec.status === 'Pagada' || rec.status === 'Cancelada') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `La cuenta por cobrar ${rec.folio} ya está en estado '${rec.status}'.`
      )
    }
    if (input.amount > rec.balance + 0.01) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `El cobro (${input.amount}) excede el saldo pendiente (${rec.balance}) de ${rec.folio}.`
      )
    }

    const bankIdx = db.bankAccounts.findIndex(
      (b) => b.id === input.bankAccountId && b.organizationId === organizationId && !b.deletedAt && b.active
    )
    if (bankIdx === -1) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria receptora no encontrada o inactiva.')
    }

    const now = new Date().toISOString()
    const nextPaid = round2(rec.paidAmount + input.amount)
    const nextBalance = Math.max(0, round2(rec.total - nextPaid))
    const nextStatus: ReceivableStatus = nextBalance <= 0.005 ? 'Pagada' : 'Parcial'
    db.receivables[recIdx] = {
      ...rec,
      paidAmount: nextPaid,
      balance: nextBalance,
      status: nextStatus,
      paymentMethod: input.method,
      updatedAt: now,
    }

    const bank = db.bankAccounts[bankIdx]
    db.bankAccounts[bankIdx] = {
      ...bank,
      balance: round2(bank.balance + input.amount),
      updatedAt: now,
    }

    if (rec.invoiceId) {
      const inv = db.salesInvoices.find(
        (i) => i.id === rec.invoiceId && i.organizationId === organizationId && !i.deletedAt
      )
      if (inv) {
        const nextInvPaid = round2(inv.paidAmount + input.amount)
        inv.paidAmount = Math.min(inv.total, nextInvPaid)
        inv.status = nextInvPaid >= inv.total - 0.005 ? 'Pagada' : 'Parcial'
        inv.updatedAt = now
      }
    }

    const bankAccCode = bank.chartAccountCode || (bank.type === 'Caja chica' ? '1001-001' : '1002-001')
    for (const acc of db.chartAccounts) {
      if (acc.organizationId !== organizationId || acc.deletedAt) continue
      if (acc.code === bankAccCode) {
        acc.balance = round2(acc.balance + input.amount)
        acc.updatedAt = now
      } else if (acc.code === '1005-001') {
        acc.balance = Math.max(0, round2(acc.balance - input.amount))
        acc.updatedAt = now
      }
    }

    persistDb(db)
    const txnFolio = nextFolio(organizationId, 'COB')
    const createdTxn: PaymentTransactionEntity = {
      id: crypto.randomUUID(),
      organizationId,
      folio: txnFolio,
      transactionDate: input.transactionDate || now,
      type: 'Cobro de cliente',
      entityName: rec.clientCompany,
      reference: input.reference,
      amount: input.amount,
      currency: rec.currency,
      method: input.method,
      bankAccountId: bank.id,
      accountName: bank.bankName,
      receivableId: rec.id,
      payableId: null,
      ebpBatchId: null,
      notes: input.notes ?? null,
      actorName: input.actorName,
      externalId: null,
      externalSource: null,
      externalSyncedAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    const dbAfter = readDb()
    dbAfter.paymentTransactions.unshift(createdTxn)
    persistDb(dbAfter)

    return {
      receivable: dbAfter.receivables[recIdx],
      bankAccount: dbAfter.bankAccounts[bankIdx],
      transaction: createdTxn,
    }
  }

  // ===========================================================================
  // PAYABLES (CUENTAS POR PAGAR)
  // ===========================================================================

  async listPayables(
    organizationId: string,
    query: PaginationQuery,
    filters?: { status?: string; supplierId?: string; currency?: string },
    requestId = ''
  ): Promise<PaginatedResult<PayableEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const where: Prisma.PayableWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.supplierId ? { supplierId: filters.supplierId } : {}),
        ...(filters?.currency ? { currency: filters.currency } : {}),
        ...(query.externalSource ? { externalSource: query.externalSource } : {}),
        ...(query.externalId ? { externalId: query.externalId } : {}),
        ...(query.search.trim()
          ? {
              OR: [
                { folio: { contains: query.search.trim(), mode: 'insensitive' } },
                { purchaseOrderFolio: { contains: query.search.trim(), mode: 'insensitive' } },
                { supplierCompany: { contains: query.search.trim(), mode: 'insensitive' } },
                { supplierContact: { contains: query.search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      }
      const sortKey = PAYABLE_SORT_MAP[query.sortBy] || 'dueDate'
      const [totalItems, rows] = await Promise.all([
        prisma.payable.count({ where }),
        prisma.payable.findMany({
          where,
          orderBy: { [sortKey]: query.sortDir === 'asc' ? 'asc' : 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ])
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      return {
        data: rows.map(mapPrismaPayable),
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: query.page < totalPages,
          hasPrev: query.page > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = db.payables.filter((row) => {
      if (row.organizationId !== organizationId) return false
      if (filters?.status && row.status !== filters.status) return false
      if (filters?.supplierId && row.supplierId !== filters.supplierId) return false
      if (filters?.currency && row.currency !== filters.currency) return false
      return true
    })
    return paginateArray(rows as unknown as Array<Record<string, unknown>>, query, requestId, [
      'folio',
      'purchaseOrderFolio',
      'supplierCompany',
      'supplierContact',
    ]) as unknown as PaginatedResult<PayableEntity>
  }

  async findPayableById(organizationId: string, id: string): Promise<PayableEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.payable.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaPayable(row) : undefined
    }
    const db = readDb()
    return db.payables.find((r) => r.id === id && r.organizationId === organizationId && !r.deletedAt)
  }

  async findPayableByFolio(
    organizationId: string,
    folio: string,
    excludeId?: string
  ): Promise<PayableEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.payable.findFirst({
        where: {
          organizationId,
          folio: { equals: folio.trim(), mode: 'insensitive' },
          deletedAt: null,
          ...(excludeId ? { id: { not: excludeId } } : {}),
        },
      })
      return row ? mapPrismaPayable(row) : undefined
    }
    const db = readDb()
    return db.payables.find(
      (r) =>
        r.organizationId === organizationId &&
        !r.deletedAt &&
        r.folio.toLowerCase() === folio.trim().toLowerCase() &&
        r.id !== excludeId
    )
  }

  async findPayableByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<PayableEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.payable.findFirst({
        where: { organizationId, externalSource, externalId, deletedAt: null },
      })
      return row ? mapPrismaPayable(row) : undefined
    }
    const db = readDb()
    return db.payables.find(
      (r) =>
        r.organizationId === organizationId &&
        r.externalSource === externalSource &&
        r.externalId === externalId &&
        !r.deletedAt
    )
  }

  async createPayable(
    organizationId: string,
    input: Omit<PayableEntity, 'id' | 'organizationId' | 'folio' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
      folio?: string
    }
  ): Promise<PayableEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.$transaction(async (tx) => {
        const folio = input.folio || (await allocatePrismaFolio(tx, organizationId, 'CXP'))
        const created = await tx.payable.create({
          data: {
            organizationId,
            folio,
            billId: input.billId,
            purchaseOrderId: input.purchaseOrderId,
            purchaseOrderFolio: input.purchaseOrderFolio,
            supplierId: input.supplierId,
            supplierCompany: input.supplierCompany,
            supplierContact: input.supplierContact,
            issueDate: new Date(`${input.issueDate}T00:00:00.000Z`),
            dueDate: new Date(`${input.dueDate}T00:00:00.000Z`),
            subtotal: input.subtotal,
            tax: input.tax,
            total: input.total,
            paidAmount: input.paidAmount,
            balance: input.balance,
            status: input.status,
            currency: input.currency,
            exchangeRate: input.exchangeRate,
            paymentMethod: input.paymentMethod,
            notes: input.notes,
            externalId: input.externalId,
            externalSource: input.externalSource,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })
        return mapPrismaPayable(created)
      })
    }

    const db = readDb()
    const now = new Date().toISOString()
    const created: PayableEntity = {
      id: crypto.randomUUID(),
      organizationId,
      ...input,
      folio: input.folio || nextFolio(organizationId, 'CXP'),
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.payables.push(created)
    persistDb(db)
    return created
  }

  async updatePayable(
    organizationId: string,
    id: string,
    patch: Partial<PayableEntity>
  ): Promise<PayableEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.payable.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined
      const updated = await prisma.payable.update({
        where: { id },
        data: {
          ...(patch.folio !== undefined ? { folio: patch.folio } : {}),
          ...(patch.billId !== undefined ? { billId: patch.billId } : {}),
          ...(patch.purchaseOrderId !== undefined ? { purchaseOrderId: patch.purchaseOrderId } : {}),
          ...(patch.purchaseOrderFolio !== undefined
            ? { purchaseOrderFolio: patch.purchaseOrderFolio }
            : {}),
          ...(patch.supplierId !== undefined ? { supplierId: patch.supplierId } : {}),
          ...(patch.supplierCompany !== undefined ? { supplierCompany: patch.supplierCompany } : {}),
          ...(patch.supplierContact !== undefined ? { supplierContact: patch.supplierContact } : {}),
          ...(patch.issueDate !== undefined
            ? { issueDate: new Date(`${patch.issueDate}T00:00:00.000Z`) }
            : {}),
          ...(patch.dueDate !== undefined
            ? { dueDate: new Date(`${patch.dueDate}T00:00:00.000Z`) }
            : {}),
          ...(patch.subtotal !== undefined ? { subtotal: patch.subtotal } : {}),
          ...(patch.tax !== undefined ? { tax: patch.tax } : {}),
          ...(patch.total !== undefined ? { total: patch.total } : {}),
          ...(patch.paidAmount !== undefined ? { paidAmount: patch.paidAmount } : {}),
          ...(patch.balance !== undefined ? { balance: patch.balance } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
          ...(patch.exchangeRate !== undefined ? { exchangeRate: patch.exchangeRate } : {}),
          ...(patch.paymentMethod !== undefined ? { paymentMethod: patch.paymentMethod } : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
          ...(patch.externalId !== undefined ? { externalId: patch.externalId } : {}),
          ...(patch.externalSource !== undefined ? { externalSource: patch.externalSource } : {}),
          ...(patch.externalSyncedAt !== undefined
            ? { externalSyncedAt: patch.externalSyncedAt ? new Date(patch.externalSyncedAt) : null }
            : {}),
        },
      })
      return mapPrismaPayable(updated)
    }

    const db = readDb()
    const idx = db.payables.findIndex(
      (r) => r.id === id && r.organizationId === organizationId && !r.deletedAt
    )
    if (idx === -1) return undefined
    const next: PayableEntity = {
      ...db.payables[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    }
    db.payables[idx] = next
    persistDb(db)
    return next
  }

  async softDeletePayable(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.payable.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }
    const db = readDb()
    const row = db.payables.find((r) => r.id === id && r.organizationId === organizationId && !r.deletedAt)
    if (!row) return false
    row.deletedAt = new Date().toISOString()
    row.updatedAt = row.deletedAt
    persistDb(db)
    return true
  }

  async payPayable(
    organizationId: string,
    payableId: string,
    input: {
      bankAccountId: string
      amount: number
      method: string
      reference: string
      notes?: string | null
      actorName: string
      transactionDate?: string
    }
  ): Promise<{
    payable: PayableEntity
    bankAccount: BankAccountEntity
    transaction: PaymentTransactionEntity
  }> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.$transaction(async (tx) => {
        const pay = await tx.payable.findFirst({
          where: { id: payableId, organizationId, deletedAt: null },
        })
        if (!pay) {
          throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta por pagar no encontrada.')
        }
        if (pay.status === 'Pagada' || pay.status === 'Cancelada') {
          throw new AppError(
            409,
            'INVALID_STATE_TRANSITION',
            `La cuenta por pagar ${pay.folio} ya está en estado '${pay.status}'.`
          )
        }
        const currentBalance = Number(pay.balance)
        if (input.amount > currentBalance + 0.01) {
          throw new AppError(
            409,
            'INVALID_STATE_TRANSITION',
            `El pago (${input.amount}) excede el saldo pendiente (${currentBalance}) de ${pay.folio}.`
          )
        }
        const bank = await tx.bankAccount.findFirst({
          where: { id: input.bankAccountId, organizationId, deletedAt: null, active: true },
        })
        if (!bank) {
          throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria emisora no encontrada o inactiva.')
        }
        if (Number(bank.balance) + 0.001 < input.amount) {
          throw new AppError(
            409,
            'INSUFFICIENT_FUNDS',
            `Saldo insuficiente en ${bank.bankName} (disponible: ${Number(bank.balance)}, requerido: ${input.amount}).`
          )
        }

        const total = Number(pay.total)
        const nextPaid = round2(Number(pay.paidAmount) + input.amount)
        const nextBalance = Math.max(0, round2(total - nextPaid))
        const nextStatus: PayableStatus = nextBalance <= 0.005 ? 'Pagada' : 'Parcial'

        const updatedPay = await tx.payable.update({
          where: { id: pay.id },
          data: {
            paidAmount: nextPaid,
            balance: nextBalance,
            status: nextStatus,
            paymentMethod: input.method,
          },
        })

        const updatedBank = await tx.bankAccount.update({
          where: { id: bank.id },
          data: { balance: round2(Number(bank.balance) - input.amount) },
        })

        if (pay.billId) {
          const bill = await tx.supplierBill.findFirst({
            where: { id: pay.billId, organizationId, deletedAt: null },
          })
          if (bill) {
            const nextBillPaid = round2(Number(bill.paidAmount) + input.amount)
            const billTotal = Number(bill.total)
            await tx.supplierBill.update({
              where: { id: bill.id },
              data: {
                paidAmount: Math.min(billTotal, nextBillPaid),
                status: nextBillPaid >= billTotal - 0.005 ? 'Pagada' : 'Parcial',
              },
            })
          }
        }

        const bankAccCode =
          bank.chartAccountCode || (bank.type === 'Caja chica' ? '1001-001' : '1002-001')
        const [bankChartAcc, payChartAcc] = await Promise.all([
          tx.chartAccount.findFirst({ where: { organizationId, code: bankAccCode, deletedAt: null } }),
          tx.chartAccount.findFirst({ where: { organizationId, code: '2001-001', deletedAt: null } }),
        ])
        if (bankChartAcc) {
          await tx.chartAccount.update({
            where: { id: bankChartAcc.id },
            data: { balance: round2(Number(bankChartAcc.balance) - input.amount) },
          })
        }
        if (payChartAcc) {
          await tx.chartAccount.update({
            where: { id: payChartAcc.id },
            data: { balance: Math.max(0, round2(Number(payChartAcc.balance) - input.amount)) },
          })
        }

        const txnFolio = await allocatePrismaFolio(tx, organizationId, 'PAG')
        const createdTxn = await tx.paymentTransaction.create({
          data: {
            organizationId,
            folio: txnFolio,
            transactionDate: input.transactionDate ? new Date(input.transactionDate) : new Date(),
            type: 'Pago a proveedor',
            entityName: pay.supplierCompany,
            reference: input.reference,
            amount: input.amount,
            currency: pay.currency,
            method: input.method,
            bankAccountId: bank.id,
            accountName: bank.bankName,
            payableId: pay.id,
            notes: input.notes ?? null,
            actorName: input.actorName,
          },
        })

        return {
          payable: mapPrismaPayable(updatedPay),
          bankAccount: mapPrismaBankAccount(updatedBank),
          transaction: mapPrismaTransaction(createdTxn),
        }
      })
    }

    const db = readDb()
    const payIdx = db.payables.findIndex(
      (p) => p.id === payableId && p.organizationId === organizationId && !p.deletedAt
    )
    if (payIdx === -1) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta por pagar no encontrada.')
    }
    const pay = db.payables[payIdx]
    if (pay.status === 'Pagada' || pay.status === 'Cancelada') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `La cuenta por pagar ${pay.folio} ya está en estado '${pay.status}'.`
      )
    }
    if (input.amount > pay.balance + 0.01) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `El pago (${input.amount}) excede el saldo pendiente (${pay.balance}) de ${pay.folio}.`
      )
    }

    const bankIdx = db.bankAccounts.findIndex(
      (b) => b.id === input.bankAccountId && b.organizationId === organizationId && !b.deletedAt && b.active
    )
    if (bankIdx === -1) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria emisora no encontrada o inactiva.')
    }
    const bank = db.bankAccounts[bankIdx]
    if (bank.balance + 0.001 < input.amount) {
      throw new AppError(
        409,
        'INSUFFICIENT_FUNDS',
        `Saldo insuficiente en ${bank.bankName} (disponible: ${bank.balance}, requerido: ${input.amount}).`
      )
    }

    const now = new Date().toISOString()
    const nextPaid = round2(pay.paidAmount + input.amount)
    const nextBalance = Math.max(0, round2(pay.total - nextPaid))
    const nextStatus: PayableStatus = nextBalance <= 0.005 ? 'Pagada' : 'Parcial'
    db.payables[payIdx] = {
      ...pay,
      paidAmount: nextPaid,
      balance: nextBalance,
      status: nextStatus,
      paymentMethod: input.method,
      updatedAt: now,
    }

    db.bankAccounts[bankIdx] = {
      ...bank,
      balance: round2(bank.balance - input.amount),
      updatedAt: now,
    }

    if (pay.billId) {
      const bill = db.supplierBills.find(
        (b) => b.id === pay.billId && b.organizationId === organizationId && !b.deletedAt
      )
      if (bill) {
        const nextBillPaid = round2(bill.paidAmount + input.amount)
        bill.paidAmount = Math.min(bill.total, nextBillPaid)
        bill.status = nextBillPaid >= bill.total - 0.005 ? 'Pagada' : 'Parcial'
        bill.updatedAt = now
      }
    }

    const bankAccCode = bank.chartAccountCode || (bank.type === 'Caja chica' ? '1001-001' : '1002-001')
    for (const acc of db.chartAccounts) {
      if (acc.organizationId !== organizationId || acc.deletedAt) continue
      if (acc.code === bankAccCode) {
        acc.balance = round2(acc.balance - input.amount)
        acc.updatedAt = now
      } else if (acc.code === '2001-001') {
        acc.balance = Math.max(0, round2(acc.balance - input.amount))
        acc.updatedAt = now
      }
    }

    persistDb(db)
    const txnFolio = nextFolio(organizationId, 'PAG')
    const createdTxn: PaymentTransactionEntity = {
      id: crypto.randomUUID(),
      organizationId,
      folio: txnFolio,
      transactionDate: input.transactionDate || now,
      type: 'Pago a proveedor',
      entityName: pay.supplierCompany,
      reference: input.reference,
      amount: input.amount,
      currency: pay.currency,
      method: input.method,
      bankAccountId: bank.id,
      accountName: bank.bankName,
      receivableId: null,
      payableId: pay.id,
      ebpBatchId: null,
      notes: input.notes ?? null,
      actorName: input.actorName,
      externalId: null,
      externalSource: null,
      externalSyncedAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    const dbAfter = readDb()
    dbAfter.paymentTransactions.unshift(createdTxn)
    persistDb(dbAfter)

    return {
      payable: dbAfter.payables[payIdx],
      bankAccount: dbAfter.bankAccounts[bankIdx],
      transaction: createdTxn,
    }
  }

  // ===========================================================================
  // PAYMENT TRANSACTIONS (BITÁCORA DE TESORERÍA)
  // ===========================================================================

  async listTransactions(
    organizationId: string,
    query: PaginationQuery,
    filters?: { type?: string; bankAccountId?: string; currency?: string },
    requestId = ''
  ): Promise<PaginatedResult<PaymentTransactionEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const where: Prisma.PaymentTransactionWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(filters?.type ? { type: filters.type } : {}),
        ...(filters?.bankAccountId ? { bankAccountId: filters.bankAccountId } : {}),
        ...(filters?.currency ? { currency: filters.currency } : {}),
        ...(query.externalSource ? { externalSource: query.externalSource } : {}),
        ...(query.externalId ? { externalId: query.externalId } : {}),
        ...(query.search.trim()
          ? {
              OR: [
                { folio: { contains: query.search.trim(), mode: 'insensitive' } },
                { entityName: { contains: query.search.trim(), mode: 'insensitive' } },
                { reference: { contains: query.search.trim(), mode: 'insensitive' } },
                { accountName: { contains: query.search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      }
      const sortKey = TRANSACTION_SORT_MAP[query.sortBy] || 'transactionDate'
      const [totalItems, rows] = await Promise.all([
        prisma.paymentTransaction.count({ where }),
        prisma.paymentTransaction.findMany({
          where,
          orderBy: { [sortKey]: query.sortDir === 'asc' ? 'asc' : 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ])
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      return {
        data: rows.map(mapPrismaTransaction),
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: query.page < totalPages,
          hasPrev: query.page > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = db.paymentTransactions.filter((row) => {
      if (row.organizationId !== organizationId) return false
      if (filters?.type && row.type !== filters.type) return false
      if (filters?.bankAccountId && row.bankAccountId !== filters.bankAccountId) return false
      if (filters?.currency && row.currency !== filters.currency) return false
      return true
    })
    return paginateArray(rows as unknown as Array<Record<string, unknown>>, query, requestId, [
      'folio',
      'entityName',
      'reference',
      'accountName',
      'method',
    ]) as unknown as PaginatedResult<PaymentTransactionEntity>
  }

  async findTransactionById(
    organizationId: string,
    id: string
  ): Promise<PaymentTransactionEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.paymentTransaction.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaTransaction(row) : undefined
    }
    const db = readDb()
    return db.paymentTransactions.find(
      (r) => r.id === id && r.organizationId === organizationId && !r.deletedAt
    )
  }

  async findTransactionByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<PaymentTransactionEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.paymentTransaction.findFirst({
        where: { organizationId, externalSource, externalId, deletedAt: null },
      })
      return row ? mapPrismaTransaction(row) : undefined
    }
    const db = readDb()
    return db.paymentTransactions.find(
      (r) =>
        r.organizationId === organizationId &&
        r.externalSource === externalSource &&
        r.externalId === externalId &&
        !r.deletedAt
    )
  }

  async createTransaction(
    organizationId: string,
    input: Omit<
      PaymentTransactionEntity,
      'id' | 'organizationId' | 'folio' | 'createdAt' | 'updatedAt' | 'deletedAt'
    > & {
      folio?: string
      applyToBankBalance?: boolean
    }
  ): Promise<PaymentTransactionEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.$transaction(async (tx) => {
        if (input.applyToBankBalance && input.bankAccountId) {
          const bank = await tx.bankAccount.findFirst({
            where: { id: input.bankAccountId, organizationId, deletedAt: null, active: true },
          })
          if (!bank) {
            throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria no encontrada o inactiva.')
          }
          const delta =
            input.type === 'Cobro de cliente'
              ? Math.abs(input.amount)
              : input.type === 'Pago a proveedor' || input.type === 'Gasto operativo'
                ? -Math.abs(input.amount)
                : input.amount
          if (delta < 0 && Number(bank.balance) + delta < -0.001) {
            throw new AppError(
              409,
              'INSUFFICIENT_FUNDS',
              `Saldo insuficiente en ${bank.bankName} para registrar el movimiento.`
            )
          }
          await tx.bankAccount.update({
            where: { id: bank.id },
            data: { balance: round2(Number(bank.balance) + delta) },
          })
        }

        const folio = input.folio || (await allocatePrismaFolio(tx, organizationId, 'TXN'))
        const created = await tx.paymentTransaction.create({
          data: {
            organizationId,
            folio,
            transactionDate: new Date(input.transactionDate),
            type: input.type,
            entityName: input.entityName,
            reference: input.reference,
            amount: input.amount,
            currency: input.currency,
            method: input.method,
            bankAccountId: input.bankAccountId,
            accountName: input.accountName,
            receivableId: input.receivableId,
            payableId: input.payableId,
            ebpBatchId: input.ebpBatchId,
            notes: input.notes,
            actorName: input.actorName,
            externalId: input.externalId,
            externalSource: input.externalSource,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })
        return mapPrismaTransaction(created)
      })
    }

    const db = readDb()
    const now = new Date().toISOString()
    if (input.applyToBankBalance && input.bankAccountId) {
      const bank = db.bankAccounts.find(
        (b) => b.id === input.bankAccountId && b.organizationId === organizationId && !b.deletedAt && b.active
      )
      if (!bank) {
        throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria no encontrada o inactiva.')
      }
      const delta =
        input.type === 'Cobro de cliente'
          ? Math.abs(input.amount)
          : input.type === 'Pago a proveedor' || input.type === 'Gasto operativo'
            ? -Math.abs(input.amount)
            : input.amount
      if (delta < 0 && bank.balance + delta < -0.001) {
        throw new AppError(
          409,
          'INSUFFICIENT_FUNDS',
          `Saldo insuficiente en ${bank.bankName} para registrar el movimiento.`
        )
      }
      bank.balance = round2(bank.balance + delta)
      bank.updatedAt = now
      persistDb(db)
    }

    const { applyToBankBalance: _omit, folio: providedFolio, ...rest } = input
    const created: PaymentTransactionEntity = {
      id: crypto.randomUUID(),
      organizationId,
      folio: providedFolio || nextFolio(organizationId, 'TXN'),
      ...rest,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    const dbAfter = readDb()
    dbAfter.paymentTransactions.unshift(created)
    persistDb(dbAfter)
    return created
  }

  // ===========================================================================
  // EBP FORMAT PACKS (FORMATOS BANCARIOS)
  // ===========================================================================

  async listEbpPacks(
    organizationId: string,
    query: PaginationQuery,
    filters?: { operationType?: string; installedOnly?: boolean; bankName?: string },
    requestId = ''
  ): Promise<PaginatedResult<EbpFormatPackEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const where: Prisma.EbpFormatPackWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(filters?.operationType ? { operationType: filters.operationType } : {}),
        ...(filters?.installedOnly ? { installed: true } : {}),
        ...(filters?.bankName
          ? { bankName: { contains: filters.bankName, mode: 'insensitive' } }
          : {}),
        ...(query.externalSource ? { externalSource: query.externalSource } : {}),
        ...(query.externalId ? { externalId: query.externalId } : {}),
        ...(query.search.trim()
          ? {
              OR: [
                { packCode: { contains: query.search.trim(), mode: 'insensitive' } },
                { name: { contains: query.search.trim(), mode: 'insensitive' } },
                { bankName: { contains: query.search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      }
      const sortKey = PACK_SORT_MAP[query.sortBy] || 'name'
      const [totalItems, rows] = await Promise.all([
        prisma.ebpFormatPack.count({ where }),
        prisma.ebpFormatPack.findMany({
          where,
          orderBy: { [sortKey]: query.sortDir === 'desc' ? 'desc' : 'asc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ])
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      return {
        data: rows.map(mapPrismaPack),
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: query.page < totalPages,
          hasPrev: query.page > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = db.ebpFormatPacks.filter((row) => {
      if (row.organizationId !== organizationId) return false
      if (filters?.operationType && row.operationType !== filters.operationType) return false
      if (filters?.installedOnly && !row.installed) return false
      if (filters?.bankName && !row.bankName.toLowerCase().includes(filters.bankName.toLowerCase())) {
        return false
      }
      return true
    })
    return paginateArray(rows as unknown as Array<Record<string, unknown>>, query, requestId, [
      'packCode',
      'name',
      'bankName',
      'description',
    ]) as unknown as PaginatedResult<EbpFormatPackEntity>
  }

  async findEbpPackById(organizationId: string, id: string): Promise<EbpFormatPackEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.ebpFormatPack.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaPack(row) : undefined
    }
    const db = readDb()
    return db.ebpFormatPacks.find(
      (r) => r.id === id && r.organizationId === organizationId && !r.deletedAt
    )
  }

  async findEbpPackByCode(
    organizationId: string,
    packCode: string,
    excludeId?: string
  ): Promise<EbpFormatPackEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.ebpFormatPack.findFirst({
        where: {
          organizationId,
          packCode: { equals: packCode.trim(), mode: 'insensitive' },
          deletedAt: null,
          ...(excludeId ? { id: { not: excludeId } } : {}),
        },
      })
      return row ? mapPrismaPack(row) : undefined
    }
    const db = readDb()
    return db.ebpFormatPacks.find(
      (r) =>
        r.organizationId === organizationId &&
        !r.deletedAt &&
        r.packCode.toLowerCase() === packCode.trim().toLowerCase() &&
        r.id !== excludeId
    )
  }

  async createEbpPack(
    organizationId: string,
    input: Omit<EbpFormatPackEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<EbpFormatPackEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.ebpFormatPack.create({
        data: {
          organizationId,
          packCode: input.packCode,
          version: input.version,
          name: input.name,
          bankName: input.bankName,
          country: input.country,
          operationType: input.operationType,
          channel: input.channel,
          description: input.description,
          companyBankSchema: input.companyBankSchema as Prisma.InputJsonValue,
          beneficiaryBankSchema: input.beneficiaryBankSchema as Prisma.InputJsonValue,
          embeddedCatalogs: input.embeddedCatalogs as Prisma.InputJsonValue,
          templateBody: input.templateBody,
          encoding: input.encoding,
          outputExtension: input.outputExtension,
          lineEnding: input.lineEnding,
          filenamePattern: input.filenamePattern,
          supportedCurrencies: input.supportedCurrencies as Prisma.InputJsonValue,
          licenseTier: input.licenseTier,
          promoBadge: input.promoBadge,
          priceLabel: input.priceLabel,
          installed: input.installed,
          licenseActive: input.licenseActive,
          changelog: input.changelog,
          isCustomPack: input.isCustomPack,
          externalId: input.externalId,
          externalSource: input.externalSource,
          externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
        },
      })
      return mapPrismaPack(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const created: EbpFormatPackEntity = {
      id: crypto.randomUUID(),
      organizationId,
      ...input,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.ebpFormatPacks.push(created)
    persistDb(db)
    return created
  }

  async updateEbpPack(
    organizationId: string,
    id: string,
    patch: Partial<EbpFormatPackEntity>
  ): Promise<EbpFormatPackEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.ebpFormatPack.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined
      const updated = await prisma.ebpFormatPack.update({
        where: { id },
        data: {
          ...(patch.version !== undefined ? { version: patch.version } : {}),
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.bankName !== undefined ? { bankName: patch.bankName } : {}),
          ...(patch.country !== undefined ? { country: patch.country } : {}),
          ...(patch.operationType !== undefined ? { operationType: patch.operationType } : {}),
          ...(patch.channel !== undefined ? { channel: patch.channel } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.companyBankSchema !== undefined
            ? { companyBankSchema: patch.companyBankSchema as Prisma.InputJsonValue }
            : {}),
          ...(patch.beneficiaryBankSchema !== undefined
            ? { beneficiaryBankSchema: patch.beneficiaryBankSchema as Prisma.InputJsonValue }
            : {}),
          ...(patch.embeddedCatalogs !== undefined
            ? { embeddedCatalogs: patch.embeddedCatalogs as Prisma.InputJsonValue }
            : {}),
          ...(patch.templateBody !== undefined ? { templateBody: patch.templateBody } : {}),
          ...(patch.encoding !== undefined ? { encoding: patch.encoding } : {}),
          ...(patch.outputExtension !== undefined ? { outputExtension: patch.outputExtension } : {}),
          ...(patch.lineEnding !== undefined ? { lineEnding: patch.lineEnding } : {}),
          ...(patch.filenamePattern !== undefined ? { filenamePattern: patch.filenamePattern } : {}),
          ...(patch.supportedCurrencies !== undefined
            ? { supportedCurrencies: patch.supportedCurrencies as Prisma.InputJsonValue }
            : {}),
          ...(patch.installed !== undefined ? { installed: patch.installed } : {}),
          ...(patch.licenseActive !== undefined ? { licenseActive: patch.licenseActive } : {}),
          ...(patch.changelog !== undefined ? { changelog: patch.changelog } : {}),
        },
      })
      return mapPrismaPack(updated)
    }

    const db = readDb()
    const idx = db.ebpFormatPacks.findIndex(
      (r) => r.id === id && r.organizationId === organizationId && !r.deletedAt
    )
    if (idx === -1) return undefined
    const next: EbpFormatPackEntity = {
      ...db.ebpFormatPacks[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    }
    db.ebpFormatPacks[idx] = next
    persistDb(db)
    return next
  }

  async softDeleteEbpPack(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.ebpFormatPack.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }
    const db = readDb()
    const row = db.ebpFormatPacks.find(
      (r) => r.id === id && r.organizationId === organizationId && !r.deletedAt
    )
    if (!row) return false
    row.deletedAt = new Date().toISOString()
    row.updatedAt = row.deletedAt
    persistDb(db)
    return true
  }

  // ===========================================================================
  // EBP BATCHES (LOTES DE PAGOS BANCARIOS)
  // ===========================================================================

  async listEbpBatches(
    organizationId: string,
    query: PaginationQuery,
    filters?: { status?: string; batchType?: string; bankAccountId?: string },
    requestId = ''
  ): Promise<PaginatedResult<EbpBatchEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const where: Prisma.EbpBatchWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.batchType ? { batchType: filters.batchType } : {}),
        ...(filters?.bankAccountId ? { bankAccountId: filters.bankAccountId } : {}),
        ...(query.externalSource ? { externalSource: query.externalSource } : {}),
        ...(query.externalId ? { externalId: query.externalId } : {}),
        ...(query.search.trim()
          ? {
              OR: [
                { folio: { contains: query.search.trim(), mode: 'insensitive' } },
                { packName: { contains: query.search.trim(), mode: 'insensitive' } },
                { sourceFolio: { contains: query.search.trim(), mode: 'insensitive' } },
                { bankAccountName: { contains: query.search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      }
      const sortKey = BATCH_SORT_MAP[query.sortBy] || 'executionDate'
      const [totalItems, rows] = await Promise.all([
        prisma.ebpBatch.count({ where }),
        prisma.ebpBatch.findMany({
          where,
          orderBy: { [sortKey]: query.sortDir === 'asc' ? 'asc' : 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ])
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      return {
        data: rows.map(mapPrismaBatch),
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: query.page < totalPages,
          hasPrev: query.page > 1,
          requestId,
        },
      }
    }

    const db = readDb()
    const rows = db.ebpBatches.filter((row) => {
      if (row.organizationId !== organizationId) return false
      if (filters?.status && row.status !== filters.status) return false
      if (filters?.batchType && row.batchType !== filters.batchType) return false
      if (filters?.bankAccountId && row.bankAccountId !== filters.bankAccountId) return false
      return true
    })
    return paginateArray(rows as unknown as Array<Record<string, unknown>>, query, requestId, [
      'folio',
      'packName',
      'sourceFolio',
      'bankAccountName',
      'generatedFilename',
    ]) as unknown as PaginatedResult<EbpBatchEntity>
  }

  async findEbpBatchById(organizationId: string, id: string): Promise<EbpBatchEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.ebpBatch.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaBatch(row) : undefined
    }
    const db = readDb()
    return db.ebpBatches.find((r) => r.id === id && r.organizationId === organizationId && !r.deletedAt)
  }

  async findEbpBatchByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<EbpBatchEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.ebpBatch.findFirst({
        where: { organizationId, externalSource, externalId, deletedAt: null },
      })
      return row ? mapPrismaBatch(row) : undefined
    }
    const db = readDb()
    return db.ebpBatches.find(
      (r) =>
        r.organizationId === organizationId &&
        r.externalSource === externalSource &&
        r.externalId === externalId &&
        !r.deletedAt
    )
  }

  async createEbpBatch(
    organizationId: string,
    input: Omit<EbpBatchEntity, 'id' | 'organizationId' | 'folio' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
      folio?: string
    }
  ): Promise<EbpBatchEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.$transaction(async (tx) => {
        const folio = input.folio || (await allocatePrismaFolio(tx, organizationId, 'EBP'))
        const created = await tx.ebpBatch.create({
          data: {
            organizationId,
            folio,
            batchType: input.batchType,
            aggregationMode: input.aggregationMode,
            packId: input.packId,
            packCode: input.packCode,
            packName: input.packName,
            packVersion: input.packVersion,
            bankAccountId: input.bankAccountId,
            bankAccountName: input.bankAccountName,
            currency: input.currency,
            sourceRefId: input.sourceRefId,
            sourceFolio: input.sourceFolio,
            executionDate: new Date(`${input.executionDate}T00:00:00.000Z`),
            operationsCount: input.operationsCount,
            totalAmount: input.totalAmount,
            status: input.status,
            generatedFilename: input.generatedFilename,
            generatedContent: input.generatedContent,
            encoding: input.encoding,
            lines: input.lines as unknown as Prisma.InputJsonValue,
            appliedAt: input.appliedAt ? new Date(input.appliedAt) : null,
            externalId: input.externalId,
            externalSource: input.externalSource,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })
        return mapPrismaBatch(created)
      })
    }

    const db = readDb()
    const now = new Date().toISOString()
    const created: EbpBatchEntity = {
      id: crypto.randomUUID(),
      organizationId,
      ...input,
      folio: input.folio || nextFolio(organizationId, 'EBP'),
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.ebpBatches.push(created)
    persistDb(db)
    return created
  }

  async updateEbpBatchStatus(
    organizationId: string,
    id: string,
    status: EbpBatchStatus
  ): Promise<EbpBatchEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.ebpBatch.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined
      const updated = await prisma.ebpBatch.update({
        where: { id },
        data: { status },
      })
      return mapPrismaBatch(updated)
    }
    const db = readDb()
    const idx = db.ebpBatches.findIndex(
      (r) => r.id === id && r.organizationId === organizationId && !r.deletedAt
    )
    if (idx === -1) return undefined
    db.ebpBatches[idx] = {
      ...db.ebpBatches[idx],
      status,
      updatedAt: new Date().toISOString(),
    }
    persistDb(db)
    return db.ebpBatches[idx]
  }

  async softDeleteEbpBatch(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.ebpBatch.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }
    const db = readDb()
    const row = db.ebpBatches.find((r) => r.id === id && r.organizationId === organizationId && !r.deletedAt)
    if (!row) return false
    row.deletedAt = new Date().toISOString()
    row.updatedAt = row.deletedAt
    persistDb(db)
    return true
  }

  async applyEbpBatch(
    organizationId: string,
    batchId: string,
    actorName: string
  ): Promise<{
    batch: EbpBatchEntity
    bankAccount: BankAccountEntity
    transactionsCreatedCount: number
    payablesUpdatedCount: number
  }> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.$transaction(async (tx) => {
        const batchRow = await tx.ebpBatch.findFirst({
          where: { id: batchId, organizationId, deletedAt: null },
        })
        if (!batchRow) {
          throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Lote EBP no encontrado.')
        }
        const batch = mapPrismaBatch(batchRow)
        if (batch.status === 'Aplicado en banco' || batch.status === 'Rechazado') {
          throw new AppError(
            409,
            'INVALID_STATE_TRANSITION',
            `El lote ${batch.folio} ya está en estado '${batch.status}' y no puede aplicarse nuevamente.`
          )
        }

        const bank = await tx.bankAccount.findFirst({
          where: { id: batch.bankAccountId, organizationId, deletedAt: null, active: true },
        })
        if (!bank) {
          throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria emisora no encontrada o inactiva.')
        }
        if (Number(bank.balance) + 0.001 < batch.totalAmount) {
          throw new AppError(
            409,
            'INSUFFICIENT_FUNDS',
            `Saldo insuficiente en ${bank.bankName} para aplicar el lote ${batch.folio}.`
          )
        }

        const nowDate = new Date()
        const updatedBank = await tx.bankAccount.update({
          where: { id: bank.id },
          data: { balance: round2(Number(bank.balance) - batch.totalAmount) },
        })

        let transactionsCreatedCount = 0
        let payablesUpdatedCount = 0
        const bankAccCode =
          bank.chartAccountCode || (bank.type === 'Caja chica' ? '1001-001' : '1002-001')
        const bankChartAcc = await tx.chartAccount.findFirst({
          where: { organizationId, code: bankAccCode, deletedAt: null },
        })
        if (bankChartAcc) {
          await tx.chartAccount.update({
            where: { id: bankChartAcc.id },
            data: { balance: round2(Number(bankChartAcc.balance) - batch.totalAmount) },
          })
        }

        if (batch.batchType === 'Nómina') {
          let retentionDelta = 0
          let grossPlusBonusesDelta = batch.totalAmount
          const payrollRun =
            batch.sourceRefId || batch.sourceFolio
              ? await tx.payrollRun.findFirst({
                  where: {
                    organizationId,
                    deletedAt: null,
                    OR: [
                      ...(batch.sourceRefId ? [{ id: batch.sourceRefId }] : []),
                      ...(batch.sourceFolio ? [{ folio: batch.sourceFolio }] : []),
                    ],
                  },
                })
              : null

          if (payrollRun && payrollRun.status !== 'Pagada') {
            await tx.payrollRun.update({
              where: { id: payrollRun.id },
              data: {
                status: 'Pagada',
                bankAccountId: bank.id,
                paymentMethod: `EBP ${batch.packName} · ${bank.bankName}`,
              },
            })
            const receipts = Array.isArray(payrollRun.receipts)
              ? (payrollRun.receipts as Array<Record<string, unknown>>)
              : []
            retentionDelta = receipts.reduce(
              (sum, r) => sum + Number(r.isrDeduction || 0) + Number(r.imssDeduction || 0),
              0
            )
            grossPlusBonusesDelta = Number(payrollRun.totalGross) + Number(payrollRun.totalBonuses)
          }

          const [payrollExpAcc, taxAcc] = await Promise.all([
            tx.chartAccount.findFirst({ where: { organizationId, code: '6002-001', deletedAt: null } }),
            tx.chartAccount.findFirst({ where: { organizationId, code: '2005-001', deletedAt: null } }),
          ])
          if (payrollExpAcc) {
            await tx.chartAccount.update({
              where: { id: payrollExpAcc.id },
              data: { balance: round2(Number(payrollExpAcc.balance) + grossPlusBonusesDelta) },
            })
          }
          if (taxAcc && retentionDelta > 0) {
            await tx.chartAccount.update({
              where: { id: taxAcc.id },
              data: { balance: round2(Number(taxAcc.balance) + retentionDelta) },
            })
          }

          const txnFolio = await allocatePrismaFolio(tx, organizationId, 'PAG')
          await tx.paymentTransaction.create({
            data: {
              organizationId,
              folio: txnFolio,
              transactionDate: nowDate,
              type: 'Gasto operativo',
              entityName: `Lote EBP Nómina ${batch.sourceFolio || batch.folio}`,
              reference: `${batch.folio} · ${batch.generatedFilename}`,
              amount: batch.totalAmount,
              currency: batch.currency,
              method: `EBP (${batch.packName})`,
              bankAccountId: bank.id,
              accountName: bank.bankName,
              ebpBatchId: batch.id,
              actorName,
            },
          })
          transactionsCreatedCount = 1
        } else {
          // Proveedores
          const lineAmountByPayableId = new Map<string, number>()
          for (const line of batch.lines) {
            if (!line.included) continue
            if (line.billAllocations && line.billAllocations.length > 0) {
              for (const alloc of line.billAllocations) {
                lineAmountByPayableId.set(
                  alloc.billId,
                  round2((lineAmountByPayableId.get(alloc.billId) || 0) + Number(alloc.amountToPay || 0))
                )
              }
            } else if (line.sourceLineId) {
              lineAmountByPayableId.set(
                line.sourceLineId,
                round2((lineAmountByPayableId.get(line.sourceLineId) || 0) + Number(line.amount || 0))
              )
            }
          }

          for (const [payableId, paidDelta] of lineAmountByPayableId.entries()) {
            if (paidDelta <= 0) continue
            const pay = await tx.payable.findFirst({
              where: { id: payableId, organizationId, deletedAt: null },
            })
            if (!pay) continue
            const nextPaid = round2(Number(pay.paidAmount) + paidDelta)
            const nextBalance = Math.max(0, round2(Number(pay.total) - nextPaid))
            await tx.payable.update({
              where: { id: pay.id },
              data: {
                paidAmount: nextPaid,
                balance: nextBalance,
                status: nextBalance <= 0.005 ? 'Pagada' : 'Parcial',
                paymentMethod: `EBP · ${batch.folio}`,
              },
            })
            payablesUpdatedCount += 1

            if (pay.billId) {
              const bill = await tx.supplierBill.findFirst({
                where: { id: pay.billId, organizationId, deletedAt: null },
              })
              if (bill) {
                const nextBillPaid = round2(Number(bill.paidAmount) + paidDelta)
                const billTotal = Number(bill.total)
                await tx.supplierBill.update({
                  where: { id: bill.id },
                  data: {
                    paidAmount: Math.min(billTotal, nextBillPaid),
                    status: nextBillPaid >= billTotal - 0.005 ? 'Pagada' : 'Parcial',
                  },
                })
              }
            }
          }

          const payChartAcc = await tx.chartAccount.findFirst({
            where: { organizationId, code: '2001-001', deletedAt: null },
          })
          if (payChartAcc) {
            await tx.chartAccount.update({
              where: { id: payChartAcc.id },
              data: { balance: Math.max(0, round2(Number(payChartAcc.balance) - batch.totalAmount)) },
            })
          }

          const includedLines = batch.lines.filter((l) => l.included)
          if (includedLines.length > 0) {
            for (const line of includedLines) {
              const foliosText =
                line.billAllocations && line.billAllocations.length > 0
                  ? line.billAllocations.map((a) => a.billFolio).join(', ')
                  : line.beneficiaryCode
              const destAccText = line.selectedBankAlias || `${line.bankName} ${line.clabe.slice(-4)}`
              const singlePayableId =
                line.billAllocations && line.billAllocations.length === 1
                  ? line.billAllocations[0].billId
                  : line.sourceLineId || null
              const matchedPayable = singlePayableId
                ? await tx.payable.findFirst({
                    where: { id: singlePayableId, organizationId, deletedAt: null },
                    select: { id: true },
                  })
                : null

              const txnFolio = await allocatePrismaFolio(tx, organizationId, 'PAG')
              await tx.paymentTransaction.create({
                data: {
                  organizationId,
                  folio: txnFolio,
                  transactionDate: nowDate,
                  type: 'Pago a proveedor',
                  entityName: line.beneficiaryName,
                  reference: `${batch.folio} (${destAccText}) · Facturas: ${foliosText}`,
                  amount: line.amount,
                  currency: batch.currency,
                  method: `EBP (${batch.packName})`,
                  bankAccountId: bank.id,
                  accountName: bank.bankName,
                  payableId: matchedPayable?.id ?? null,
                  ebpBatchId: batch.id,
                  actorName,
                },
              })
              transactionsCreatedCount += 1
            }
          } else {
            const txnFolio = await allocatePrismaFolio(tx, organizationId, 'PAG')
            await tx.paymentTransaction.create({
              data: {
                organizationId,
                folio: txnFolio,
                transactionDate: nowDate,
                type: 'Pago a proveedor',
                entityName: batch.sourceFolio || `Lote ${batch.folio}`,
                reference: `${batch.folio} · ${batch.generatedFilename}`,
                amount: batch.totalAmount,
                currency: batch.currency,
                method: `EBP (${batch.packName})`,
                bankAccountId: bank.id,
                accountName: bank.bankName,
                ebpBatchId: batch.id,
                actorName,
              },
            })
            transactionsCreatedCount = 1
          }
        }

        const updatedBatch = await tx.ebpBatch.update({
          where: { id: batch.id },
          data: {
            status: 'Aplicado en banco',
            appliedAt: nowDate,
          },
        })

        return {
          batch: mapPrismaBatch(updatedBatch),
          bankAccount: mapPrismaBankAccount(updatedBank),
          transactionsCreatedCount,
          payablesUpdatedCount,
        }
      })
    }

    // Local JSON fallback
    const db = readDb()
    const batchIdx = db.ebpBatches.findIndex(
      (b) => b.id === batchId && b.organizationId === organizationId && !b.deletedAt
    )
    if (batchIdx === -1) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Lote EBP no encontrado.')
    }
    const batch = db.ebpBatches[batchIdx]
    if (batch.status === 'Aplicado en banco' || batch.status === 'Rechazado') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `El lote ${batch.folio} ya está en estado '${batch.status}' y no puede aplicarse nuevamente.`
      )
    }

    const bankIdx = db.bankAccounts.findIndex(
      (b) => b.id === batch.bankAccountId && b.organizationId === organizationId && !b.deletedAt && b.active
    )
    if (bankIdx === -1) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria emisora no encontrada o inactiva.')
    }
    const bank = db.bankAccounts[bankIdx]
    if (bank.balance + 0.001 < batch.totalAmount) {
      throw new AppError(
        409,
        'INSUFFICIENT_FUNDS',
        `Saldo insuficiente en ${bank.bankName} para aplicar el lote ${batch.folio}.`
      )
    }

    const now = new Date().toISOString()
    db.bankAccounts[bankIdx] = {
      ...bank,
      balance: round2(bank.balance - batch.totalAmount),
      updatedAt: now,
    }

    const bankAccCode = bank.chartAccountCode || (bank.type === 'Caja chica' ? '1001-001' : '1002-001')
    for (const acc of db.chartAccounts) {
      if (acc.organizationId === organizationId && !acc.deletedAt && acc.code === bankAccCode) {
        acc.balance = round2(acc.balance - batch.totalAmount)
        acc.updatedAt = now
      }
    }

    let transactionsCreatedCount = 0
    let payablesUpdatedCount = 0
    const pendingTxns: Array<Omit<PaymentTransactionEntity, 'id' | 'folio'>> = []

    if (batch.batchType === 'Nómina') {
      let retentionDelta = 0
      let grossPlusBonusesDelta = batch.totalAmount
      const payrollRun = db.payrollRuns.find(
        (r) =>
          r.organizationId === organizationId &&
          !r.deletedAt &&
          ((batch.sourceRefId && r.id === batch.sourceRefId) ||
            (batch.sourceFolio && r.folio === batch.sourceFolio))
      )
      if (payrollRun && payrollRun.status !== 'Pagada') {
        payrollRun.status = 'Pagada'
        payrollRun.bankAccountId = bank.id
        payrollRun.paymentMethod = `EBP ${batch.packName} · ${bank.bankName}`
        payrollRun.updatedAt = now
        retentionDelta = payrollRun.receipts.reduce(
          (s, r) => s + Number(r.isrDeduction || 0) + Number(r.imssDeduction || 0),
          0
        )
        grossPlusBonusesDelta = payrollRun.totalGross + payrollRun.totalBonuses
      }

      for (const acc of db.chartAccounts) {
        if (acc.organizationId !== organizationId || acc.deletedAt) continue
        if (acc.code === '6002-001') {
          acc.balance = round2(acc.balance + grossPlusBonusesDelta)
          acc.updatedAt = now
        } else if (acc.code === '2005-001' && retentionDelta > 0) {
          acc.balance = round2(acc.balance + retentionDelta)
          acc.updatedAt = now
        }
      }

      pendingTxns.push({
        organizationId,
        transactionDate: now,
        type: 'Gasto operativo',
        entityName: `Lote EBP Nómina ${batch.sourceFolio || batch.folio}`,
        reference: `${batch.folio} · ${batch.generatedFilename}`,
        amount: batch.totalAmount,
        currency: batch.currency,
        method: `EBP (${batch.packName})`,
        bankAccountId: bank.id,
        accountName: bank.bankName,
        receivableId: null,
        payableId: null,
        ebpBatchId: batch.id,
        notes: null,
        actorName,
        externalId: null,
        externalSource: null,
        externalSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
    } else {
      const lineAmountByPayableId = new Map<string, number>()
      for (const line of batch.lines) {
        if (!line.included) continue
        if (line.billAllocations && line.billAllocations.length > 0) {
          for (const alloc of line.billAllocations) {
            lineAmountByPayableId.set(
              alloc.billId,
              round2((lineAmountByPayableId.get(alloc.billId) || 0) + Number(alloc.amountToPay || 0))
            )
          }
        } else if (line.sourceLineId) {
          lineAmountByPayableId.set(
            line.sourceLineId,
            round2((lineAmountByPayableId.get(line.sourceLineId) || 0) + Number(line.amount || 0))
          )
        }
      }

      for (const [payableId, paidDelta] of lineAmountByPayableId.entries()) {
        if (paidDelta <= 0) continue
        const pay = db.payables.find(
          (p) => p.id === payableId && p.organizationId === organizationId && !p.deletedAt
        )
        if (!pay) continue
        const nextPaid = round2(pay.paidAmount + paidDelta)
        const nextBalance = Math.max(0, round2(pay.total - nextPaid))
        pay.paidAmount = nextPaid
        pay.balance = nextBalance
        pay.status = nextBalance <= 0.005 ? 'Pagada' : 'Parcial'
        pay.paymentMethod = `EBP · ${batch.folio}`
        pay.updatedAt = now
        payablesUpdatedCount += 1

        if (pay.billId) {
          const bill = db.supplierBills.find(
            (b) => b.id === pay.billId && b.organizationId === organizationId && !b.deletedAt
          )
          if (bill) {
            const nextBillPaid = round2(bill.paidAmount + paidDelta)
            bill.paidAmount = Math.min(bill.total, nextBillPaid)
            bill.status = nextBillPaid >= bill.total - 0.005 ? 'Pagada' : 'Parcial'
            bill.updatedAt = now
          }
        }
      }

      for (const acc of db.chartAccounts) {
        if (acc.organizationId === organizationId && !acc.deletedAt && acc.code === '2001-001') {
          acc.balance = Math.max(0, round2(acc.balance - batch.totalAmount))
          acc.updatedAt = now
        }
      }

      const includedLines = batch.lines.filter((l) => l.included)
      if (includedLines.length > 0) {
        for (const line of includedLines) {
          const foliosText =
            line.billAllocations && line.billAllocations.length > 0
              ? line.billAllocations.map((a) => a.billFolio).join(', ')
              : line.beneficiaryCode
          const destAccText = line.selectedBankAlias || `${line.bankName} ${line.clabe.slice(-4)}`
          const singlePayableId =
            line.billAllocations && line.billAllocations.length === 1
              ? line.billAllocations[0].billId
              : line.sourceLineId || null
          const payableExists = singlePayableId
            ? db.payables.some(
                (p) => p.id === singlePayableId && p.organizationId === organizationId && !p.deletedAt
              )
            : false
          pendingTxns.push({
            organizationId,
            transactionDate: now,
            type: 'Pago a proveedor',
            entityName: line.beneficiaryName,
            reference: `${batch.folio} (${destAccText}) · Facturas: ${foliosText}`,
            amount: line.amount,
            currency: batch.currency,
            method: `EBP (${batch.packName})`,
            bankAccountId: bank.id,
            accountName: bank.bankName,
            receivableId: null,
            payableId: payableExists ? singlePayableId : null,
            ebpBatchId: batch.id,
            notes: null,
            actorName,
            externalId: null,
            externalSource: null,
            externalSyncedAt: null,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          })
        }
      } else {
        pendingTxns.push({
          organizationId,
          transactionDate: now,
          type: 'Pago a proveedor',
          entityName: batch.sourceFolio || `Lote ${batch.folio}`,
          reference: `${batch.folio} · ${batch.generatedFilename}`,
          amount: batch.totalAmount,
          currency: batch.currency,
          method: `EBP (${batch.packName})`,
          bankAccountId: bank.id,
          accountName: bank.bankName,
          receivableId: null,
          payableId: null,
          ebpBatchId: batch.id,
          notes: null,
          actorName,
          externalId: null,
          externalSource: null,
          externalSyncedAt: null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        })
      }
    }

    db.ebpBatches[batchIdx] = {
      ...batch,
      status: 'Aplicado en banco',
      appliedAt: now,
      updatedAt: now,
    }
    persistDb(db)

    for (const txnBase of pendingTxns) {
      const folio = nextFolio(organizationId, 'PAG')
      const dbAfter = readDb()
      dbAfter.paymentTransactions.unshift({
        id: crypto.randomUUID(),
        folio,
        ...txnBase,
      })
      persistDb(dbAfter)
      transactionsCreatedCount += 1
    }

    const finalDb = readDb()
    return {
      batch: finalDb.ebpBatches[batchIdx],
      bankAccount: finalDb.bankAccounts[bankIdx],
      transactionsCreatedCount,
      payablesUpdatedCount,
    }
  }

  // ===========================================================================
  // TENANT-SCOPED REFERENCE HELPERS
  // ===========================================================================

  async findClientById(organizationId: string, clientId: string) {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.client.findFirst({
        where: { id: clientId, organizationId, deletedAt: null },
        select: { id: true, company: true, name: true, rfc: true },
      })
    }
    const db = readDb()
    const found = db.clients.find(
      (c) => c.id === clientId && c.organizationId === organizationId && !c.deletedAt
    )
    return found
      ? { id: found.id, company: found.company, name: found.name, rfc: found.rfc }
      : null
  }

  async findSalesOrderById(organizationId: string, orderId: string) {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.salesOrder.findFirst({
        where: { id: orderId, organizationId, deletedAt: null },
        select: { id: true, folio: true },
      })
    }
    const db = readDb()
    const found = db.orders.find(
      (o) => o.id === orderId && o.organizationId === organizationId && !o.deletedAt
    )
    return found ? { id: found.id, folio: found.folio } : null
  }

  async findSalesInvoiceById(organizationId: string, invoiceId: string) {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.salesInvoice.findFirst({
        where: { id: invoiceId, organizationId, deletedAt: null },
        select: { id: true, folio: true },
      })
    }
    const db = readDb()
    const found = db.salesInvoices.find(
      (i) => i.id === invoiceId && i.organizationId === organizationId && !i.deletedAt
    )
    return found ? { id: found.id, folio: found.folio } : null
  }

  async findSupplierById(organizationId: string, supplierId: string) {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.supplier.findFirst({
        where: { id: supplierId, organizationId, deletedAt: null },
        select: { id: true, company: true, name: true, email: true },
      })
    }
    const db = readDb()
    const found = db.vendors.find(
      (v) => v.id === supplierId && v.organizationId === organizationId && !v.deletedAt
    )
    return found
      ? { id: found.id, company: found.company, name: found.name, email: found.email }
      : null
  }

  async findPurchaseOrderById(organizationId: string, purchaseOrderId: string) {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.purchaseOrder.findFirst({
        where: { id: purchaseOrderId, organizationId, deletedAt: null },
        select: { id: true, folio: true },
      })
    }
    const db = readDb()
    const found = db.purchaseOrders.find(
      (o) => o.id === purchaseOrderId && o.organizationId === organizationId && !o.deletedAt
    )
    return found ? { id: found.id, folio: found.folio } : null
  }

  async findSupplierBillById(organizationId: string, billId: string) {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      return prisma.supplierBill.findFirst({
        where: { id: billId, organizationId, deletedAt: null },
        select: { id: true, folio: true },
      })
    }
    const db = readDb()
    const found = db.supplierBills.find(
      (b) => b.id === billId && b.organizationId === organizationId && !b.deletedAt
    )
    return found ? { id: found.id, folio: found.folio } : null
  }
}
