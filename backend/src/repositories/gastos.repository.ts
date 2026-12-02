import crypto from 'node:crypto'
import type { Expense, ExpenseBudget, Prisma, RecurringExpense } from '@prisma/client'
import { getPrismaClientReady } from '../db/prisma.ts'
import {
  nextFolio,
  paginateArray,
  persistDb,
  readDb,
  type CompanyExpenseCategory,
  type ExpenseBudgetEntity,
  type ExpenseCategory,
  type ExpenseEntity,
  type ExpenseNature,
  type ExpenseRecurrenceFrequency,
  type ExpenseStatus,
  type PaymentTransactionEntity,
  type RecurringExpenseEntity,
} from '../db/storage.ts'
import { AppError } from '../errors/AppError.ts'
import type { PaginatedResult, PaginationQuery } from '../types/common.ts'

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

function advanceDateByFrequency(dateStr: string, frequency: ExpenseRecurrenceFrequency): string {
  const base = new Date(`${dateStr.slice(0, 10)}T00:00:00.000Z`)
  if (Number.isNaN(base.getTime())) {
    return new Date().toISOString().slice(0, 10)
  }
  if (frequency === 'Quincenal') {
    base.setUTCDate(base.getUTCDate() + 15)
  } else if (frequency === 'Anual') {
    base.setUTCFullYear(base.getUTCFullYear() + 1)
  } else {
    base.setUTCMonth(base.getUTCMonth() + 1)
  }
  return base.toISOString().slice(0, 10)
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

const EXPENSE_SORT_MAP: Record<string, keyof Prisma.ExpenseOrderByWithRelationInput> = {
  folio: 'folio',
  expenseDate: 'expenseDate',
  category: 'category',
  expenseNature: 'expenseNature',
  status: 'status',
  total: 'total',
  beneficiary: 'beneficiary',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const BUDGET_SORT_MAP: Record<string, keyof Prisma.ExpenseBudgetOrderByWithRelationInput> = {
  nature: 'nature',
  category: 'category',
  monthlyLimit: 'monthlyLimit',
  active: 'active',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const RECURRING_SORT_MAP: Record<string, keyof Prisma.RecurringExpenseOrderByWithRelationInput> = {
  title: 'title',
  nature: 'nature',
  category: 'category',
  amount: 'amount',
  frequency: 'frequency',
  nextRunDate: 'nextRunDate',
  active: 'active',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

function mapPrismaExpense(r: Expense): ExpenseEntity {
  return {
    id: r.id,
    organizationId: r.organizationId,
    folio: r.folio,
    expenseDate: r.expenseDate.toISOString().slice(0, 10),
    category: r.category as ExpenseCategory,
    companyCategory: r.companyCategory as CompanyExpenseCategory,
    expenseNature: r.expenseNature as ExpenseNature,
    status: r.status as ExpenseStatus,
    costBehavior: r.costBehavior as 'Fijo' | 'Variable',
    departmentId: r.departmentId,
    departmentName: r.departmentName,
    costCenter: r.costCenter,
    locationId: r.locationId,
    locationName: r.locationName,
    chartAccountId: r.chartAccountId,
    accountCode: r.accountCode,
    accountName: r.accountName,
    bankAccountId: r.bankAccountId,
    bankAccountName: r.bankAccountName,
    description: r.description,
    beneficiary: r.beneficiary,
    amount: Number(r.amount),
    tax: Number(r.tax),
    total: Number(r.total),
    paymentMethod: r.paymentMethod,
    referenceDoc: r.referenceDoc,
    issuerRfc: r.issuerRfc,
    recordedBy: r.recordedBy,
    isRecurring: r.isRecurring,
    recurrenceId: r.recurrenceId,
    paidAt: r.paidAt ? r.paidAt.toISOString() : null,
    notes: r.notes,
    externalId: r.externalId,
    externalSource: r.externalSource,
    externalSyncedAt: r.externalSyncedAt ? r.externalSyncedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    deletedAt: r.deletedAt ? r.deletedAt.toISOString() : null,
  }
}

function mapPrismaBudget(r: ExpenseBudget): ExpenseBudgetEntity {
  return {
    id: r.id,
    organizationId: r.organizationId,
    nature: r.nature as ExpenseNature,
    category: (r.category as ExpenseCategory | null) ?? null,
    departmentId: r.departmentId,
    departmentName: r.departmentName,
    monthlyLimit: Number(r.monthlyLimit),
    warningThresholdPct: Number(r.warningThresholdPct),
    criticalThresholdPct: Number(r.criticalThresholdPct),
    alertsEnabled: r.alertsEnabled,
    active: r.active,
    externalId: r.externalId,
    externalSource: r.externalSource,
    externalSyncedAt: r.externalSyncedAt ? r.externalSyncedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    deletedAt: r.deletedAt ? r.deletedAt.toISOString() : null,
  }
}

function mapPrismaRecurring(r: RecurringExpense): RecurringExpenseEntity {
  return {
    id: r.id,
    organizationId: r.organizationId,
    title: r.title,
    nature: r.nature as ExpenseNature,
    category: r.category as ExpenseCategory,
    costBehavior: r.costBehavior as 'Fijo' | 'Variable',
    beneficiary: r.beneficiary,
    description: r.description,
    amount: Number(r.amount),
    hasTax: r.hasTax,
    paymentMethod: r.paymentMethod,
    bankAccountId: r.bankAccountId,
    bankAccountName: r.bankAccountName,
    departmentId: r.departmentId,
    departmentName: r.departmentName,
    costCenter: r.costCenter,
    locationId: r.locationId,
    locationName: r.locationName,
    chartAccountId: r.chartAccountId,
    accountCode: r.accountCode,
    accountName: r.accountName,
    frequency: r.frequency as ExpenseRecurrenceFrequency,
    nextRunDate: r.nextRunDate.toISOString().slice(0, 10),
    lastGeneratedDate: r.lastGeneratedDate ? r.lastGeneratedDate.toISOString().slice(0, 10) : null,
    active: r.active,
    externalId: r.externalId,
    externalSource: r.externalSource,
    externalSyncedAt: r.externalSyncedAt ? r.externalSyncedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    deletedAt: r.deletedAt ? r.deletedAt.toISOString() : null,
  }
}

export class GastosRepository {
  // --------------------------------------------------------------------------
  // Summary & Budget Alert Evaluation
  // --------------------------------------------------------------------------
  async evaluateBudgetAlerts(organizationId: string, monthPrefix?: string) {
    const targetMonth = monthPrefix || new Date().toISOString().slice(0, 7)
    const prisma = await getPrismaClientReady()

    let expenses: ExpenseEntity[] = []
    let budgets: ExpenseBudgetEntity[] = []

    if (prisma) {
      const [expRows, budRows] = await Promise.all([
        prisma.expense.findMany({
          where: { organizationId, deletedAt: null, status: { not: 'Cancelado' } },
        }),
        prisma.expenseBudget.findMany({
          where: { organizationId, deletedAt: null, active: true },
        }),
      ])
      expenses = expRows.map(mapPrismaExpense)
      budgets = budRows.map(mapPrismaBudget)
    } else {
      const db = readDb()
      expenses = db.expenses.filter(
        (e) => e.organizationId === organizationId && !e.deletedAt && e.status !== 'Cancelado'
      )
      budgets = db.expenseBudgets.filter(
        (b) => b.organizationId === organizationId && !b.deletedAt && b.active
      )
    }

    // If no expenses in requested current calendar month, compute against requested prefix cleanly (may be 0)
    const periodExpenses = monthPrefix
      ? expenses.filter((e) => e.expenseDate.startsWith(targetMonth))
      : expenses

    return budgets.map((b) => {
      const matched = periodExpenses.filter((e) => {
        if (e.expenseNature !== b.nature) return false
        if (b.category && e.category !== b.category) return false
        if (b.departmentName && e.departmentName !== b.departmentName) return false
        return true
      })
      const spent = round2(matched.reduce((acc, item) => acc + item.amount, 0))
      const utilizationPct = b.monthlyLimit > 0 ? round2((spent / b.monthlyLimit) * 100) : 0
      const alertLevel: 'ok' | 'warning' | 'critical' | 'exceeded' =
        utilizationPct >= 100
          ? 'exceeded'
          : utilizationPct >= b.criticalThresholdPct
          ? 'critical'
          : utilizationPct >= b.warningThresholdPct
          ? 'warning'
          : 'ok'
      return {
        budgetId: b.id,
        nature: b.nature,
        category: b.category,
        departmentName: b.departmentName,
        monthlyLimit: b.monthlyLimit,
        spentAmount: spent,
        remainingAmount: round2(Math.max(0, b.monthlyLimit - spent)),
        utilizationPct,
        warningThresholdPct: b.warningThresholdPct,
        criticalThresholdPct: b.criticalThresholdPct,
        alertsEnabled: b.alertsEnabled,
        alertLevel,
      }
    })
  }

  async getSummary(organizationId: string, monthPrefix?: string) {
    const prisma = await getPrismaClientReady()
    let expenses: ExpenseEntity[] = []
    let recurring: RecurringExpenseEntity[] = []

    if (prisma) {
      const [expRows, recRows] = await Promise.all([
        prisma.expense.findMany({ where: { organizationId, deletedAt: null } }),
        prisma.recurringExpense.findMany({ where: { organizationId, deletedAt: null } }),
      ])
      expenses = expRows.map(mapPrismaExpense)
      recurring = recRows.map(mapPrismaRecurring)
    } else {
      const db = readDb()
      expenses = db.expenses.filter((e) => e.organizationId === organizationId && !e.deletedAt)
      recurring = db.recurringExpenses.filter((r) => r.organizationId === organizationId && !r.deletedAt)
    }

    const activeExpenses = expenses.filter((e) => e.status !== 'Cancelado')
    const budgetAlerts = await this.evaluateBudgetAlerts(organizationId, monthPrefix)

    const byNature: Record<string, number> = {}
    const byCategory: Record<string, number> = {}
    for (const e of activeExpenses) {
      byNature[e.expenseNature] = round2((byNature[e.expenseNature] || 0) + e.amount)
      byCategory[e.category] = round2((byCategory[e.category] || 0) + e.amount)
    }

    return {
      totalPolicies: expenses.length,
      pendingCount: expenses.filter((e) => e.status === 'Pendiente').length,
      approvedCount: expenses.filter((e) => e.status === 'Aprobado').length,
      paidCount: expenses.filter((e) => e.status === 'Pagado').length,
      cancelledCount: expenses.filter((e) => e.status === 'Cancelado').length,
      totalActiveSubtotal: round2(activeExpenses.reduce((acc, e) => acc + e.amount, 0)),
      totalActiveAmount: round2(activeExpenses.reduce((acc, e) => acc + e.total, 0)),
      totalPaidAmount: round2(
        expenses.filter((e) => e.status === 'Pagado').reduce((acc, e) => acc + e.total, 0)
      ),
      fixedTotal: round2(
        activeExpenses.filter((e) => e.costBehavior === 'Fijo').reduce((acc, e) => acc + e.amount, 0)
      ),
      variableTotal: round2(
        activeExpenses.filter((e) => e.costBehavior === 'Variable').reduce((acc, e) => acc + e.amount, 0)
      ),
      activeRecurringCount: recurring.filter((r) => r.active).length,
      alertsTriggeredCount: budgetAlerts.filter((a) => a.alertsEnabled && a.alertLevel !== 'ok').length,
      byNature,
      byCategory,
      budgetAlerts,
    }
  }

  // --------------------------------------------------------------------------
  // Expenses (Pólizas)
  // --------------------------------------------------------------------------
  async listExpenses(
    organizationId: string,
    query: PaginationQuery,
    filters: { status?: string; nature?: string; category?: string; costBehavior?: string }
  ): Promise<PaginatedResult<ExpenseEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const where: Prisma.ExpenseWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource } : {}),
        ...(query.externalId ? { externalId: query.externalId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.nature ? { expenseNature: filters.nature } : {}),
        ...(filters.category ? { category: filters.category } : {}),
        ...(filters.costBehavior ? { costBehavior: filters.costBehavior } : {}),
        ...(query.search.trim()
          ? {
              OR: [
                { folio: { contains: query.search.trim(), mode: 'insensitive' } },
                { description: { contains: query.search.trim(), mode: 'insensitive' } },
                { beneficiary: { contains: query.search.trim(), mode: 'insensitive' } },
                { referenceDoc: { contains: query.search.trim(), mode: 'insensitive' } },
                { departmentName: { contains: query.search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const sortField = EXPENSE_SORT_MAP[query.sortBy] || 'expenseDate'
      const [totalItems, rows] = await Promise.all([
        prisma.expense.count({ where }),
        prisma.expense.findMany({
          where,
          orderBy: { [sortField]: query.sortDir },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ])
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      return {
        data: rows.map(mapPrismaExpense),
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: query.page < totalPages,
          hasPrev: query.page > 1,
          requestId: '',
        },
      }
    }

    const db = readDb()
    let rows = db.expenses.filter((e) => e.organizationId === organizationId)
    if (filters.status) rows = rows.filter((e) => e.status === filters.status)
    if (filters.nature) rows = rows.filter((e) => e.expenseNature === filters.nature)
    if (filters.category) rows = rows.filter((e) => e.category === filters.category)
    if (filters.costBehavior) rows = rows.filter((e) => e.costBehavior === filters.costBehavior)

    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      { ...query, sortBy: query.sortBy || 'expenseDate' },
      '',
      ['folio', 'description', 'beneficiary', 'referenceDoc', 'departmentName']
    ) as unknown as PaginatedResult<ExpenseEntity>
  }

  async findExpenseById(organizationId: string, id: string): Promise<ExpenseEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.expense.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaExpense(row) : undefined
    }
    const db = readDb()
    return db.expenses.find((e) => e.organizationId === organizationId && e.id === id && !e.deletedAt)
  }

  async findExpenseByFolio(organizationId: string, folio: string): Promise<ExpenseEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.expense.findFirst({
        where: { organizationId, folio: { equals: folio, mode: 'insensitive' }, deletedAt: null },
      })
      return row ? mapPrismaExpense(row) : undefined
    }
    const db = readDb()
    return db.expenses.find(
      (e) =>
        e.organizationId === organizationId &&
        e.folio.toLowerCase() === folio.toLowerCase() &&
        !e.deletedAt
    )
  }

  async findExpenseByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<ExpenseEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.expense.findFirst({
        where: { organizationId, externalSource, externalId, deletedAt: null },
      })
      return row ? mapPrismaExpense(row) : undefined
    }
    const db = readDb()
    return db.expenses.find(
      (e) =>
        e.organizationId === organizationId &&
        e.externalSource === externalSource &&
        e.externalId === externalId &&
        !e.deletedAt
    )
  }

  async createExpense(
    organizationId: string,
    data: Omit<ExpenseEntity, 'id' | 'organizationId' | 'folio' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
      folio?: string | null
    }
  ): Promise<ExpenseEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx) => {
        const folio = data.folio?.trim() || (await allocatePrismaFolio(tx, organizationId, 'GST'))
        return tx.expense.create({
          data: {
            organizationId,
            folio,
            expenseDate: new Date(data.expenseDate),
            category: data.category,
            companyCategory: data.companyCategory,
            expenseNature: data.expenseNature,
            status: data.status,
            costBehavior: data.costBehavior,
            departmentId: data.departmentId,
            departmentName: data.departmentName,
            costCenter: data.costCenter,
            locationId: data.locationId,
            locationName: data.locationName,
            chartAccountId: data.chartAccountId,
            accountCode: data.accountCode,
            accountName: data.accountName,
            bankAccountId: data.bankAccountId,
            bankAccountName: data.bankAccountName,
            description: data.description,
            beneficiary: data.beneficiary,
            amount: data.amount,
            tax: data.tax,
            total: data.total,
            paymentMethod: data.paymentMethod,
            referenceDoc: data.referenceDoc,
            issuerRfc: data.issuerRfc,
            recordedBy: data.recordedBy,
            isRecurring: data.isRecurring,
            recurrenceId: data.recurrenceId,
            paidAt: data.paidAt ? new Date(data.paidAt) : null,
            notes: data.notes,
            externalId: data.externalId,
            externalSource: data.externalSource,
            externalSyncedAt: data.externalSyncedAt ? new Date(data.externalSyncedAt) : null,
          },
        })
      })
      return mapPrismaExpense(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const folio = data.folio?.trim() || nextFolio(organizationId, 'GST')
    const entity: ExpenseEntity = {
      id: crypto.randomUUID(),
      organizationId,
      folio,
      expenseDate: data.expenseDate,
      category: data.category,
      companyCategory: data.companyCategory,
      expenseNature: data.expenseNature,
      status: data.status,
      costBehavior: data.costBehavior,
      departmentId: data.departmentId,
      departmentName: data.departmentName,
      costCenter: data.costCenter,
      locationId: data.locationId,
      locationName: data.locationName,
      chartAccountId: data.chartAccountId,
      accountCode: data.accountCode,
      accountName: data.accountName,
      bankAccountId: data.bankAccountId,
      bankAccountName: data.bankAccountName,
      description: data.description,
      beneficiary: data.beneficiary,
      amount: data.amount,
      tax: data.tax,
      total: data.total,
      paymentMethod: data.paymentMethod,
      referenceDoc: data.referenceDoc,
      issuerRfc: data.issuerRfc,
      recordedBy: data.recordedBy,
      isRecurring: data.isRecurring,
      recurrenceId: data.recurrenceId,
      paidAt: data.paidAt,
      notes: data.notes,
      externalId: data.externalId,
      externalSource: data.externalSource,
      externalSyncedAt: data.externalSyncedAt,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.expenses.unshift(entity)
    persistDb(db)
    return entity
  }

  async updateExpense(
    organizationId: string,
    id: string,
    patch: Partial<ExpenseEntity>
  ): Promise<ExpenseEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.expense.findFirst({ where: { id, organizationId, deletedAt: null } })
      if (!existing) return undefined
      const updated = await prisma.expense.update({
        where: { id },
        data: {
          ...(patch.folio !== undefined ? { folio: patch.folio } : {}),
          ...(patch.expenseDate !== undefined ? { expenseDate: new Date(patch.expenseDate) } : {}),
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.companyCategory !== undefined ? { companyCategory: patch.companyCategory } : {}),
          ...(patch.expenseNature !== undefined ? { expenseNature: patch.expenseNature } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.costBehavior !== undefined ? { costBehavior: patch.costBehavior } : {}),
          ...(patch.departmentId !== undefined ? { departmentId: patch.departmentId } : {}),
          ...(patch.departmentName !== undefined ? { departmentName: patch.departmentName } : {}),
          ...(patch.costCenter !== undefined ? { costCenter: patch.costCenter } : {}),
          ...(patch.locationId !== undefined ? { locationId: patch.locationId } : {}),
          ...(patch.locationName !== undefined ? { locationName: patch.locationName } : {}),
          ...(patch.chartAccountId !== undefined ? { chartAccountId: patch.chartAccountId } : {}),
          ...(patch.accountCode !== undefined ? { accountCode: patch.accountCode } : {}),
          ...(patch.accountName !== undefined ? { accountName: patch.accountName } : {}),
          ...(patch.bankAccountId !== undefined ? { bankAccountId: patch.bankAccountId } : {}),
          ...(patch.bankAccountName !== undefined ? { bankAccountName: patch.bankAccountName } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.beneficiary !== undefined ? { beneficiary: patch.beneficiary } : {}),
          ...(patch.amount !== undefined ? { amount: patch.amount } : {}),
          ...(patch.tax !== undefined ? { tax: patch.tax } : {}),
          ...(patch.total !== undefined ? { total: patch.total } : {}),
          ...(patch.paymentMethod !== undefined ? { paymentMethod: patch.paymentMethod } : {}),
          ...(patch.referenceDoc !== undefined ? { referenceDoc: patch.referenceDoc } : {}),
          ...(patch.issuerRfc !== undefined ? { issuerRfc: patch.issuerRfc } : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
          ...(patch.externalId !== undefined ? { externalId: patch.externalId } : {}),
          ...(patch.externalSource !== undefined ? { externalSource: patch.externalSource } : {}),
          ...(patch.externalSyncedAt !== undefined
            ? { externalSyncedAt: patch.externalSyncedAt ? new Date(patch.externalSyncedAt) : null }
            : {}),
        },
      })
      return mapPrismaExpense(updated)
    }

    const db = readDb()
    const idx = db.expenses.findIndex(
      (e) => e.organizationId === organizationId && e.id === id && !e.deletedAt
    )
    if (idx === -1) return undefined
    const updated: ExpenseEntity = {
      ...db.expenses[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    }
    db.expenses[idx] = updated
    persistDb(db)
    return updated
  }

  async payExpense(
    organizationId: string,
    id: string,
    input: {
      bankAccountId?: string | null
      paymentMethod?: string
      referenceDoc?: string
      actorName: string
    }
  ): Promise<{ expense: ExpenseEntity; transaction: PaymentTransactionEntity }> {
    const now = new Date().toISOString()
    const prisma = await getPrismaClientReady()

    if (prisma) {
      return prisma.$transaction(async (tx) => {
        const exp = await tx.expense.findFirst({ where: { id, organizationId, deletedAt: null } })
        if (!exp) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Póliza de gasto no encontrada.')
        if (exp.status === 'Pagado') {
          throw new AppError(409, 'INVALID_STATE_TRANSITION', 'El gasto ya se encuentra pagado.')
        }
        if (exp.status === 'Cancelado') {
          throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede pagar una póliza cancelada.')
        }

        const bankId = input.bankAccountId ?? exp.bankAccountId
        if (!bankId) {
          throw new AppError(422, 'VALIDATION_ERROR', 'Debe indicar una cuenta bancaria para liquidar el gasto.')
        }
        const bank = await tx.bankAccount.findFirst({ where: { id: bankId, organizationId, deletedAt: null } })
        if (!bank) {
          throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria no encontrada en la organización.')
        }

        const amountTotal = round2(Number(exp.total))
        const bankBal = round2(Number(bank.balance))
        if (bankBal < amountTotal) {
          throw new AppError(
            409,
            'INSUFFICIENT_FUNDS',
            `Fondos insuficientes en ${bank.bankName} (saldo $${bankBal.toFixed(2)}, requerido $${amountTotal.toFixed(2)}).`
          )
        }

        await tx.bankAccount.update({
          where: { id: bank.id },
          data: { balance: round2(bankBal - amountTotal) },
        })
        if (bank.chartAccountId) {
          const chart = await tx.chartAccount.findFirst({ where: { id: bank.chartAccountId, organizationId, deletedAt: null } })
          if (chart) {
            await tx.chartAccount.update({
              where: { id: chart.id },
              data: { balance: round2(Number(chart.balance) - amountTotal) },
            })
          }
        }
        if (exp.chartAccountId) {
          const expChart = await tx.chartAccount.findFirst({ where: { id: exp.chartAccountId, organizationId, deletedAt: null } })
          if (expChart) {
            await tx.chartAccount.update({
              where: { id: expChart.id },
              data: { balance: round2(Number(expChart.balance) + Number(exp.amount)) },
            })
          }
        }

        const txnFolio = await allocatePrismaFolio(tx, organizationId, 'PAG')
        const createdTxn = await tx.paymentTransaction.create({
          data: {
            organizationId,
            folio: txnFolio,
            transactionDate: new Date(now),
            type: 'Gasto operativo',
            entityName: exp.beneficiary,
            reference: `${input.referenceDoc?.trim() || exp.referenceDoc || exp.folio} · ${exp.description.slice(0, 80)}`,
            amount: amountTotal,
            currency: bank.currency,
            method: input.paymentMethod?.trim() || exp.paymentMethod,
            bankAccountId: bank.id,
            accountName: bank.bankName,
            expenseId: exp.id,
            notes: `Pago de póliza ${exp.folio}`,
            actorName: input.actorName,
          },
        })

        const updatedExp = await tx.expense.update({
          where: { id: exp.id },
          data: {
            status: 'Pagado',
            bankAccountId: bank.id,
            bankAccountName: bank.bankName,
            paymentMethod: input.paymentMethod?.trim() || exp.paymentMethod,
            referenceDoc: input.referenceDoc?.trim() || exp.referenceDoc,
            paidAt: new Date(now),
          },
        })

        return {
          expense: mapPrismaExpense(updatedExp),
          transaction: {
            id: createdTxn.id,
            organizationId: createdTxn.organizationId,
            folio: createdTxn.folio,
            transactionDate: createdTxn.transactionDate.toISOString(),
            type: 'Gasto operativo',
            entityName: createdTxn.entityName,
            reference: createdTxn.reference,
            amount: Number(createdTxn.amount),
            currency: createdTxn.currency,
            method: createdTxn.method,
            bankAccountId: createdTxn.bankAccountId,
            accountName: createdTxn.accountName,
            receivableId: createdTxn.receivableId,
            payableId: createdTxn.payableId,
            ebpBatchId: createdTxn.ebpBatchId,
            notes: createdTxn.notes,
            actorName: createdTxn.actorName,
            externalId: createdTxn.externalId,
            externalSource: createdTxn.externalSource,
            externalSyncedAt: createdTxn.externalSyncedAt ? createdTxn.externalSyncedAt.toISOString() : null,
            createdAt: createdTxn.createdAt.toISOString(),
            updatedAt: createdTxn.updatedAt.toISOString(),
            deletedAt: createdTxn.deletedAt ? createdTxn.deletedAt.toISOString() : null,
          },
        }
      })
    }

    const db = readDb()
    const idx = db.expenses.findIndex(
      (e) => e.organizationId === organizationId && e.id === id && !e.deletedAt
    )
    if (idx === -1) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Póliza de gasto no encontrada.')
    const exp = db.expenses[idx]
    if (exp.status === 'Pagado') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'El gasto ya se encuentra pagado.')
    }
    if (exp.status === 'Cancelado') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede pagar una póliza cancelada.')
    }

    const bankId = input.bankAccountId ?? exp.bankAccountId
    if (!bankId) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Debe indicar una cuenta bancaria para liquidar el gasto.')
    }
    const bankIdx = db.bankAccounts.findIndex(
      (b) => b.organizationId === organizationId && b.id === bankId && !b.deletedAt
    )
    if (bankIdx === -1) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria no encontrada en la organización.')
    }

    const bank = db.bankAccounts[bankIdx]
    const amountTotal = round2(exp.total)
    if (bank.balance < amountTotal) {
      throw new AppError(
        409,
        'INSUFFICIENT_FUNDS',
        `Fondos insuficientes en ${bank.bankName} (saldo $${bank.balance.toFixed(2)}, requerido $${amountTotal.toFixed(2)}).`
      )
    }

    db.bankAccounts[bankIdx] = {
      ...bank,
      balance: round2(bank.balance - amountTotal),
      updatedAt: now,
    }
    if (bank.chartAccountId) {
      const cIdx = db.chartAccounts.findIndex(
        (c) => c.organizationId === organizationId && c.id === bank.chartAccountId && !c.deletedAt
      )
      if (cIdx !== -1) {
        db.chartAccounts[cIdx] = {
          ...db.chartAccounts[cIdx],
          balance: round2(db.chartAccounts[cIdx].balance - amountTotal),
          updatedAt: now,
        }
      }
    }
    if (exp.chartAccountId) {
      const cIdx = db.chartAccounts.findIndex(
        (c) => c.organizationId === organizationId && c.id === exp.chartAccountId && !c.deletedAt
      )
      if (cIdx !== -1) {
        db.chartAccounts[cIdx] = {
          ...db.chartAccounts[cIdx],
          balance: round2(db.chartAccounts[cIdx].balance + exp.amount),
          updatedAt: now,
        }
      }
    }

    const txn: PaymentTransactionEntity = {
      id: crypto.randomUUID(),
      organizationId,
      folio: nextFolio(organizationId, 'PAG'),
      transactionDate: now,
      type: 'Gasto operativo',
      entityName: exp.beneficiary,
      reference: `${input.referenceDoc?.trim() || exp.referenceDoc || exp.folio} · ${exp.description.slice(0, 80)}`,
      amount: amountTotal,
      currency: bank.currency,
      method: input.paymentMethod?.trim() || exp.paymentMethod,
      bankAccountId: bank.id,
      accountName: bank.bankName,
      receivableId: null,
      payableId: null,
      ebpBatchId: null,
      notes: `Pago de póliza ${exp.folio}`,
      actorName: input.actorName,
      externalId: null,
      externalSource: null,
      externalSyncedAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.paymentTransactions.unshift(txn)

    const updatedExp: ExpenseEntity = {
      ...exp,
      status: 'Pagado',
      bankAccountId: bank.id,
      bankAccountName: bank.bankName,
      paymentMethod: input.paymentMethod?.trim() || exp.paymentMethod,
      referenceDoc: input.referenceDoc?.trim() || exp.referenceDoc,
      paidAt: now,
      updatedAt: now,
    }
    db.expenses[idx] = updatedExp
    persistDb(db)

    return { expense: updatedExp, transaction: txn }
  }

  async softDeleteExpense(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.expense.findFirst({ where: { id, organizationId, deletedAt: null } })
      if (!existing) return false
      await prisma.expense.update({ where: { id }, data: { deletedAt: new Date() } })
      return true
    }
    const db = readDb()
    const idx = db.expenses.findIndex(
      (e) => e.organizationId === organizationId && e.id === id && !e.deletedAt
    )
    if (idx === -1) return false
    db.expenses[idx] = { ...db.expenses[idx], deletedAt: new Date().toISOString() }
    persistDb(db)
    return true
  }

  // --------------------------------------------------------------------------
  // Budgets
  // --------------------------------------------------------------------------
  async listBudgets(
    organizationId: string,
    query: PaginationQuery,
    filters: { nature?: string; activeOnly?: boolean }
  ): Promise<PaginatedResult<ExpenseBudgetEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const where: Prisma.ExpenseBudgetWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource } : {}),
        ...(query.externalId ? { externalId: query.externalId } : {}),
        ...(filters.nature ? { nature: filters.nature } : {}),
        ...(filters.activeOnly ? { active: true } : {}),
        ...(query.search.trim()
          ? {
              OR: [
                { nature: { contains: query.search.trim(), mode: 'insensitive' } },
                { category: { contains: query.search.trim(), mode: 'insensitive' } },
                { departmentName: { contains: query.search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      }
      const sortField = BUDGET_SORT_MAP[query.sortBy] || 'nature'
      const [totalItems, rows] = await Promise.all([
        prisma.expenseBudget.count({ where }),
        prisma.expenseBudget.findMany({
          where,
          orderBy: { [sortField]: query.sortDir },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ])
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      return {
        data: rows.map(mapPrismaBudget),
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: query.page < totalPages,
          hasPrev: query.page > 1,
          requestId: '',
        },
      }
    }

    const db = readDb()
    let rows = db.expenseBudgets.filter((b) => b.organizationId === organizationId)
    if (filters.nature) rows = rows.filter((b) => b.nature === filters.nature)
    if (filters.activeOnly) rows = rows.filter((b) => b.active)

    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      { ...query, sortBy: query.sortBy || 'nature' },
      '',
      ['nature', 'category', 'departmentName']
    ) as unknown as PaginatedResult<ExpenseBudgetEntity>
  }

  async findBudgetById(organizationId: string, id: string): Promise<ExpenseBudgetEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.expenseBudget.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaBudget(row) : undefined
    }
    const db = readDb()
    return db.expenseBudgets.find(
      (b) => b.organizationId === organizationId && b.id === id && !b.deletedAt
    )
  }

  async findBudgetByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<ExpenseBudgetEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.expenseBudget.findFirst({
        where: { organizationId, externalSource, externalId, deletedAt: null },
      })
      return row ? mapPrismaBudget(row) : undefined
    }
    const db = readDb()
    return db.expenseBudgets.find(
      (b) =>
        b.organizationId === organizationId &&
        b.externalSource === externalSource &&
        b.externalId === externalId &&
        !b.deletedAt
    )
  }

  async createBudget(
    organizationId: string,
    data: Omit<ExpenseBudgetEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<ExpenseBudgetEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.expenseBudget.create({
        data: {
          organizationId,
          nature: data.nature,
          category: data.category,
          departmentId: data.departmentId,
          departmentName: data.departmentName,
          monthlyLimit: data.monthlyLimit,
          warningThresholdPct: data.warningThresholdPct,
          criticalThresholdPct: data.criticalThresholdPct,
          alertsEnabled: data.alertsEnabled,
          active: data.active,
          externalId: data.externalId,
          externalSource: data.externalSource,
          externalSyncedAt: data.externalSyncedAt ? new Date(data.externalSyncedAt) : null,
        },
      })
      return mapPrismaBudget(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const entity: ExpenseBudgetEntity = {
      id: crypto.randomUUID(),
      organizationId,
      ...data,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.expenseBudgets.unshift(entity)
    persistDb(db)
    return entity
  }

  async updateBudget(
    organizationId: string,
    id: string,
    patch: Partial<ExpenseBudgetEntity>
  ): Promise<ExpenseBudgetEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.expenseBudget.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined
      const updated = await prisma.expenseBudget.update({
        where: { id },
        data: {
          ...(patch.nature !== undefined ? { nature: patch.nature } : {}),
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.departmentId !== undefined ? { departmentId: patch.departmentId } : {}),
          ...(patch.departmentName !== undefined ? { departmentName: patch.departmentName } : {}),
          ...(patch.monthlyLimit !== undefined ? { monthlyLimit: patch.monthlyLimit } : {}),
          ...(patch.warningThresholdPct !== undefined
            ? { warningThresholdPct: patch.warningThresholdPct }
            : {}),
          ...(patch.criticalThresholdPct !== undefined
            ? { criticalThresholdPct: patch.criticalThresholdPct }
            : {}),
          ...(patch.alertsEnabled !== undefined ? { alertsEnabled: patch.alertsEnabled } : {}),
          ...(patch.active !== undefined ? { active: patch.active } : {}),
          ...(patch.externalId !== undefined ? { externalId: patch.externalId } : {}),
          ...(patch.externalSource !== undefined ? { externalSource: patch.externalSource } : {}),
          ...(patch.externalSyncedAt !== undefined
            ? { externalSyncedAt: patch.externalSyncedAt ? new Date(patch.externalSyncedAt) : null }
            : {}),
        },
      })
      return mapPrismaBudget(updated)
    }

    const db = readDb()
    const idx = db.expenseBudgets.findIndex(
      (b) => b.organizationId === organizationId && b.id === id && !b.deletedAt
    )
    if (idx === -1) return undefined
    const updated: ExpenseBudgetEntity = {
      ...db.expenseBudgets[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    }
    db.expenseBudgets[idx] = updated
    persistDb(db)
    return updated
  }

  async softDeleteBudget(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.expenseBudget.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return false
      await prisma.expenseBudget.update({ where: { id }, data: { deletedAt: new Date() } })
      return true
    }
    const db = readDb()
    const idx = db.expenseBudgets.findIndex(
      (b) => b.organizationId === organizationId && b.id === id && !b.deletedAt
    )
    if (idx === -1) return false
    db.expenseBudgets[idx] = { ...db.expenseBudgets[idx], deletedAt: new Date().toISOString() }
    persistDb(db)
    return true
  }

  // --------------------------------------------------------------------------
  // Recurring Expenses
  // --------------------------------------------------------------------------
  async listRecurring(
    organizationId: string,
    query: PaginationQuery,
    filters: { activeOnly?: boolean; frequency?: string }
  ): Promise<PaginatedResult<RecurringExpenseEntity>> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const where: Prisma.RecurringExpenseWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource } : {}),
        ...(query.externalId ? { externalId: query.externalId } : {}),
        ...(filters.activeOnly ? { active: true } : {}),
        ...(filters.frequency ? { frequency: filters.frequency } : {}),
        ...(query.search.trim()
          ? {
              OR: [
                { title: { contains: query.search.trim(), mode: 'insensitive' } },
                { beneficiary: { contains: query.search.trim(), mode: 'insensitive' } },
                { category: { contains: query.search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      }
      const sortField = RECURRING_SORT_MAP[query.sortBy] || 'nextRunDate'
      const [totalItems, rows] = await Promise.all([
        prisma.recurringExpense.count({ where }),
        prisma.recurringExpense.findMany({
          where,
          orderBy: { [sortField]: query.sortDir },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ])
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      return {
        data: rows.map(mapPrismaRecurring),
        meta: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems,
          totalPages,
          hasNext: query.page < totalPages,
          hasPrev: query.page > 1,
          requestId: '',
        },
      }
    }

    const db = readDb()
    let rows = db.recurringExpenses.filter((r) => r.organizationId === organizationId)
    if (filters.activeOnly) rows = rows.filter((r) => r.active)
    if (filters.frequency) rows = rows.filter((r) => r.frequency === filters.frequency)

    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      { ...query, sortBy: query.sortBy || 'nextRunDate' },
      '',
      ['title', 'beneficiary', 'category', 'departmentName']
    ) as unknown as PaginatedResult<RecurringExpenseEntity>
  }

  async findRecurringById(organizationId: string, id: string): Promise<RecurringExpenseEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.recurringExpense.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaRecurring(row) : undefined
    }
    const db = readDb()
    return db.recurringExpenses.find(
      (r) => r.organizationId === organizationId && r.id === id && !r.deletedAt
    )
  }

  async findRecurringByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<RecurringExpenseEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.recurringExpense.findFirst({
        where: { organizationId, externalSource, externalId, deletedAt: null },
      })
      return row ? mapPrismaRecurring(row) : undefined
    }
    const db = readDb()
    return db.recurringExpenses.find(
      (r) =>
        r.organizationId === organizationId &&
        r.externalSource === externalSource &&
        r.externalId === externalId &&
        !r.deletedAt
    )
  }

  async createRecurring(
    organizationId: string,
    data: Omit<RecurringExpenseEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<RecurringExpenseEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.recurringExpense.create({
        data: {
          organizationId,
          title: data.title,
          nature: data.nature,
          category: data.category,
          costBehavior: data.costBehavior,
          beneficiary: data.beneficiary,
          description: data.description,
          amount: data.amount,
          hasTax: data.hasTax,
          paymentMethod: data.paymentMethod,
          bankAccountId: data.bankAccountId,
          bankAccountName: data.bankAccountName,
          departmentId: data.departmentId,
          departmentName: data.departmentName,
          costCenter: data.costCenter,
          locationId: data.locationId,
          locationName: data.locationName,
          chartAccountId: data.chartAccountId,
          accountCode: data.accountCode,
          accountName: data.accountName,
          frequency: data.frequency,
          nextRunDate: new Date(data.nextRunDate),
          lastGeneratedDate: data.lastGeneratedDate ? new Date(data.lastGeneratedDate) : null,
          active: data.active,
          externalId: data.externalId,
          externalSource: data.externalSource,
          externalSyncedAt: data.externalSyncedAt ? new Date(data.externalSyncedAt) : null,
        },
      })
      return mapPrismaRecurring(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const entity: RecurringExpenseEntity = {
      id: crypto.randomUUID(),
      organizationId,
      ...data,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.recurringExpenses.unshift(entity)
    persistDb(db)
    return entity
  }

  async updateRecurring(
    organizationId: string,
    id: string,
    patch: Partial<RecurringExpenseEntity>
  ): Promise<RecurringExpenseEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.recurringExpense.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined
      const updated = await prisma.recurringExpense.update({
        where: { id },
        data: {
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.nature !== undefined ? { nature: patch.nature } : {}),
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.costBehavior !== undefined ? { costBehavior: patch.costBehavior } : {}),
          ...(patch.beneficiary !== undefined ? { beneficiary: patch.beneficiary } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.amount !== undefined ? { amount: patch.amount } : {}),
          ...(patch.hasTax !== undefined ? { hasTax: patch.hasTax } : {}),
          ...(patch.paymentMethod !== undefined ? { paymentMethod: patch.paymentMethod } : {}),
          ...(patch.bankAccountId !== undefined ? { bankAccountId: patch.bankAccountId } : {}),
          ...(patch.bankAccountName !== undefined ? { bankAccountName: patch.bankAccountName } : {}),
          ...(patch.departmentId !== undefined ? { departmentId: patch.departmentId } : {}),
          ...(patch.departmentName !== undefined ? { departmentName: patch.departmentName } : {}),
          ...(patch.costCenter !== undefined ? { costCenter: patch.costCenter } : {}),
          ...(patch.locationId !== undefined ? { locationId: patch.locationId } : {}),
          ...(patch.locationName !== undefined ? { locationName: patch.locationName } : {}),
          ...(patch.chartAccountId !== undefined ? { chartAccountId: patch.chartAccountId } : {}),
          ...(patch.accountCode !== undefined ? { accountCode: patch.accountCode } : {}),
          ...(patch.accountName !== undefined ? { accountName: patch.accountName } : {}),
          ...(patch.frequency !== undefined ? { frequency: patch.frequency } : {}),
          ...(patch.nextRunDate !== undefined ? { nextRunDate: new Date(patch.nextRunDate) } : {}),
          ...(patch.lastGeneratedDate !== undefined
            ? { lastGeneratedDate: patch.lastGeneratedDate ? new Date(patch.lastGeneratedDate) : null }
            : {}),
          ...(patch.active !== undefined ? { active: patch.active } : {}),
          ...(patch.externalId !== undefined ? { externalId: patch.externalId } : {}),
          ...(patch.externalSource !== undefined ? { externalSource: patch.externalSource } : {}),
          ...(patch.externalSyncedAt !== undefined
            ? { externalSyncedAt: patch.externalSyncedAt ? new Date(patch.externalSyncedAt) : null }
            : {}),
        },
      })
      return mapPrismaRecurring(updated)
    }

    const db = readDb()
    const idx = db.recurringExpenses.findIndex(
      (r) => r.organizationId === organizationId && r.id === id && !r.deletedAt
    )
    if (idx === -1) return undefined
    const updated: RecurringExpenseEntity = {
      ...db.recurringExpenses[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    }
    db.recurringExpenses[idx] = updated
    persistDb(db)
    return updated
  }

  async runRecurring(
    organizationId: string,
    id: string,
    actorName: string,
    runDate?: string
  ): Promise<{ recurring: RecurringExpenseEntity; expense: ExpenseEntity }> {
    const rec = await this.findRecurringById(organizationId, id)
    if (!rec) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Plantilla de gasto recurrente no encontrada.')
    if (!rec.active) {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'La plantilla recurrente está pausada.')
    }

    const effectiveDate = runDate || new Date().toISOString().slice(0, 10)
    const tax = rec.hasTax ? round2(rec.amount * 0.16) : 0
    const total = round2(rec.amount + tax)
    const companyCategory: CompanyExpenseCategory =
      rec.nature === 'Financiero'
        ? 'Gastos financieros'
        : rec.nature === 'Operativo' || rec.nature === 'Costo de venta'
        ? 'Gastos operativos'
        : 'Gastos administrativos'

    const expense = await this.createExpense(organizationId, {
      expenseDate: effectiveDate,
      category: rec.category,
      companyCategory,
      expenseNature: rec.nature,
      status: 'Pendiente',
      costBehavior: rec.costBehavior,
      departmentId: rec.departmentId,
      departmentName: rec.departmentName,
      costCenter: rec.costCenter,
      locationId: rec.locationId,
      locationName: rec.locationName,
      chartAccountId: rec.chartAccountId,
      accountCode: rec.accountCode,
      accountName: rec.accountName,
      bankAccountId: rec.bankAccountId,
      bankAccountName: rec.bankAccountName,
      description: rec.description,
      beneficiary: rec.beneficiary,
      amount: rec.amount,
      tax,
      total,
      paymentMethod: rec.paymentMethod,
      referenceDoc: `REC-${effectiveDate.replace(/-/g, '')}`,
      issuerRfc: null,
      recordedBy: actorName,
      isRecurring: true,
      recurrenceId: rec.id,
      paidAt: null,
      notes: `Generado desde plantilla recurrente: ${rec.title}`,
      externalId: null,
      externalSource: null,
      externalSyncedAt: null,
    })

    const nextRunDate = advanceDateByFrequency(rec.nextRunDate || effectiveDate, rec.frequency)
    const updatedRec = await this.updateRecurring(organizationId, rec.id, {
      lastGeneratedDate: effectiveDate,
      nextRunDate,
    })

    return {
      recurring: updatedRec || rec,
      expense,
    }
  }

  async softDeleteRecurring(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.recurringExpense.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return false
      await prisma.recurringExpense.update({ where: { id }, data: { deletedAt: new Date() } })
      return true
    }
    const db = readDb()
    const idx = db.recurringExpenses.findIndex(
      (r) => r.organizationId === organizationId && r.id === id && !r.deletedAt
    )
    if (idx === -1) return false
    db.recurringExpenses[idx] = { ...db.recurringExpenses[idx], deletedAt: new Date().toISOString() }
    persistDb(db)
    return true
  }
}
