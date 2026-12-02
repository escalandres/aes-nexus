import type {
  CompanyExpenseCategory,
  ExpenseBudgetEntity,
  ExpenseCategory,
  ExpenseEntity,
  ExpenseNature,
  ExpenseRecurrenceFrequency,
  RecurringExpenseEntity,
} from '../db/storage.ts'
import { AppError } from '../errors/AppError.ts'
import { AdminRepository } from '../repositories/admin.repository.ts'
import { AuditRepository } from '../repositories/audit.repository.ts'
import { FinanzasRepository } from '../repositories/finanzas.repository.ts'
import { GastosRepository } from '../repositories/gastos.repository.ts'
import type { PaginationQuery, TenantContext } from '../types/common.ts'
import { resolveExternalFields } from './integrations.service.ts'

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

function resolveDefaultNature(category: ExpenseCategory): ExpenseNature {
  if (category === 'Impuestos y derechos') return 'Impuestos'
  if (category === 'Comisiones e intereses') return 'Financiero'
  if (category === 'Servicios' || category === 'Logística y fletes' || category === 'Viáticos y representación') {
    return 'Operativo'
  }
  return 'Administrativo'
}

function resolveCompanyCategory(nature: ExpenseNature): CompanyExpenseCategory {
  if (nature === 'Financiero') return 'Gastos financieros'
  if (nature === 'Operativo' || nature === 'Costo de venta') return 'Gastos operativos'
  return 'Gastos administrativos'
}

export class GastosService {
  private readonly gastosRepo = new GastosRepository()
  private readonly adminRepo = new AdminRepository()
  private readonly finanzasRepo = new FinanzasRepository()
  private readonly auditRepo = new AuditRepository()

  // --- Summary & Budget Alerts ---
  async getSummary(ctx: TenantContext, monthPrefix?: string) {
    return this.gastosRepo.getSummary(ctx.organizationId, monthPrefix)
  }

  async listBudgetAlerts(ctx: TenantContext, monthPrefix?: string) {
    return this.gastosRepo.evaluateBudgetAlerts(ctx.organizationId, monthPrefix)
  }

  // --- Expenses ---
  async listExpenses(
    ctx: TenantContext,
    query: PaginationQuery,
    filters: { status?: string; nature?: string; category?: string; costBehavior?: string }
  ) {
    return this.gastosRepo.listExpenses(ctx.organizationId, query, filters)
  }

  async getExpense(ctx: TenantContext, id: string): Promise<ExpenseEntity> {
    const found = await this.gastosRepo.findExpenseById(ctx.organizationId, id)
    if (!found) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Póliza de gasto no encontrada.')
    }
    return found
  }

  async createExpense(
    ctx: TenantContext,
    input: {
      folio?: string | null
      expenseDate?: string
      category: ExpenseCategory
      companyCategory?: CompanyExpenseCategory
      expenseNature?: ExpenseNature
      costBehavior?: 'Fijo' | 'Variable'
      departmentId?: string | null
      departmentName?: string | null
      costCenter?: string | null
      locationId?: string | null
      locationName?: string | null
      chartAccountId?: string | null
      accountCode?: string | null
      accountName?: string | null
      bankAccountId?: string | null
      bankAccountName?: string | null
      description: string
      beneficiary: string
      amount: number
      tax?: number
      paymentMethod?: string
      referenceDoc?: string | null
      issuerRfc?: string | null
      isRecurring?: boolean
      recurrenceId?: string | null
      notes?: string | null
      externalId?: string | null
      externalSource?: string | null
    }
  ): Promise<ExpenseEntity> {
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const dupExt = await this.gastosRepo.findExpenseByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (dupExt) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe un gasto vinculado a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }
    if (input.folio?.trim()) {
      const dupFolio = await this.gastosRepo.findExpenseByFolio(ctx.organizationId, input.folio.trim())
      if (dupFolio) {
        throw new AppError(409, 'DUPLICATE_FOLIO', `El folio '${input.folio.trim()}' ya existe.`)
      }
    }

    let departmentName = input.departmentName?.trim() || null
    let costCenter = input.costCenter?.trim() || null
    if (input.departmentId) {
      const dept = await this.adminRepo.findDepartmentById(ctx.organizationId, input.departmentId)
      if (!dept) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Departamento no encontrado en la organización.')
      departmentName = dept.name
      costCenter = costCenter || dept.costCenter
    }

    let locationName = input.locationName?.trim() || null
    if (input.locationId) {
      const loc = await this.adminRepo.findLocationById(ctx.organizationId, input.locationId)
      if (!loc) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Ubicación no encontrada en la organización.')
      locationName = loc.name
    }

    let accountCode = input.accountCode?.trim() || null
    let accountName = input.accountName?.trim() || null
    if (input.chartAccountId) {
      const acc = await this.finanzasRepo.findChartAccountById(ctx.organizationId, input.chartAccountId)
      if (!acc) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta contable no encontrada en la organización.')
      accountCode = acc.code
      accountName = acc.name
    }

    let bankAccountName = input.bankAccountName?.trim() || null
    if (input.bankAccountId) {
      const bank = await this.finanzasRepo.findBankAccountById(ctx.organizationId, input.bankAccountId)
      if (!bank) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria no encontrada en la organización.')
      bankAccountName = bank.bankName
    }

    if (input.recurrenceId) {
      const rec = await this.gastosRepo.findRecurringById(ctx.organizationId, input.recurrenceId)
      if (!rec) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Plantilla recurrente no encontrada.')
    }

    const expenseNature = input.expenseNature || resolveDefaultNature(input.category)
    const companyCategory = input.companyCategory || resolveCompanyCategory(expenseNature)
    const amount = round2(input.amount)
    const tax = round2(input.tax ?? 0)
    const total = round2(amount + tax)

    const created = await this.gastosRepo.createExpense(ctx.organizationId, {
      folio: input.folio?.trim() || null,
      expenseDate: input.expenseDate || new Date().toISOString().slice(0, 10),
      category: input.category,
      companyCategory,
      expenseNature,
      status: 'Pendiente',
      costBehavior: input.costBehavior || 'Fijo',
      departmentId: input.departmentId ?? null,
      departmentName,
      costCenter,
      locationId: input.locationId ?? null,
      locationName,
      chartAccountId: input.chartAccountId ?? null,
      accountCode,
      accountName,
      bankAccountId: input.bankAccountId ?? null,
      bankAccountName,
      description: input.description.trim(),
      beneficiary: input.beneficiary.trim(),
      amount,
      tax,
      total,
      paymentMethod: input.paymentMethod?.trim() || 'Transferencia SPEI',
      referenceDoc: input.referenceDoc?.trim() || null,
      issuerRfc: input.issuerRfc?.trim().toUpperCase() || null,
      recordedBy: ctx.actorName,
      isRecurring: Boolean(input.isRecurring || input.recurrenceId),
      recurrenceId: input.recurrenceId ?? null,
      paidAt: null,
      notes: input.notes?.trim() || null,
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Póliza de Gasto',
      entityId: created.id,
      summary: `Registro de gasto ${created.folio} · ${created.beneficiary} ($${created.total.toFixed(2)}).`,
      externalId: created.externalId,
      externalSource: created.externalSource,
      externalSyncedAt: created.externalSyncedAt,
    })

    return created
  }

  async updateExpense(
    ctx: TenantContext,
    id: string,
    input: Partial<{
      expenseDate: string
      category: ExpenseCategory
      companyCategory: CompanyExpenseCategory
      expenseNature: ExpenseNature
      costBehavior: 'Fijo' | 'Variable'
      departmentId: string | null
      departmentName: string | null
      costCenter: string | null
      locationId: string | null
      locationName: string | null
      chartAccountId: string | null
      accountCode: string | null
      accountName: string | null
      bankAccountId: string | null
      bankAccountName: string | null
      description: string
      beneficiary: string
      amount: number
      tax: number
      paymentMethod: string
      referenceDoc: string | null
      issuerRfc: string | null
      notes: string | null
    }>
  ): Promise<ExpenseEntity> {
    const existing = await this.getExpense(ctx, id)
    if (existing.status === 'Pagado' && (input.amount !== undefined || input.tax !== undefined)) {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se pueden modificar montos de un gasto ya pagado.')
    }
    if (existing.status === 'Cancelado') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede editar un gasto cancelado.')
    }

    const patch: Partial<ExpenseEntity> = {}
    if (input.expenseDate !== undefined) patch.expenseDate = input.expenseDate
    if (input.category !== undefined) patch.category = input.category
    if (input.expenseNature !== undefined) {
      patch.expenseNature = input.expenseNature
      patch.companyCategory = input.companyCategory || resolveCompanyCategory(input.expenseNature)
    } else if (input.companyCategory !== undefined) {
      patch.companyCategory = input.companyCategory
    }
    if (input.costBehavior !== undefined) patch.costBehavior = input.costBehavior
    if (input.description !== undefined) patch.description = input.description.trim()
    if (input.beneficiary !== undefined) patch.beneficiary = input.beneficiary.trim()
    if (input.paymentMethod !== undefined) patch.paymentMethod = input.paymentMethod.trim()
    if (input.referenceDoc !== undefined) patch.referenceDoc = input.referenceDoc?.trim() || null
    if (input.issuerRfc !== undefined) patch.issuerRfc = input.issuerRfc?.trim().toUpperCase() || null
    if (input.notes !== undefined) patch.notes = input.notes?.trim() || null

    if (input.departmentId !== undefined) {
      if (input.departmentId) {
        const dept = await this.adminRepo.findDepartmentById(ctx.organizationId, input.departmentId)
        if (!dept) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Departamento no encontrado.')
        patch.departmentId = dept.id
        patch.departmentName = dept.name
        patch.costCenter = input.costCenter ?? dept.costCenter
      } else {
        patch.departmentId = null
        patch.departmentName = input.departmentName ?? null
      }
    } else if (input.departmentName !== undefined) {
      patch.departmentName = input.departmentName
    }
    if (input.costCenter !== undefined) patch.costCenter = input.costCenter

    if (input.locationId !== undefined) {
      if (input.locationId) {
        const loc = await this.adminRepo.findLocationById(ctx.organizationId, input.locationId)
        if (!loc) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Ubicación no encontrada.')
        patch.locationId = loc.id
        patch.locationName = loc.name
      } else {
        patch.locationId = null
        patch.locationName = input.locationName ?? null
      }
    } else if (input.locationName !== undefined) {
      patch.locationName = input.locationName
    }

    if (input.chartAccountId !== undefined) {
      if (input.chartAccountId) {
        const acc = await this.finanzasRepo.findChartAccountById(ctx.organizationId, input.chartAccountId)
        if (!acc) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta contable no encontrada.')
        patch.chartAccountId = acc.id
        patch.accountCode = acc.code
        patch.accountName = acc.name
      } else {
        patch.chartAccountId = null
      }
    }
    if (input.bankAccountId !== undefined) {
      if (input.bankAccountId) {
        const bank = await this.finanzasRepo.findBankAccountById(ctx.organizationId, input.bankAccountId)
        if (!bank) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria no encontrada.')
        patch.bankAccountId = bank.id
        patch.bankAccountName = bank.bankName
      } else {
        patch.bankAccountId = null
      }
    }

    const nextAmount = input.amount !== undefined ? round2(input.amount) : existing.amount
    const nextTax = input.tax !== undefined ? round2(input.tax) : existing.tax
    patch.amount = nextAmount
    patch.tax = nextTax
    patch.total = round2(nextAmount + nextTax)

    const updated = await this.gastosRepo.updateExpense(ctx.organizationId, id, patch)
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Póliza de gasto no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Póliza de Gasto',
      entityId: updated.id,
      summary: `Actualización de póliza ${updated.folio}.`,
    })

    return updated
  }

  async approveExpense(ctx: TenantContext, id: string): Promise<ExpenseEntity> {
    const existing = await this.getExpense(ctx, id)
    if (existing.status !== 'Pendiente') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Solo se pueden aprobar gastos en estado Pendiente (actual: ${existing.status}).`
      )
    }
    const updated = await this.gastosRepo.updateExpense(ctx.organizationId, id, { status: 'Aprobado' })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Póliza no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Póliza de Gasto',
      entityId: updated.id,
      summary: `Aprobación de gasto ${updated.folio} ($${updated.total.toFixed(2)}).`,
    })
    return updated
  }

  async payExpense(
    ctx: TenantContext,
    id: string,
    input: { bankAccountId?: string | null; paymentMethod?: string; referenceDoc?: string }
  ) {
    const result = await this.gastosRepo.payExpense(ctx.organizationId, id, {
      ...input,
      actorName: ctx.actorName,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Póliza de Gasto',
      entityId: result.expense.id,
      summary: `Pago aplicado a póliza ${result.expense.folio} desde ${result.expense.bankAccountName} ($${result.expense.total.toFixed(2)}).`,
    })

    return result
  }

  async cancelExpense(ctx: TenantContext, id: string): Promise<ExpenseEntity> {
    const existing = await this.getExpense(ctx, id)
    if (existing.status === 'Pagado') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede cancelar una póliza ya pagada.')
    }
    if (existing.status === 'Cancelado') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'La póliza ya está cancelada.')
    }

    const updated = await this.gastosRepo.updateExpense(ctx.organizationId, id, { status: 'Cancelado' })
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Póliza no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Póliza de Gasto',
      entityId: updated.id,
      summary: `Cancelación de póliza de gasto ${updated.folio}.`,
    })

    return updated
  }

  async deleteExpense(ctx: TenantContext, id: string): Promise<void> {
    const existing = await this.getExpense(ctx, id)
    if (existing.status === 'Pagado') {
      throw new AppError(409, 'INVALID_STATE_TRANSITION', 'No se puede eliminar una póliza pagada.')
    }
    await this.gastosRepo.softDeleteExpense(ctx.organizationId, id)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Póliza de Gasto',
      entityId: existing.id,
      summary: `Eliminación lógica de póliza ${existing.folio}.`,
    })
  }

  // --- Budgets ---
  async listBudgets(
    ctx: TenantContext,
    query: PaginationQuery,
    filters: { nature?: string; activeOnly?: boolean }
  ) {
    return this.gastosRepo.listBudgets(ctx.organizationId, query, filters)
  }

  async getBudget(ctx: TenantContext, id: string): Promise<ExpenseBudgetEntity> {
    const found = await this.gastosRepo.findBudgetById(ctx.organizationId, id)
    if (!found) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Presupuesto de gasto no encontrado.')
    return found
  }

  async createBudget(
    ctx: TenantContext,
    input: {
      nature: ExpenseNature
      category?: ExpenseCategory | null
      departmentId?: string | null
      departmentName?: string | null
      monthlyLimit: number
      warningThresholdPct?: number
      criticalThresholdPct?: number
      alertsEnabled?: boolean
      active?: boolean
      externalId?: string | null
      externalSource?: string | null
    }
  ): Promise<ExpenseBudgetEntity> {
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const dupExt = await this.gastosRepo.findBudgetByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (dupExt) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe un presupuesto vinculado a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    const warningPct = input.warningThresholdPct ?? 80
    const criticalPct = input.criticalThresholdPct ?? 95
    if (criticalPct < warningPct) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'El umbral crítico debe ser mayor o igual al umbral preventivo.'
      )
    }

    let departmentName = input.departmentName?.trim() || null
    if (input.departmentId) {
      const dept = await this.adminRepo.findDepartmentById(ctx.organizationId, input.departmentId)
      if (!dept) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Departamento no encontrado.')
      departmentName = dept.name
    }

    const created = await this.gastosRepo.createBudget(ctx.organizationId, {
      nature: input.nature,
      category: input.category ?? null,
      departmentId: input.departmentId ?? null,
      departmentName,
      monthlyLimit: round2(input.monthlyLimit),
      warningThresholdPct: warningPct,
      criticalThresholdPct: criticalPct,
      alertsEnabled: input.alertsEnabled ?? true,
      active: input.active ?? true,
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Presupuesto de Gastos',
      entityId: created.id,
      summary: `Alta de presupuesto '${created.nature}' con tope $${created.monthlyLimit.toFixed(2)}.`,
      externalId: created.externalId,
      externalSource: created.externalSource,
      externalSyncedAt: created.externalSyncedAt,
    })

    return created
  }

  async updateBudget(
    ctx: TenantContext,
    id: string,
    input: Partial<{
      nature: ExpenseNature
      category: ExpenseCategory | null
      departmentId: string | null
      departmentName: string | null
      monthlyLimit: number
      warningThresholdPct: number
      criticalThresholdPct: number
      alertsEnabled: boolean
      active: boolean
    }>
  ): Promise<ExpenseBudgetEntity> {
    const existing = await this.getBudget(ctx, id)
    const nextWarn = input.warningThresholdPct ?? existing.warningThresholdPct
    const nextCrit = input.criticalThresholdPct ?? existing.criticalThresholdPct
    if (nextCrit < nextWarn) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'El umbral crítico debe ser mayor o igual al umbral preventivo.'
      )
    }

    const patch: Partial<ExpenseBudgetEntity> = { ...input }
    if (input.monthlyLimit !== undefined) patch.monthlyLimit = round2(input.monthlyLimit)
    if (input.departmentId !== undefined) {
      if (input.departmentId) {
        const dept = await this.adminRepo.findDepartmentById(ctx.organizationId, input.departmentId)
        if (!dept) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Departamento no encontrado.')
        patch.departmentName = dept.name
      } else {
        patch.departmentId = null
        patch.departmentName = input.departmentName ?? null
      }
    }

    const updated = await this.gastosRepo.updateBudget(ctx.organizationId, id, patch)
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Presupuesto no encontrado.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Presupuesto de Gastos',
      entityId: updated.id,
      summary: `Actualización de presupuesto '${updated.nature}' ($${updated.monthlyLimit.toFixed(2)}).`,
    })

    return updated
  }

  async deleteBudget(ctx: TenantContext, id: string): Promise<void> {
    const existing = await this.getBudget(ctx, id)
    await this.gastosRepo.softDeleteBudget(ctx.organizationId, id)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Presupuesto de Gastos',
      entityId: existing.id,
      summary: `Eliminación de presupuesto '${existing.nature}'.`,
    })
  }

  // --- Recurring Expenses ---
  async listRecurring(
    ctx: TenantContext,
    query: PaginationQuery,
    filters: { activeOnly?: boolean; frequency?: string }
  ) {
    return this.gastosRepo.listRecurring(ctx.organizationId, query, filters)
  }

  async getRecurring(ctx: TenantContext, id: string): Promise<RecurringExpenseEntity> {
    const found = await this.gastosRepo.findRecurringById(ctx.organizationId, id)
    if (!found) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Plantilla recurrente no encontrada.')
    return found
  }

  async createRecurring(
    ctx: TenantContext,
    input: {
      title: string
      nature?: ExpenseNature
      category: ExpenseCategory
      costBehavior?: 'Fijo' | 'Variable'
      beneficiary: string
      description: string
      amount: number
      hasTax?: boolean
      paymentMethod?: string
      bankAccountId?: string | null
      bankAccountName?: string
      departmentId?: string | null
      departmentName?: string
      costCenter?: string | null
      locationId?: string | null
      locationName?: string | null
      chartAccountId?: string | null
      accountCode?: string | null
      accountName?: string | null
      frequency: ExpenseRecurrenceFrequency
      nextRunDate: string
      active?: boolean
      externalId?: string | null
      externalSource?: string | null
    }
  ): Promise<RecurringExpenseEntity> {
    const ext = resolveExternalFields(ctx, input)
    if (ext.externalId && ext.externalSource) {
      const dupExt = await this.gastosRepo.findRecurringByExternal(
        ctx.organizationId,
        ext.externalSource,
        ext.externalId
      )
      if (dupExt) {
        throw new AppError(
          409,
          'DUPLICATE_EXTERNAL_ID',
          `Ya existe una plantilla recurrente vinculada a ${ext.externalSource}:${ext.externalId}.`
        )
      }
    }

    let bankAccountName = input.bankAccountName?.trim() || 'BBVA México'
    if (input.bankAccountId) {
      const bank = await this.finanzasRepo.findBankAccountById(ctx.organizationId, input.bankAccountId)
      if (!bank) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria no encontrada.')
      bankAccountName = bank.bankName
    }

    let departmentName = input.departmentName?.trim() || 'Administración'
    let costCenter = input.costCenter?.trim() || null
    if (input.departmentId) {
      const dept = await this.adminRepo.findDepartmentById(ctx.organizationId, input.departmentId)
      if (!dept) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Departamento no encontrado.')
      departmentName = dept.name
      costCenter = costCenter || dept.costCenter
    }

    let locationName = input.locationName?.trim() || null
    if (input.locationId) {
      const loc = await this.adminRepo.findLocationById(ctx.organizationId, input.locationId)
      if (!loc) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Ubicación no encontrada.')
      locationName = loc.name
    }

    let accountCode = input.accountCode?.trim() || null
    let accountName = input.accountName?.trim() || null
    if (input.chartAccountId) {
      const acc = await this.finanzasRepo.findChartAccountById(ctx.organizationId, input.chartAccountId)
      if (!acc) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta contable no encontrada.')
      accountCode = acc.code
      accountName = acc.name
    }

    const created = await this.gastosRepo.createRecurring(ctx.organizationId, {
      title: input.title.trim(),
      nature: input.nature || resolveDefaultNature(input.category),
      category: input.category,
      costBehavior: input.costBehavior || 'Fijo',
      beneficiary: input.beneficiary.trim(),
      description: input.description.trim(),
      amount: round2(input.amount),
      hasTax: input.hasTax ?? true,
      paymentMethod: input.paymentMethod?.trim() || 'Transferencia SPEI',
      bankAccountId: input.bankAccountId ?? null,
      bankAccountName,
      departmentId: input.departmentId ?? null,
      departmentName,
      costCenter,
      locationId: input.locationId ?? null,
      locationName,
      chartAccountId: input.chartAccountId ?? null,
      accountCode,
      accountName,
      frequency: input.frequency,
      nextRunDate: input.nextRunDate,
      lastGeneratedDate: null,
      active: input.active ?? true,
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Gasto Recurrente',
      entityId: created.id,
      summary: `Alta de gasto recurrente '${created.title}' (${created.frequency}).`,
      externalId: created.externalId,
      externalSource: created.externalSource,
      externalSyncedAt: created.externalSyncedAt,
    })

    return created
  }

  async updateRecurring(
    ctx: TenantContext,
    id: string,
    input: Partial<{
      title: string
      nature: ExpenseNature
      category: ExpenseCategory
      costBehavior: 'Fijo' | 'Variable'
      beneficiary: string
      description: string
      amount: number
      hasTax: boolean
      paymentMethod: string
      bankAccountId: string | null
      frequency: ExpenseRecurrenceFrequency
      nextRunDate: string
      active: boolean
    }>
  ): Promise<RecurringExpenseEntity> {
    await this.getRecurring(ctx, id)
    const patch: Partial<RecurringExpenseEntity> = {}
    if (input.title !== undefined) patch.title = input.title.trim()
    if (input.nature !== undefined) patch.nature = input.nature
    if (input.category !== undefined) patch.category = input.category
    if (input.costBehavior !== undefined) patch.costBehavior = input.costBehavior
    if (input.beneficiary !== undefined) patch.beneficiary = input.beneficiary.trim()
    if (input.description !== undefined) patch.description = input.description.trim()
    if (input.amount !== undefined) patch.amount = round2(input.amount)
    if (input.hasTax !== undefined) patch.hasTax = input.hasTax
    if (input.paymentMethod !== undefined) patch.paymentMethod = input.paymentMethod.trim()
    if (input.frequency !== undefined) patch.frequency = input.frequency
    if (input.nextRunDate !== undefined) patch.nextRunDate = input.nextRunDate
    if (input.active !== undefined) patch.active = input.active
    if (input.bankAccountId !== undefined) {
      if (input.bankAccountId) {
        const bank = await this.finanzasRepo.findBankAccountById(ctx.organizationId, input.bankAccountId)
        if (!bank) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria no encontrada.')
        patch.bankAccountId = bank.id
        patch.bankAccountName = bank.bankName
      } else {
        patch.bankAccountId = null
      }
    }

    const updated = await this.gastosRepo.updateRecurring(ctx.organizationId, id, patch)
    if (!updated) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Plantilla recurrente no encontrada.')

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Gasto Recurrente',
      entityId: updated.id,
      summary: `Actualización de gasto recurrente '${updated.title}'.`,
    })
    return updated
  }

  async runRecurring(ctx: TenantContext, id: string, runDate?: string) {
    const result = await this.gastosRepo.runRecurring(ctx.organizationId, id, ctx.actorName, runDate)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Gasto Recurrente',
      entityId: result.expense.id,
      summary: `Generación automática de póliza ${result.expense.folio} desde '${result.recurring.title}'.`,
    })

    return result
  }

  async deleteRecurring(ctx: TenantContext, id: string): Promise<void> {
    const existing = await this.getRecurring(ctx, id)
    await this.gastosRepo.softDeleteRecurring(ctx.organizationId, id)

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Gasto Recurrente',
      entityId: existing.id,
      summary: `Eliminación de plantilla recurrente '${existing.title}'.`,
    })
  }
}
