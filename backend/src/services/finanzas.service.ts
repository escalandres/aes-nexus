import type {
  BankAccountEntity,
  BankAccountType,
  ChartAccountEntity,
  ChartAccountNature,
  ChartAccountType,
  EbpBatchEntity,
  EbpBatchLineEntity,
  EbpBatchStatus,
  EbpChannel,
  EbpFormatPackEntity,
  EbpLicenseTier,
  EbpOperationType,
  PayableEntity,
  PayableStatus,
  PaymentTransactionEntity,
  PaymentTransactionType,
  ReceivableEntity,
  ReceivableStatus,
  SalesLineItemEntity,
} from '../db/storage.ts'
import { AppError } from '../errors/AppError.ts'
import { AuditRepository } from '../repositories/audit.repository.ts'
import { FinanzasRepository } from '../repositories/finanzas.repository.ts'
import type { PaginationQuery, TenantContext } from '../types/common.ts'
import { resolveExternalFields } from './integrations.service.ts'

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

const CHART_PREFIX_RULES: Record<
  string,
  {
    rangeLabel: string
    categoryLabel: string
    defaultNature: ChartAccountNature
    accountTypes: ChartAccountType[]
  }
> = {
  '1': {
    rangeLabel: '1xxx',
    categoryLabel: 'Activos',
    defaultNature: 'Deudora',
    accountTypes: ['Activo circulante', 'Activo no circulante'],
  },
  '2': {
    rangeLabel: '2xxx',
    categoryLabel: 'Pasivos',
    defaultNature: 'Acreedora',
    accountTypes: ['Pasivo a corto plazo', 'Pasivo a largo plazo'],
  },
  '3': {
    rangeLabel: '3xxx',
    categoryLabel: 'Capital / Patrimonio',
    defaultNature: 'Acreedora',
    accountTypes: ['Capital contable'],
  },
  '4': {
    rangeLabel: '4xxx',
    categoryLabel: 'Ingresos',
    defaultNature: 'Acreedora',
    accountTypes: ['Ingresos'],
  },
  '5': {
    rangeLabel: '5xxx',
    categoryLabel: 'Costos de ventas',
    defaultNature: 'Deudora',
    accountTypes: ['Costos'],
  },
  '6': {
    rangeLabel: '6xxx',
    categoryLabel: 'Gastos de operación',
    defaultNature: 'Deudora',
    accountTypes: ['Gastos de operación'],
  },
  '7': {
    rangeLabel: '7xxx',
    categoryLabel: 'Gastos financieros',
    defaultNature: 'Deudora',
    accountTypes: ['Gastos financieros'],
  },
  '8': {
    rangeLabel: '8xxx',
    categoryLabel: 'Otros ingresos',
    defaultNature: 'Acreedora',
    accountTypes: ['Otros ingresos'],
  },
}

function getExpectedPrefixForType(type: ChartAccountType): string {
  for (const [prefix, rule] of Object.entries(CHART_PREFIX_RULES)) {
    if (rule.accountTypes.includes(type)) return prefix
  }
  return '1'
}

function validateChartAccountCodeOrThrow(code: string, type: ChartAccountType): ChartAccountNature {
  const trimmed = code.trim()
  if (!/^[1-8]\d{3}(?:-\d{1,4})?$/.test(trimmed)) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'El código contable debe iniciar con dígito 1-8 seguido de 3 dígitos y subcuenta opcional (ej. 1002-001).'
    )
  }
  const detectedPrefix = trimmed.charAt(0)
  const expectedPrefix = getExpectedPrefixForType(type)
  const expectedRule = CHART_PREFIX_RULES[expectedPrefix]
  if (detectedPrefix !== expectedPrefix) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      `El código ${trimmed} no corresponde al tipo '${type}'. Debe iniciar con ${expectedRule.rangeLabel} (${expectedRule.categoryLabel}).`
    )
  }
  return expectedRule.defaultNature
}

export class FinanzasService {
  private readonly repo = new FinanzasRepository()
  private readonly auditRepo = new AuditRepository()

  // ===========================================================================
  // SUMMARY
  // ===========================================================================

  async getSummary(ctx: TenantContext) {
    return this.repo.getSummary(ctx.organizationId)
  }

  // ===========================================================================
  // CHART OF ACCOUNTS (CUENTAS CONTABLES)
  // ===========================================================================

  async listChartAccounts(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { type?: string; nature?: string; status?: string }
  ) {
    return this.repo.listChartAccounts(ctx.organizationId, query, filters, ctx.requestId)
  }

  async getChartAccountsSummary(ctx: TenantContext) {
    const accounts = await this.repo.findAllChartAccounts(ctx.organizationId)
    const active = accounts.filter((a) => a.status === 'Activa')
    const byType: Record<string, { count: number; totalBalance: number }> = {}
    for (const acc of active) {
      if (!byType[acc.type]) {
        byType[acc.type] = { count: 0, totalBalance: 0 }
      }
      byType[acc.type].count += 1
      byType[acc.type].totalBalance = round2(byType[acc.type].totalBalance + acc.balance)
    }
    const summary = await this.repo.getSummary(ctx.organizationId)
    return {
      totalAccounts: accounts.length,
      activeAccounts: active.length,
      byType,
      accountingEquation: summary.accountingEquation,
    }
  }

  async getChartAccount(ctx: TenantContext, id: string): Promise<ChartAccountEntity> {
    const found = await this.repo.findChartAccountById(ctx.organizationId, id)
    if (!found) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta contable no encontrada.')
    }
    return found
  }

  async getChartAccountByExternal(
    ctx: TenantContext,
    externalSource: string,
    externalId: string
  ): Promise<ChartAccountEntity> {
    const found = await this.repo.findChartAccountByExternal(
      ctx.organizationId,
      externalSource.trim().toLowerCase(),
      externalId
    )
    if (!found) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta contable externa no encontrada.')
    }
    return found
  }

  async createChartAccount(
    ctx: TenantContext,
    input: {
      code: string
      name: string
      type: ChartAccountType
      nature?: ChartAccountNature
      balance?: number
      description?: string | null
      status?: 'Activa' | 'Inactiva'
      externalId?: string | null
      externalSource?: string | null
    }
  ): Promise<ChartAccountEntity> {
    const defaultNature = validateChartAccountCodeOrThrow(input.code, input.type)
    const duplicate = await this.repo.findChartAccountByCode(ctx.organizationId, input.code)
    if (duplicate) {
      throw new AppError(
        409,
        'DUPLICATE_FOLIO',
        `Ya existe una cuenta contable con el código ${input.code.trim()}.`
      )
    }

    const ext = resolveExternalFields(ctx, input)
    const created = await this.repo.createChartAccount(ctx.organizationId, {
      code: input.code.trim(),
      name: input.name.trim(),
      type: input.type,
      nature: input.nature || defaultNature,
      balance: round2(input.balance ?? 0),
      description: input.description?.trim() || null,
      status: input.status || 'Activa',
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Cuenta contable',
      entityId: created.id,
      summary: `Creó cuenta contable ${created.code} (${created.name}).`,
      externalId: created.externalId,
      externalSource: created.externalSource,
      externalSyncedAt: created.externalSyncedAt,
    })
    return created
  }

  async updateChartAccount(
    ctx: TenantContext,
    id: string,
    input: Partial<{
      code: string
      name: string
      type: ChartAccountType
      nature: ChartAccountNature
      balance: number
      description: string | null
      status: 'Activa' | 'Inactiva'
      externalId: string | null
      externalSource: string | null
    }>
  ): Promise<ChartAccountEntity> {
    const existing = await this.getChartAccount(ctx, id)
    const nextCode = (input.code ?? existing.code).trim()
    const nextType = input.type ?? existing.type
    if (input.code !== undefined || input.type !== undefined) {
      validateChartAccountCodeOrThrow(nextCode, nextType)
    }
    if (input.code !== undefined && nextCode.toLowerCase() !== existing.code.toLowerCase()) {
      const duplicate = await this.repo.findChartAccountByCode(ctx.organizationId, nextCode, id)
      if (duplicate) {
        throw new AppError(
          409,
          'DUPLICATE_FOLIO',
          `Ya existe otra cuenta contable con el código ${nextCode}.`
        )
      }
    }

    const ext =
      input.externalId !== undefined || input.externalSource !== undefined
        ? resolveExternalFields(ctx, {
            externalId: input.externalId ?? existing.externalId,
            externalSource: input.externalSource ?? existing.externalSource,
          })
        : {}

    const updated = await this.repo.updateChartAccount(ctx.organizationId, id, {
      ...(input.code !== undefined ? { code: nextCode } : {}),
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.type !== undefined ? { type: input.type } : {}),
      ...(input.nature !== undefined ? { nature: input.nature } : {}),
      ...(input.balance !== undefined ? { balance: round2(input.balance) } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...ext,
    })
    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta contable no encontrada.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Cuenta contable',
      entityId: updated.id,
      summary: `Actualizó cuenta contable ${updated.code} (${updated.name}).`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })
    return updated
  }

  async deleteChartAccount(ctx: TenantContext, id: string): Promise<void> {
    const existing = await this.getChartAccount(ctx, id)
    if (Math.abs(existing.balance) > 0.005) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `No es posible eliminar la cuenta contable ${existing.code} porque mantiene un saldo de ${existing.balance}.`
      )
    }
    const deleted = await this.repo.softDeleteChartAccount(ctx.organizationId, id)
    if (!deleted) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta contable no encontrada.')
    }
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Cuenta contable',
      entityId: id,
      summary: `Eliminó cuenta contable ${existing.code} (${existing.name}).`,
    })
  }

  // ===========================================================================
  // BANK ACCOUNTS (CUENTAS BANCARIAS Y CAJAS)
  // ===========================================================================

  async listBankAccounts(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { currency?: string; type?: string; activeOnly?: boolean }
  ) {
    return this.repo.listBankAccounts(ctx.organizationId, query, filters, ctx.requestId)
  }

  async getBankAccount(ctx: TenantContext, id: string): Promise<BankAccountEntity> {
    const found = await this.repo.findBankAccountById(ctx.organizationId, id)
    if (!found) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria no encontrada.')
    }
    return found
  }

  async getBankAccountByExternal(
    ctx: TenantContext,
    externalSource: string,
    externalId: string
  ): Promise<BankAccountEntity> {
    const found = await this.repo.findBankAccountByExternal(
      ctx.organizationId,
      externalSource.trim().toLowerCase(),
      externalId
    )
    if (!found) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria externa no encontrada.')
    }
    return found
  }

  async createBankAccount(
    ctx: TenantContext,
    input: {
      code?: string | null
      bankName: string
      accountNumber: string
      clabe?: string
      balance?: number
      currency?: string
      type?: BankAccountType
      chartAccountId?: string | null
      chartAccountCode?: string | null
      bankPackValues?: Record<string, Record<string, string>>
      isDefault?: boolean
      active?: boolean
      externalId?: string | null
      externalSource?: string | null
    }
  ): Promise<BankAccountEntity> {
    let resolvedChartId = input.chartAccountId || null
    let resolvedChartCode = input.chartAccountCode || null
    if (resolvedChartId) {
      const acc = await this.repo.findChartAccountById(ctx.organizationId, resolvedChartId)
      if (!acc) {
        throw new AppError(422, 'VALIDATION_ERROR', 'La cuenta contable indicada no pertenece a esta organización.')
      }
      resolvedChartCode = acc.code
    } else if (resolvedChartCode) {
      const acc = await this.repo.findChartAccountByCode(ctx.organizationId, resolvedChartCode)
      if (acc) {
        resolvedChartId = acc.id
        resolvedChartCode = acc.code
      }
    }

    const type: BankAccountType = input.type || 'Cheques / Operativa'
    const clabe = (input.clabe ?? (type === 'Caja chica' ? 'N/A' : '')).trim() || 'N/A'
    if (type !== 'Caja chica' && clabe !== 'N/A' && !/^[A-Za-z0-9]{10,24}$/.test(clabe)) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'La CLABE interbancaria debe contener entre 10 y 24 caracteres alfanuméricos o dígitos.'
      )
    }

    const ext = resolveExternalFields(ctx, input)
    const created = await this.repo.createBankAccount(ctx.organizationId, {
      code: input.code?.trim() || null,
      bankName: input.bankName.trim(),
      accountNumber: input.accountNumber.trim(),
      clabe,
      balance: round2(input.balance ?? 0),
      currency: (input.currency || 'MXN').toUpperCase(),
      type,
      chartAccountId: resolvedChartId,
      chartAccountCode: resolvedChartCode,
      bankPackValues: input.bankPackValues || {},
      isDefault: input.isDefault ?? false,
      active: input.active ?? true,
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Cuenta bancaria',
      entityId: created.id,
      summary: `Registró cuenta ${created.bankName} (${created.accountNumber}) con saldo inicial ${created.balance} ${created.currency}.`,
      externalId: created.externalId,
      externalSource: created.externalSource,
      externalSyncedAt: created.externalSyncedAt,
    })
    return created
  }

  async updateBankAccount(
    ctx: TenantContext,
    id: string,
    input: Partial<{
      code: string | null
      bankName: string
      accountNumber: string
      clabe: string
      balance: number
      currency: string
      type: BankAccountType
      chartAccountId: string | null
      chartAccountCode: string | null
      bankPackValues: Record<string, Record<string, string>>
      isDefault: boolean
      active: boolean
      externalId: string | null
      externalSource: string | null
    }>
  ): Promise<BankAccountEntity> {
    const existing = await this.getBankAccount(ctx, id)

    let resolvedChartId = input.chartAccountId !== undefined ? input.chartAccountId : existing.chartAccountId
    let resolvedChartCode =
      input.chartAccountCode !== undefined ? input.chartAccountCode : existing.chartAccountCode
    if (input.chartAccountId) {
      const acc = await this.repo.findChartAccountById(ctx.organizationId, input.chartAccountId)
      if (!acc) {
        throw new AppError(422, 'VALIDATION_ERROR', 'La cuenta contable indicada no pertenece a esta organización.')
      }
      resolvedChartCode = acc.code
    }

    const nextType = input.type ?? existing.type
    if (input.clabe !== undefined) {
      const trimmed = input.clabe.trim() || 'N/A'
      if (nextType !== 'Caja chica' && trimmed !== 'N/A' && !/^[A-Za-z0-9]{10,24}$/.test(trimmed)) {
        throw new AppError(
          422,
          'VALIDATION_ERROR',
          'La CLABE interbancaria debe contener entre 10 y 24 caracteres alfanuméricos o dígitos.'
        )
      }
    }

    const ext =
      input.externalId !== undefined || input.externalSource !== undefined
        ? resolveExternalFields(ctx, {
            externalId: input.externalId ?? existing.externalId,
            externalSource: input.externalSource ?? existing.externalSource,
          })
        : {}

    const updated = await this.repo.updateBankAccount(ctx.organizationId, id, {
      ...(input.code !== undefined ? { code: input.code } : {}),
      ...(input.bankName !== undefined ? { bankName: input.bankName.trim() } : {}),
      ...(input.accountNumber !== undefined ? { accountNumber: input.accountNumber.trim() } : {}),
      ...(input.clabe !== undefined ? { clabe: input.clabe.trim() || 'N/A' } : {}),
      ...(input.balance !== undefined ? { balance: round2(input.balance) } : {}),
      ...(input.currency !== undefined ? { currency: input.currency.toUpperCase() } : {}),
      ...(input.type !== undefined ? { type: input.type } : {}),
      chartAccountId: resolvedChartId,
      chartAccountCode: resolvedChartCode,
      ...(input.bankPackValues !== undefined ? { bankPackValues: input.bankPackValues } : {}),
      ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
      ...ext,
    })
    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria no encontrada.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Cuenta bancaria',
      entityId: updated.id,
      summary: `Actualizó cuenta ${updated.bankName} (${updated.accountNumber}).`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })
    return updated
  }

  async updateBankAccountPackValues(
    ctx: TenantContext,
    id: string,
    input: { packCode: string; values: Record<string, string> }
  ): Promise<BankAccountEntity> {
    const existing = await this.getBankAccount(ctx, id)
    const nextPackValues: Record<string, Record<string, string>> = {
      ...(existing.bankPackValues || {}),
      [input.packCode.trim()]: input.values,
    }
    const updated = await this.repo.updateBankAccount(ctx.organizationId, id, {
      bankPackValues: nextPackValues,
    })
    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria no encontrada.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Cuenta bancaria EBP',
      entityId: updated.id,
      summary: `Configuró parámetros EBP (${input.packCode}) para ${updated.bankName}.`,
    })
    return updated
  }

  async deleteBankAccount(ctx: TenantContext, id: string): Promise<void> {
    const existing = await this.getBankAccount(ctx, id)
    const activeBatches = await this.repo.countActiveBatchesForBankAccount(ctx.organizationId, id)
    if (activeBatches > 0) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `La cuenta ${existing.bankName} tiene ${activeBatches} lote(s) EBP pendientes asociados y no puede eliminarse.`
      )
    }
    const deleted = await this.repo.softDeleteBankAccount(ctx.organizationId, id)
    if (!deleted) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta bancaria no encontrada.')
    }
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Cuenta bancaria',
      entityId: id,
      summary: `Eliminó cuenta bancaria ${existing.bankName} (${existing.accountNumber}).`,
    })
  }

  // ===========================================================================
  // RECEIVABLES (CUENTAS POR COBRAR)
  // ===========================================================================

  async listReceivables(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; clientId?: string; currency?: string }
  ) {
    return this.repo.listReceivables(ctx.organizationId, query, filters, ctx.requestId)
  }

  async getReceivable(ctx: TenantContext, id: string): Promise<ReceivableEntity> {
    const found = await this.repo.findReceivableById(ctx.organizationId, id)
    if (!found) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta por cobrar no encontrada.')
    }
    return found
  }

  async getReceivableByExternal(
    ctx: TenantContext,
    externalSource: string,
    externalId: string
  ): Promise<ReceivableEntity> {
    const found = await this.repo.findReceivableByExternal(
      ctx.organizationId,
      externalSource.trim().toLowerCase(),
      externalId
    )
    if (!found) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta por cobrar externa no encontrada.')
    }
    return found
  }

  async createReceivable(
    ctx: TenantContext,
    input: {
      folio?: string
      invoiceId?: string | null
      orderId?: string | null
      orderFolio?: string | null
      clientId?: string | null
      clientCompany?: string
      clientName?: string
      clientRfc?: string | null
      issueDate?: string
      dueDate: string
      subtotal: number
      tax?: number
      total?: number
      paidAmount?: number
      status?: ReceivableStatus
      currency?: string
      exchangeRate?: number
      paymentMethod?: string
      paymentTerms?: string | null
      cfdiUse?: string | null
      billingPercentage?: number | null
      items?: SalesLineItemEntity[]
      notes?: string | null
      externalId?: string | null
      externalSource?: string | null
    }
  ): Promise<ReceivableEntity> {
    if (input.folio) {
      const dup = await this.repo.findReceivableByFolio(ctx.organizationId, input.folio)
      if (dup) {
        throw new AppError(409, 'DUPLICATE_FOLIO', `Ya existe una CxC con folio ${input.folio}.`)
      }
    }

    let clientCompany = input.clientCompany?.trim() || ''
    let clientName = input.clientName?.trim() || ''
    let clientRfc = input.clientRfc ?? null
    if (input.clientId) {
      const client = await this.repo.findClientById(ctx.organizationId, input.clientId)
      if (!client) {
        throw new AppError(422, 'VALIDATION_ERROR', 'El cliente indicado no pertenece a esta organización.')
      }
      if (!clientCompany) clientCompany = client.company
      if (!clientName) clientName = client.name
      if (!clientRfc) clientRfc = client.rfc
    }
    if (!clientCompany || !clientName) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'Debe indicar clientCompany y clientName o referenciar un clientId válido.'
      )
    }

    let orderFolio = input.orderFolio ?? null
    if (input.orderId) {
      const order = await this.repo.findSalesOrderById(ctx.organizationId, input.orderId)
      if (!order) {
        throw new AppError(422, 'VALIDATION_ERROR', 'El pedido indicado no pertenece a esta organización.')
      }
      if (!orderFolio) orderFolio = order.folio
    }

    if (input.invoiceId) {
      const invoice = await this.repo.findSalesInvoiceById(ctx.organizationId, input.invoiceId)
      if (!invoice) {
        throw new AppError(422, 'VALIDATION_ERROR', 'La factura indicada no pertenece a esta organización.')
      }
    }

    const subtotal = round2(input.subtotal)
    const tax = round2(input.tax ?? 0)
    const total = round2(input.total ?? subtotal + tax)
    const paidAmount = round2(input.paidAmount ?? 0)
    if (paidAmount > total) {
      throw new AppError(422, 'VALIDATION_ERROR', 'El monto cobrado no puede superar el total.')
    }
    const balance = Math.max(0, round2(total - paidAmount))
    const status: ReceivableStatus =
      input.status || (balance <= 0.005 ? 'Pagada' : paidAmount > 0 ? 'Parcial' : 'Pendiente')

    const ext = resolveExternalFields(ctx, input)
    const created = await this.repo.createReceivable(ctx.organizationId, {
      folio: input.folio?.trim(),
      invoiceId: input.invoiceId ?? null,
      orderId: input.orderId ?? null,
      orderFolio,
      clientId: input.clientId ?? null,
      clientCompany,
      clientName,
      clientRfc,
      issueDate: input.issueDate || new Date().toISOString().slice(0, 10),
      dueDate: input.dueDate,
      subtotal,
      tax,
      total,
      paidAmount,
      balance,
      status,
      currency: (input.currency || 'MXN').toUpperCase(),
      exchangeRate: input.exchangeRate ?? 1,
      paymentMethod: input.paymentMethod?.trim() || 'Transferencia SPEI',
      paymentTerms: input.paymentTerms ?? null,
      cfdiUse: input.cfdiUse ?? null,
      billingPercentage: input.billingPercentage ?? null,
      items: input.items || [],
      notes: input.notes ?? null,
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Cuenta por cobrar',
      entityId: created.id,
      summary: `Registró CxC ${created.folio} para ${created.clientCompany} por ${created.total} ${created.currency}.`,
      externalId: created.externalId,
      externalSource: created.externalSource,
      externalSyncedAt: created.externalSyncedAt,
    })
    return created
  }

  async updateReceivable(
    ctx: TenantContext,
    id: string,
    input: Partial<{
      dueDate: string
      subtotal: number
      tax: number
      total: number
      status: ReceivableStatus
      paymentMethod: string
      paymentTerms: string | null
      cfdiUse: string | null
      notes: string | null
      externalId: string | null
      externalSource: string | null
    }>
  ): Promise<ReceivableEntity> {
    const existing = await this.getReceivable(ctx, id)
    if (existing.status === 'Pagada' && input.status && input.status !== 'Pagada') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `La cuenta por cobrar ${existing.folio} ya fue pagada y no puede cambiar a '${input.status}'.`
      )
    }

    const subtotal = input.subtotal !== undefined ? round2(input.subtotal) : existing.subtotal
    const tax = input.tax !== undefined ? round2(input.tax) : existing.tax
    const total =
      input.total !== undefined
        ? round2(input.total)
        : input.subtotal !== undefined || input.tax !== undefined
          ? round2(subtotal + tax)
          : existing.total
    const balance = Math.max(0, round2(total - existing.paidAmount))

    const ext =
      input.externalId !== undefined || input.externalSource !== undefined
        ? resolveExternalFields(ctx, {
            externalId: input.externalId ?? existing.externalId,
            externalSource: input.externalSource ?? existing.externalSource,
          })
        : {}

    const updated = await this.repo.updateReceivable(ctx.organizationId, id, {
      ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
      subtotal,
      tax,
      total,
      balance,
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.paymentMethod !== undefined ? { paymentMethod: input.paymentMethod.trim() } : {}),
      ...(input.paymentTerms !== undefined ? { paymentTerms: input.paymentTerms } : {}),
      ...(input.cfdiUse !== undefined ? { cfdiUse: input.cfdiUse } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...ext,
    })
    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta por cobrar no encontrada.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Cuenta por cobrar',
      entityId: updated.id,
      summary: `Actualizó CxC ${updated.folio} (estado: ${updated.status}).`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })
    return updated
  }

  async collectReceivable(
    ctx: TenantContext,
    id: string,
    input: {
      bankAccountId: string
      amount: number
      method?: string
      reference?: string
      notes?: string | null
      transactionDate?: string
    }
  ) {
    if (input.amount <= 0) {
      throw new AppError(422, 'VALIDATION_ERROR', 'El monto del cobro debe ser mayor a cero.')
    }
    const result = await this.repo.collectReceivable(ctx.organizationId, id, {
      bankAccountId: input.bankAccountId,
      amount: round2(input.amount),
      method: input.method?.trim() || 'Transferencia SPEI',
      reference: input.reference?.trim() || `Cobro CxC`,
      notes: input.notes ?? null,
      actorName: ctx.actorName,
      transactionDate: input.transactionDate,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Cobro CxC',
      entityId: result.receivable.id,
      summary: `Registró cobro de ${input.amount} ${result.receivable.currency} para ${result.receivable.folio} en ${result.bankAccount.bankName} (folio ${result.transaction.folio}).`,
    })
    return result
  }

  async deleteReceivable(ctx: TenantContext, id: string): Promise<void> {
    const existing = await this.getReceivable(ctx, id)
    if (existing.paidAmount > 0) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `No es posible eliminar la CxC ${existing.folio} porque ya tiene cobros registrados.`
      )
    }
    const deleted = await this.repo.softDeleteReceivable(ctx.organizationId, id)
    if (!deleted) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta por cobrar no encontrada.')
    }
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Cuenta por cobrar',
      entityId: id,
      summary: `Eliminó CxC ${existing.folio} (${existing.clientCompany}).`,
    })
  }

  // ===========================================================================
  // PAYABLES (CUENTAS POR PAGAR)
  // ===========================================================================

  async listPayables(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; supplierId?: string; currency?: string }
  ) {
    return this.repo.listPayables(ctx.organizationId, query, filters, ctx.requestId)
  }

  async getPayable(ctx: TenantContext, id: string): Promise<PayableEntity> {
    const found = await this.repo.findPayableById(ctx.organizationId, id)
    if (!found) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta por pagar no encontrada.')
    }
    return found
  }

  async getPayableByExternal(
    ctx: TenantContext,
    externalSource: string,
    externalId: string
  ): Promise<PayableEntity> {
    const found = await this.repo.findPayableByExternal(
      ctx.organizationId,
      externalSource.trim().toLowerCase(),
      externalId
    )
    if (!found) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta por pagar externa no encontrada.')
    }
    return found
  }

  async createPayable(
    ctx: TenantContext,
    input: {
      folio?: string
      billId?: string | null
      purchaseOrderId?: string | null
      purchaseOrderFolio?: string | null
      supplierId?: string | null
      supplierCompany?: string
      supplierContact?: string
      issueDate?: string
      dueDate: string
      subtotal: number
      tax?: number
      total?: number
      paidAmount?: number
      status?: PayableStatus
      currency?: string
      exchangeRate?: number
      paymentMethod?: string
      notes?: string | null
      externalId?: string | null
      externalSource?: string | null
    }
  ): Promise<PayableEntity> {
    if (input.folio) {
      const dup = await this.repo.findPayableByFolio(ctx.organizationId, input.folio)
      if (dup) {
        throw new AppError(409, 'DUPLICATE_FOLIO', `Ya existe una CxP con folio ${input.folio}.`)
      }
    }

    let supplierCompany = input.supplierCompany?.trim() || ''
    let supplierContact = input.supplierContact?.trim() || ''
    if (input.supplierId) {
      const supplier = await this.repo.findSupplierById(ctx.organizationId, input.supplierId)
      if (!supplier) {
        throw new AppError(422, 'VALIDATION_ERROR', 'El proveedor indicado no pertenece a esta organización.')
      }
      if (!supplierCompany) supplierCompany = supplier.company
      if (!supplierContact) supplierContact = supplier.email || supplier.name
    }
    if (!supplierCompany) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'Debe indicar supplierCompany o referenciar un supplierId válido.'
      )
    }

    let purchaseOrderFolio = input.purchaseOrderFolio ?? null
    if (input.purchaseOrderId) {
      const po = await this.repo.findPurchaseOrderById(ctx.organizationId, input.purchaseOrderId)
      if (!po) {
        throw new AppError(422, 'VALIDATION_ERROR', 'La orden de compra no pertenece a esta organización.')
      }
      if (!purchaseOrderFolio) purchaseOrderFolio = po.folio
    }

    if (input.billId) {
      const bill = await this.repo.findSupplierBillById(ctx.organizationId, input.billId)
      if (!bill) {
        throw new AppError(422, 'VALIDATION_ERROR', 'La factura de proveedor no pertenece a esta organización.')
      }
    }

    const subtotal = round2(input.subtotal)
    const tax = round2(input.tax ?? 0)
    const total = round2(input.total ?? subtotal + tax)
    const paidAmount = round2(input.paidAmount ?? 0)
    if (paidAmount > total) {
      throw new AppError(422, 'VALIDATION_ERROR', 'El monto pagado no puede superar el total.')
    }
    const balance = Math.max(0, round2(total - paidAmount))
    const status: PayableStatus =
      input.status || (balance <= 0.005 ? 'Pagada' : paidAmount > 0 ? 'Parcial' : 'Pendiente')

    const ext = resolveExternalFields(ctx, input)
    const created = await this.repo.createPayable(ctx.organizationId, {
      folio: input.folio?.trim(),
      billId: input.billId ?? null,
      purchaseOrderId: input.purchaseOrderId ?? null,
      purchaseOrderFolio,
      supplierId: input.supplierId ?? null,
      supplierCompany,
      supplierContact,
      issueDate: input.issueDate || new Date().toISOString().slice(0, 10),
      dueDate: input.dueDate,
      subtotal,
      tax,
      total,
      paidAmount,
      balance,
      status,
      currency: (input.currency || 'MXN').toUpperCase(),
      exchangeRate: input.exchangeRate ?? 1,
      paymentMethod: input.paymentMethod?.trim() || 'Transferencia SPEI',
      notes: input.notes ?? null,
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Cuenta por pagar',
      entityId: created.id,
      summary: `Registró CxP ${created.folio} para ${created.supplierCompany} por ${created.total} ${created.currency}.`,
      externalId: created.externalId,
      externalSource: created.externalSource,
      externalSyncedAt: created.externalSyncedAt,
    })
    return created
  }

  async updatePayable(
    ctx: TenantContext,
    id: string,
    input: Partial<{
      dueDate: string
      subtotal: number
      tax: number
      total: number
      status: PayableStatus
      paymentMethod: string
      notes: string | null
      externalId: string | null
      externalSource: string | null
    }>
  ): Promise<PayableEntity> {
    const existing = await this.getPayable(ctx, id)
    if (existing.status === 'Pagada' && input.status && input.status !== 'Pagada') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `La cuenta por pagar ${existing.folio} ya está pagada y no puede cambiar a '${input.status}'.`
      )
    }

    const subtotal = input.subtotal !== undefined ? round2(input.subtotal) : existing.subtotal
    const tax = input.tax !== undefined ? round2(input.tax) : existing.tax
    const total =
      input.total !== undefined
        ? round2(input.total)
        : input.subtotal !== undefined || input.tax !== undefined
          ? round2(subtotal + tax)
          : existing.total
    const balance = Math.max(0, round2(total - existing.paidAmount))

    const ext =
      input.externalId !== undefined || input.externalSource !== undefined
        ? resolveExternalFields(ctx, {
            externalId: input.externalId ?? existing.externalId,
            externalSource: input.externalSource ?? existing.externalSource,
          })
        : {}

    const updated = await this.repo.updatePayable(ctx.organizationId, id, {
      ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
      subtotal,
      tax,
      total,
      balance,
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.paymentMethod !== undefined ? { paymentMethod: input.paymentMethod.trim() } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...ext,
    })
    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta por pagar no encontrada.')
    }

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Cuenta por pagar',
      entityId: updated.id,
      summary: `Actualizó CxP ${updated.folio} (estado: ${updated.status}).`,
      externalId: updated.externalId,
      externalSource: updated.externalSource,
      externalSyncedAt: updated.externalSyncedAt,
    })
    return updated
  }

  async payPayable(
    ctx: TenantContext,
    id: string,
    input: {
      bankAccountId: string
      amount: number
      method?: string
      reference?: string
      notes?: string | null
      transactionDate?: string
    }
  ) {
    if (input.amount <= 0) {
      throw new AppError(422, 'VALIDATION_ERROR', 'El monto del pago debe ser mayor a cero.')
    }
    const result = await this.repo.payPayable(ctx.organizationId, id, {
      bankAccountId: input.bankAccountId,
      amount: round2(input.amount),
      method: input.method?.trim() || 'Transferencia SPEI',
      reference: input.reference?.trim() || 'Pago CxP',
      notes: input.notes ?? null,
      actorName: ctx.actorName,
      transactionDate: input.transactionDate,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Pago CxP',
      entityId: result.payable.id,
      summary: `Registró pago de ${input.amount} ${result.payable.currency} para ${result.payable.folio} desde ${result.bankAccount.bankName} (folio ${result.transaction.folio}).`,
    })
    return result
  }

  async deletePayable(ctx: TenantContext, id: string): Promise<void> {
    const existing = await this.getPayable(ctx, id)
    if (existing.paidAmount > 0) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `No es posible eliminar la CxP ${existing.folio} porque ya tiene pagos registrados.`
      )
    }
    const deleted = await this.repo.softDeletePayable(ctx.organizationId, id)
    if (!deleted) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Cuenta por pagar no encontrada.')
    }
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Cuenta por pagar',
      entityId: id,
      summary: `Eliminó CxP ${existing.folio} (${existing.supplierCompany}).`,
    })
  }

  // ===========================================================================
  // TRANSACTIONS (BITÁCORA DE TESORERÍA)
  // ===========================================================================

  async listTransactions(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { type?: string; bankAccountId?: string; currency?: string }
  ) {
    return this.repo.listTransactions(ctx.organizationId, query, filters, ctx.requestId)
  }

  async getTransaction(ctx: TenantContext, id: string): Promise<PaymentTransactionEntity> {
    const found = await this.repo.findTransactionById(ctx.organizationId, id)
    if (!found) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Transacción de tesorería no encontrada.')
    }
    return found
  }

  async getTransactionByExternal(
    ctx: TenantContext,
    externalSource: string,
    externalId: string
  ): Promise<PaymentTransactionEntity> {
    const found = await this.repo.findTransactionByExternal(
      ctx.organizationId,
      externalSource.trim().toLowerCase(),
      externalId
    )
    if (!found) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Transacción externa no encontrada.')
    }
    return found
  }

  async createTransaction(
    ctx: TenantContext,
    input: {
      folio?: string
      transactionDate?: string
      type: PaymentTransactionType
      entityName: string
      reference: string
      amount: number
      currency?: string
      method?: string
      bankAccountId?: string | null
      accountName?: string
      notes?: string | null
      applyToBankBalance?: boolean
      externalId?: string | null
      externalSource?: string | null
    }
  ): Promise<PaymentTransactionEntity> {
    let accountName = input.accountName?.trim() || 'Tesorería General'
    if (input.bankAccountId) {
      const bank = await this.repo.findBankAccountById(ctx.organizationId, input.bankAccountId)
      if (!bank) {
        throw new AppError(422, 'VALIDATION_ERROR', 'La cuenta bancaria no pertenece a esta organización.')
      }
      if (!input.accountName) {
        accountName = bank.bankName
      }
    }

    const ext = resolveExternalFields(ctx, input)
    const created = await this.repo.createTransaction(ctx.organizationId, {
      folio: input.folio?.trim(),
      transactionDate: input.transactionDate || new Date().toISOString(),
      type: input.type,
      entityName: input.entityName.trim(),
      reference: input.reference.trim(),
      amount: round2(input.amount),
      currency: (input.currency || 'MXN').toUpperCase(),
      method: input.method?.trim() || 'Transferencia SPEI',
      bankAccountId: input.bankAccountId ?? null,
      accountName,
      receivableId: null,
      payableId: null,
      ebpBatchId: null,
      notes: input.notes ?? null,
      actorName: ctx.actorName,
      applyToBankBalance: input.applyToBankBalance ?? false,
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Transacción tesorería',
      entityId: created.id,
      summary: `Registró movimiento ${created.folio} (${created.type}) por ${created.amount} ${created.currency}.`,
      externalId: created.externalId,
      externalSource: created.externalSource,
      externalSyncedAt: created.externalSyncedAt,
    })
    return created
  }

  // ===========================================================================
  // EBP FORMAT PACKS (FORMATOS BANCARIOS)
  // ===========================================================================

  async listEbpPacks(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { operationType?: string; installedOnly?: boolean; bankName?: string }
  ) {
    return this.repo.listEbpPacks(ctx.organizationId, query, filters, ctx.requestId)
  }

  async getEbpPack(ctx: TenantContext, id: string): Promise<EbpFormatPackEntity> {
    const found = await this.repo.findEbpPackById(ctx.organizationId, id)
    if (!found) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Formato bancario EBP no encontrado.')
    }
    return found
  }

  async createEbpPack(
    ctx: TenantContext,
    input: {
      packCode: string
      version?: string
      name: string
      bankName: string
      country?: string
      operationType?: EbpOperationType
      channel?: EbpChannel
      description?: string
      companyBankSchema?: Array<Record<string, unknown>>
      beneficiaryBankSchema?: Array<Record<string, unknown>>
      embeddedCatalogs?: Record<string, unknown>
      templateBody: string
      encoding?: string
      outputExtension?: string
      lineEnding?: 'CRLF' | 'LF'
      filenamePattern?: string
      supportedCurrencies?: string[]
      licenseTier?: EbpLicenseTier
      promoBadge?: string | null
      priceLabel?: string
      installed?: boolean
      licenseActive?: boolean
      changelog?: string | null
      isCustomPack?: boolean
      externalId?: string | null
      externalSource?: string | null
    }
  ): Promise<EbpFormatPackEntity> {
    const duplicate = await this.repo.findEbpPackByCode(ctx.organizationId, input.packCode)
    if (duplicate) {
      throw new AppError(
        409,
        'DUPLICATE_FOLIO',
        `Ya existe un formato EBP con el código ${input.packCode.trim()}.`
      )
    }

    const ext = resolveExternalFields(ctx, input)
    const created = await this.repo.createEbpPack(ctx.organizationId, {
      packCode: input.packCode.trim(),
      version: input.version?.trim() || '1.0.0',
      name: input.name.trim(),
      bankName: input.bankName.trim(),
      country: (input.country || 'MX').toUpperCase(),
      operationType: input.operationType || 'both',
      channel: input.channel || 'mixed',
      description: input.description?.trim() || '',
      companyBankSchema: input.companyBankSchema || [],
      beneficiaryBankSchema: input.beneficiaryBankSchema || [],
      embeddedCatalogs: input.embeddedCatalogs || {},
      templateBody: input.templateBody,
      encoding: input.encoding || 'UTF-8',
      outputExtension: input.outputExtension || '.txt',
      lineEnding: input.lineEnding || 'CRLF',
      filenamePattern: input.filenamePattern || '{{batch.folio}}.txt',
      supportedCurrencies: input.supportedCurrencies || ['MXN'],
      licenseTier: input.licenseTier || 'included',
      promoBadge: input.promoBadge ?? null,
      priceLabel: input.priceLabel || 'Incluido',
      installed: input.installed ?? true,
      licenseActive: input.licenseActive ?? true,
      changelog: input.changelog ?? null,
      isCustomPack: input.isCustomPack ?? true,
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Formato EBP',
      entityId: created.id,
      summary: `Creó pack bancario EBP ${created.packCode} (${created.name}).`,
      externalId: created.externalId,
      externalSource: created.externalSource,
      externalSyncedAt: created.externalSyncedAt,
    })
    return created
  }

  async updateEbpPack(
    ctx: TenantContext,
    id: string,
    input: Partial<Omit<EbpFormatPackEntity, 'id' | 'organizationId' | 'packCode'>>
  ): Promise<EbpFormatPackEntity> {
    await this.getEbpPack(ctx, id)
    const updated = await this.repo.updateEbpPack(ctx.organizationId, id, input)
    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Formato bancario EBP no encontrado.')
    }
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Formato EBP',
      entityId: updated.id,
      summary: `Actualizó formato EBP ${updated.packCode} (v${updated.version}).`,
    })
    return updated
  }

  async setEbpPackInstalled(ctx: TenantContext, id: string, installed: boolean): Promise<EbpFormatPackEntity> {
    const existing = await this.getEbpPack(ctx, id)
    const updated = await this.repo.updateEbpPack(ctx.organizationId, id, {
      installed,
      ...(installed ? { licenseActive: true } : {}),
    })
    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Formato bancario EBP no encontrado.')
    }
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Formato EBP',
      entityId: updated.id,
      summary: `${installed ? 'Instaló' : 'Desinstaló'} formato EBP ${existing.packCode}.`,
    })
    return updated
  }

  async deleteEbpPack(ctx: TenantContext, id: string): Promise<void> {
    const existing = await this.getEbpPack(ctx, id)
    const deleted = await this.repo.softDeleteEbpPack(ctx.organizationId, id)
    if (!deleted) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Formato bancario EBP no encontrado.')
    }
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Formato EBP',
      entityId: id,
      summary: `Eliminó formato EBP ${existing.packCode}.`,
    })
  }

  // ===========================================================================
  // EBP BATCHES (LOTES DE PAGOS BANCARIOS)
  // ===========================================================================

  async listEbpBatches(
    ctx: TenantContext,
    query: PaginationQuery,
    filters?: { status?: string; batchType?: string; bankAccountId?: string }
  ) {
    return this.repo.listEbpBatches(ctx.organizationId, query, filters, ctx.requestId)
  }

  async getEbpBatch(ctx: TenantContext, id: string): Promise<EbpBatchEntity> {
    const found = await this.repo.findEbpBatchById(ctx.organizationId, id)
    if (!found) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Lote EBP no encontrado.')
    }
    return found
  }

  async getEbpBatchByExternal(
    ctx: TenantContext,
    externalSource: string,
    externalId: string
  ): Promise<EbpBatchEntity> {
    const found = await this.repo.findEbpBatchByExternal(
      ctx.organizationId,
      externalSource.trim().toLowerCase(),
      externalId
    )
    if (!found) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Lote EBP externo no encontrado.')
    }
    return found
  }

  async createEbpBatch(
    ctx: TenantContext,
    input: {
      folio?: string
      batchType: 'Nómina' | 'Proveedores'
      aggregationMode?: string | null
      packId?: string | null
      packCode?: string | null
      packName?: string
      packVersion?: string
      bankAccountId: string
      currency?: string
      sourceRefId?: string | null
      sourceFolio?: string
      executionDate: string
      status?: EbpBatchStatus
      generatedFilename?: string
      generatedContent?: string
      encoding?: string
      lines: EbpBatchLineEntity[]
      externalId?: string | null
      externalSource?: string | null
    }
  ): Promise<EbpBatchEntity> {
    const bank = await this.repo.findBankAccountById(ctx.organizationId, input.bankAccountId)
    if (!bank) {
      throw new AppError(422, 'VALIDATION_ERROR', 'La cuenta bancaria emisora no pertenece a esta organización.')
    }

    let resolvedPackId = input.packId ?? null
    let resolvedPackCode = input.packCode ?? null
    let resolvedPackName = input.packName?.trim() || ''
    let resolvedPackVersion = input.packVersion?.trim() || '1.0.0'
    let resolvedEncoding = input.encoding || 'UTF-8'

    if (resolvedPackId) {
      const pack = await this.repo.findEbpPackById(ctx.organizationId, resolvedPackId)
      if (!pack) {
        throw new AppError(422, 'VALIDATION_ERROR', 'El formato EBP indicado no pertenece a esta organización.')
      }
      resolvedPackCode = pack.packCode
      if (!resolvedPackName) resolvedPackName = pack.name
      if (!input.packVersion) resolvedPackVersion = pack.version
      if (!input.encoding) resolvedEncoding = pack.encoding
    }
    if (!resolvedPackName) {
      resolvedPackName = 'Layout Bancario Estándar'
    }

    const includedLines = input.lines.filter((l) => l.included !== false)
    const operationsCount = includedLines.length
    const totalAmount = round2(includedLines.reduce((sum, l) => sum + Number(l.amount || 0), 0))
    const status: EbpBatchStatus =
      input.status && input.status !== 'Aplicado en banco' ? input.status : 'Archivo generado'

    const ext = resolveExternalFields(ctx, input)
    const created = await this.repo.createEbpBatch(ctx.organizationId, {
      folio: input.folio?.trim(),
      batchType: input.batchType,
      aggregationMode: input.aggregationMode ?? 'individual',
      packId: resolvedPackId,
      packCode: resolvedPackCode,
      packName: resolvedPackName,
      packVersion: resolvedPackVersion,
      bankAccountId: bank.id,
      bankAccountName: `${bank.bankName} (${bank.accountNumber})`,
      currency: (input.currency || bank.currency || 'MXN').toUpperCase(),
      sourceRefId: input.sourceRefId ?? null,
      sourceFolio: input.sourceFolio?.trim() || '',
      executionDate: input.executionDate,
      operationsCount,
      totalAmount,
      status,
      generatedFilename:
        input.generatedFilename?.trim() ||
        `EBP_${input.executionDate.replace(/-/g, '')}_${Date.now()}.txt`,
      generatedContent: input.generatedContent || '',
      encoding: resolvedEncoding,
      lines: input.lines.map((l) => ({
        ...l,
        included: l.included !== false,
        customValues: l.customValues || {},
        validationErrors: l.validationErrors || [],
      })),
      appliedAt: null,
      ...ext,
    })

    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'create',
      actorName: ctx.actorName,
      entityType: 'Lote EBP',
      entityId: created.id,
      summary: `Generó lote EBP ${created.folio} (${created.batchType}) por ${created.totalAmount} ${created.currency} con ${created.operationsCount} operaciones.`,
      externalId: created.externalId,
      externalSource: created.externalSource,
      externalSyncedAt: created.externalSyncedAt,
    })
    return created
  }

  async applyEbpBatch(ctx: TenantContext, id: string) {
    const result = await this.repo.applyEbpBatch(ctx.organizationId, id, ctx.actorName)
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Lote EBP',
      entityId: result.batch.id,
      summary: `Aplicó en banco el lote EBP ${result.batch.folio} (${result.batch.totalAmount} ${result.batch.currency}) sobre ${result.bankAccount.bankName}.`,
    })
    return result
  }

  async rejectEbpBatch(ctx: TenantContext, id: string, reason?: string): Promise<EbpBatchEntity> {
    const existing = await this.getEbpBatch(ctx, id)
    if (existing.status === 'Aplicado en banco') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `El lote ${existing.folio} ya fue aplicado en banco y no puede rechazarse.`
      )
    }
    const updated = await this.repo.updateEbpBatchStatus(ctx.organizationId, id, 'Rechazado')
    if (!updated) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Lote EBP no encontrado.')
    }
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'update',
      actorName: ctx.actorName,
      entityType: 'Lote EBP',
      entityId: updated.id,
      summary: `Marcó lote EBP ${updated.folio} como Rechazado${reason ? `: ${reason}` : '.'}`,
    })
    return updated
  }

  async deleteEbpBatch(ctx: TenantContext, id: string): Promise<void> {
    const existing = await this.getEbpBatch(ctx, id)
    if (existing.status === 'Aplicado en banco') {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `No es posible eliminar el lote EBP ${existing.folio} porque ya fue aplicado en banco.`
      )
    }
    const deleted = await this.repo.softDeleteEbpBatch(ctx.organizationId, id)
    if (!deleted) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Lote EBP no encontrado.')
    }
    await this.auditRepo.append({
      organizationId: ctx.organizationId,
      category: 'finance',
      operation: 'delete',
      actorName: ctx.actorName,
      entityType: 'Lote EBP',
      entityId: id,
      summary: `Eliminó lote EBP ${existing.folio}.`,
    })
  }
}
