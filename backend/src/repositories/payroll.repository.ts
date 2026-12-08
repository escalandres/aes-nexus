import crypto from 'node:crypto'
import type { PoolClient, QueryResultRow } from 'pg'
import {
  executePaginatedPgQuery,
  hasPayrollSubsidiaryColumn,
  isPostgresEnabled,
  nextPgFolio,
  queryPg,
  toDateOnlyString,
  toIsoString,
  toNullableDateOnlyString,
  toNullableIsoString,
  withPgTransaction,
} from '../db/postgres.ts'
import {
  nextFolio,
  paginateArray,
  persistDb,
  readDb,
  type PayrollReceiptLineEntity,
  type PayrollRunEntity,
} from '../db/storage.ts'
import type { PaginationQuery } from '../types/common.ts'

interface PayrollRow extends QueryResultRow {
  id: string
  organization_id: string
  folio: string
  period_label: string
  frequency: 'Quincenal' | 'Semanal' | 'Mensual' | 'Extraordinaria'
  start_date: Date | string | null
  end_date: Date | string | null
  payment_date: Date | string
  status: 'Borrador' | 'Aprobada' | 'Pagada'
  payment_method: string
  employees_count: number
  total_gross: number | string
  total_bonuses: number | string
  total_deductions: number | string
  total_net: number | string
  notes: string | null
  receipts: unknown[] | null
  subsidiary_id?: string | null
  bank_account_id: string | null
  expense_policy_id: string | null
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
  deleted_at: Date | string | null
}

interface PayrollSubsidiaryMeta {
  __kind: '__payroll_subsidiary__'
  subsidiaryId: string | null
  subsidiaryName: string | null
}

const PAYROLL_SUB_META_KIND = '__payroll_subsidiary__'

const PAYROLL_BASE_COLUMNS = `
  id, organization_id, folio, period_label, frequency, start_date, end_date,
  payment_date, status, payment_method, employees_count, total_gross, total_bonuses,
  total_deductions, total_net, notes, receipts, bank_account_id, expense_policy_id,
  external_id, external_source, external_synced_at, created_at, updated_at, deleted_at
`

const PAYROLL_WITH_SUB_COLUMNS = `
  id, organization_id, folio, period_label, frequency, start_date, end_date,
  payment_date, status, payment_method, employees_count, total_gross, total_bonuses,
  total_deductions, total_net, notes, receipts, subsidiary_id, bank_account_id, expense_policy_id,
  external_id, external_source, external_synced_at, created_at, updated_at, deleted_at
`

const PAYROLL_SORT_MAP: Record<string, string> = {
  folio: 'folio',
  periodLabel: 'period_label',
  frequency: 'frequency',
  paymentDate: 'payment_date',
  status: 'status',
  totalNet: 'total_net',
  totalGross: 'total_gross',
  externalId: 'external_id',
  external_id: 'external_id',
  externalSource: 'external_source',
  externalSyncedAt: 'external_synced_at',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
}

function isPayrollSubsidiaryMeta(item: unknown): item is PayrollSubsidiaryMeta {
  return Boolean(
    item &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      (item as { __kind?: unknown }).__kind === PAYROLL_SUB_META_KIND
  )
}

function extractReceiptsAndMeta(rawReceipts: unknown): {
  cleanReceipts: PayrollReceiptLineEntity[]
  meta: PayrollSubsidiaryMeta | null
} {
  if (!Array.isArray(rawReceipts)) {
    return { cleanReceipts: [], meta: null }
  }
  const cleanReceipts: PayrollReceiptLineEntity[] = []
  let meta: PayrollSubsidiaryMeta | null = null

  for (const item of rawReceipts) {
    if (isPayrollSubsidiaryMeta(item)) {
      meta = item
    } else if (item && typeof item === 'object') {
      cleanReceipts.push(item as PayrollReceiptLineEntity)
    }
  }
  return { cleanReceipts, meta }
}

function buildReceiptsPayloadWithMeta(
  receipts: PayrollReceiptLineEntity[] | undefined,
  subsidiaryId?: string | null,
  subsidiaryName?: string | null
): unknown[] {
  const clean = Array.isArray(receipts)
    ? receipts.filter((item) => Boolean(item) && !isPayrollSubsidiaryMeta(item))
    : []

  const cleanSubId = typeof subsidiaryId === 'string' && subsidiaryId.trim() ? subsidiaryId.trim() : null
  const cleanSubName =
    typeof subsidiaryName === 'string' && subsidiaryName.trim() ? subsidiaryName.trim().slice(0, 180) : null

  if (!cleanSubId && !cleanSubName) {
    return clean
  }

  const metaEntry: PayrollSubsidiaryMeta = {
    __kind: PAYROLL_SUB_META_KIND,
    subsidiaryId: cleanSubId,
    subsidiaryName: cleanSubName,
  }
  return [...clean, metaEntry]
}

function mapPayrollRow(row: PayrollRow): PayrollRunEntity {
  const { cleanReceipts, meta } = extractReceiptsAndMeta(row.receipts)
  const resolvedSubId = row.subsidiary_id ?? meta?.subsidiaryId ?? null
  const resolvedSubName = meta?.subsidiaryName ?? null

  return {
    id: row.id,
    organizationId: row.organization_id,
    folio: row.folio,
    periodLabel: row.period_label,
    frequency: row.frequency || 'Quincenal',
    startDate: toNullableDateOnlyString(row.start_date),
    endDate: toNullableDateOnlyString(row.end_date),
    paymentDate: toDateOnlyString(row.payment_date),
    status: row.status || 'Borrador',
    paymentMethod: row.payment_method,
    subsidiaryId: resolvedSubId,
    subsidiaryName: resolvedSubName,
    employeesCount: Number(row.employees_count || 0),
    totalGross: Number(row.total_gross || 0),
    totalBonuses: Number(row.total_bonuses || 0),
    totalDeductions: Number(row.total_deductions || 0),
    totalNet: Number(row.total_net || 0),
    notes: row.notes,
    receipts: cleanReceipts,
    bankAccountId: row.bank_account_id,
    expensePolicyId: row.expense_policy_id,
    externalId: row.external_id,
    externalSource: row.external_source,
    externalSyncedAt: toNullableIsoString(row.external_synced_at),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    deletedAt: toNullableIsoString(row.deleted_at),
  }
}

async function upsertPayrollExternalMappingTx(
  client: PoolClient,
  organizationId: string,
  payrollRunId: string,
  externalSource: string,
  externalId: string,
  syncDirection: 'inbound' | 'bidirectional'
): Promise<void> {
  await client.query(
    `
      INSERT INTO int_external_id_mappings (
        id, organization_id, entity_type, entity_id, external_system, external_id, sync_direction, last_synced_at
      )
      VALUES ($1, $2, 'payroll_run', $3, $4, $5, $6, NOW())
      ON CONFLICT (organization_id, entity_type, entity_id, external_system)
      DO UPDATE SET external_id = EXCLUDED.external_id, last_synced_at = NOW()
    `,
    [crypto.randomUUID(), organizationId, payrollRunId, externalSource, externalId, syncDirection]
  )
}

export class PayrollRepository {
  async list(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    subsidiaryIdFilter?: string
  ) {
    if (isPostgresEnabled()) {
      const hasSubCol = await hasPayrollSubsidiaryColumn()
      const cleanSubFilter = subsidiaryIdFilter?.trim() || ''
      const extraWhere = cleanSubFilter
        ? [
            {
              buildSql: (idx: number) =>
                hasSubCol
                  ? `(subsidiary_id = $${idx}::uuid OR receipts @> jsonb_build_array(jsonb_build_object('__kind', '${PAYROLL_SUB_META_KIND}', 'subsidiaryId', $${idx}::text)) OR receipts @> jsonb_build_array(jsonb_build_object('primarySubsidiaryId', $${idx}::text)))`
                  : `(receipts @> jsonb_build_array(jsonb_build_object('__kind', '${PAYROLL_SUB_META_KIND}', 'subsidiaryId', $${idx}::text)) OR receipts @> jsonb_build_array(jsonb_build_object('primarySubsidiaryId', $${idx}::text)))`,
              value: cleanSubFilter,
            },
          ]
        : undefined

      return executePaginatedPgQuery<PayrollRow, PayrollRunEntity>(
        {
          table: 'crm_payroll_runs',
          organizationId,
          query,
          requestId,
          selectColumns: hasSubCol ? PAYROLL_WITH_SUB_COLUMNS : PAYROLL_BASE_COLUMNS,
          searchColumns: ['folio', 'period_label', 'status', 'frequency', 'external_id'],
          sortColumnMap: PAYROLL_SORT_MAP,
          defaultSortColumn: 'payment_date',
          extraWhere,
        },
        mapPayrollRow
      )
    }

    const db = readDb()
    let rows = (db.payrollRuns || []).filter((p) => p.organizationId === organizationId)
    if (subsidiaryIdFilter?.trim()) {
      const target = subsidiaryIdFilter.trim()
      rows = rows.filter(
        (p) =>
          p.subsidiaryId === target ||
          (p.receipts || []).some((rec) => rec.primarySubsidiaryId === target)
      )
    }
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['folio', 'periodLabel', 'status', 'frequency', 'externalId']
    )
  }

  async findById(organizationId: string, id: string): Promise<PayrollRunEntity | undefined> {
    if (isPostgresEnabled()) {
      const hasSubCol = await hasPayrollSubsidiaryColumn()
      const res = await queryPg<PayrollRow>(
        `
          SELECT ${hasSubCol ? PAYROLL_WITH_SUB_COLUMNS : PAYROLL_BASE_COLUMNS}
          FROM crm_payroll_runs
          WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL
          LIMIT 1
        `,
        [organizationId, id]
      )
      return res.rows[0] ? mapPayrollRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return (db.payrollRuns || []).find(
      (p) => p.organizationId === organizationId && p.id === id && !p.deletedAt
    )
  }

  async findByFolio(organizationId: string, folio: string): Promise<PayrollRunEntity | undefined> {
    const norm = folio.trim()
    if (isPostgresEnabled()) {
      const hasSubCol = await hasPayrollSubsidiaryColumn()
      const res = await queryPg<PayrollRow>(
        `
          SELECT ${hasSubCol ? PAYROLL_WITH_SUB_COLUMNS : PAYROLL_BASE_COLUMNS}
          FROM crm_payroll_runs
          WHERE organization_id = $1 AND LOWER(TRIM(folio)) = LOWER($2) AND deleted_at IS NULL
          LIMIT 1
        `,
        [organizationId, norm]
      )
      return res.rows[0] ? mapPayrollRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return (db.payrollRuns || []).find(
      (p) =>
        p.organizationId === organizationId &&
        !p.deletedAt &&
        p.folio.trim().toLowerCase() === norm.toLowerCase()
    )
  }

  async findByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<PayrollRunEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    if (isPostgresEnabled()) {
      const hasSubCol = await hasPayrollSubsidiaryColumn()
      const res = await queryPg<PayrollRow>(
        `
          SELECT ${hasSubCol ? PAYROLL_WITH_SUB_COLUMNS : PAYROLL_BASE_COLUMNS}
          FROM crm_payroll_runs
          WHERE organization_id = $1 AND external_source = $2 AND external_id = $3 AND deleted_at IS NULL
          LIMIT 1
        `,
        [organizationId, src, extId]
      )
      return res.rows[0] ? mapPayrollRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return (db.payrollRuns || []).find(
      (p) =>
        p.organizationId === organizationId &&
        !p.deletedAt &&
        p.externalSource === src &&
        p.externalId === extId
    )
  }

  async create(
    organizationId: string,
    input: Omit<PayrollRunEntity, 'id' | 'folio' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
      folio?: string
    }
  ): Promise<PayrollRunEntity> {
    if (isPostgresEnabled()) {
      const hasSubCol = await hasPayrollSubsidiaryColumn()
      const id = crypto.randomUUID()
      const receiptsPayload = buildReceiptsPayloadWithMeta(
        input.receipts,
        input.subsidiaryId,
        input.subsidiaryName
      )

      return withPgTransaction(organizationId, async (client) => {
        const resolvedFolio = input.folio?.trim() || (await nextPgFolio(client, organizationId, 'NOM'))

        const res = hasSubCol
          ? await client.query<PayrollRow>(
              `
                INSERT INTO crm_payroll_runs (
                  id, organization_id, folio, period_label, frequency, start_date, end_date,
                  payment_date, status, payment_method, employees_count, total_gross, total_bonuses,
                  total_deductions, total_net, notes, receipts, subsidiary_id, bank_account_id, expense_policy_id,
                  external_id, external_source, external_synced_at
                )
                VALUES (
                  $1, $2, $3, $4, $5, $6, $7,
                  $8, $9, $10, $11, $12, $13,
                  $14, $15, $16, $17::jsonb, $18, $19, $20,
                  $21, $22, $23
                )
                RETURNING ${PAYROLL_WITH_SUB_COLUMNS}
              `,
              [
                id,
                organizationId,
                resolvedFolio,
                input.periodLabel,
                input.frequency,
                input.startDate ?? null,
                input.endDate ?? null,
                input.paymentDate,
                input.status,
                input.paymentMethod,
                input.employeesCount,
                input.totalGross,
                input.totalBonuses,
                input.totalDeductions,
                input.totalNet,
                input.notes ?? null,
                JSON.stringify(receiptsPayload),
                input.subsidiaryId ?? null,
                input.bankAccountId ?? null,
                input.expensePolicyId ?? null,
                input.externalId ?? null,
                input.externalSource ?? null,
                input.externalSyncedAt ?? null,
              ]
            )
          : await client.query<PayrollRow>(
              `
                INSERT INTO crm_payroll_runs (
                  id, organization_id, folio, period_label, frequency, start_date, end_date,
                  payment_date, status, payment_method, employees_count, total_gross, total_bonuses,
                  total_deductions, total_net, notes, receipts, bank_account_id, expense_policy_id,
                  external_id, external_source, external_synced_at
                )
                VALUES (
                  $1, $2, $3, $4, $5, $6, $7,
                  $8, $9, $10, $11, $12, $13,
                  $14, $15, $16, $17::jsonb, $18, $19,
                  $20, $21, $22
                )
                RETURNING ${PAYROLL_BASE_COLUMNS}
              `,
              [
                id,
                organizationId,
                resolvedFolio,
                input.periodLabel,
                input.frequency,
                input.startDate ?? null,
                input.endDate ?? null,
                input.paymentDate,
                input.status,
                input.paymentMethod,
                input.employeesCount,
                input.totalGross,
                input.totalBonuses,
                input.totalDeductions,
                input.totalNet,
                input.notes ?? null,
                JSON.stringify(receiptsPayload),
                input.bankAccountId ?? null,
                input.expensePolicyId ?? null,
                input.externalId ?? null,
                input.externalSource ?? null,
                input.externalSyncedAt ?? null,
              ]
            )

        const created = mapPayrollRow(res.rows[0])
        if (created.externalId && created.externalSource) {
          await upsertPayrollExternalMappingTx(
            client,
            organizationId,
            created.id,
            created.externalSource,
            created.externalId,
            'inbound'
          )
        }
        return created
      })
    }

    const db = readDb()
    const now = new Date().toISOString()
    const folio = input.folio?.trim() || nextFolio(organizationId, 'NOM')
    const entity: PayrollRunEntity = {
      ...input,
      id: crypto.randomUUID(),
      folio,
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.payrollRuns = [entity, ...(db.payrollRuns || [])]
    persistDb(db)
    return entity
  }

  async update(
    organizationId: string,
    id: string,
    patch: Partial<PayrollRunEntity>
  ): Promise<PayrollRunEntity | undefined> {
    if (isPostgresEnabled()) {
      const existing = await this.findById(organizationId, id)
      if (!existing) return undefined

      const hasSubCol = await hasPayrollSubsidiaryColumn()
      const nextSubsidiaryId =
        patch.subsidiaryId !== undefined ? patch.subsidiaryId : existing.subsidiaryId ?? null
      const nextSubsidiaryName =
        patch.subsidiaryName !== undefined ? patch.subsidiaryName : existing.subsidiaryName ?? null
      const nextCleanReceipts =
        patch.receipts !== undefined ? patch.receipts : existing.receipts
      const nextReceiptsPayload = buildReceiptsPayloadWithMeta(
        nextCleanReceipts,
        nextSubsidiaryId,
        nextSubsidiaryName
      )

      const nextExternalId = patch.externalId !== undefined ? patch.externalId : existing.externalId
      const nextExternalSource =
        patch.externalSource !== undefined ? patch.externalSource : existing.externalSource
      const nextExternalSyncedAt =
        patch.externalSyncedAt !== undefined ? patch.externalSyncedAt : existing.externalSyncedAt

      return withPgTransaction(organizationId, async (client) => {
        const res = hasSubCol
          ? await client.query<PayrollRow>(
              `
                UPDATE crm_payroll_runs
                SET period_label = $3,
                    frequency = $4,
                    start_date = $5,
                    end_date = $6,
                    payment_date = $7,
                    status = $8,
                    payment_method = $9,
                    employees_count = $10,
                    total_gross = $11,
                    total_bonuses = $12,
                    total_deductions = $13,
                    total_net = $14,
                    notes = $15,
                    receipts = $16::jsonb,
                    subsidiary_id = $17,
                    bank_account_id = $18,
                    expense_policy_id = $19,
                    external_id = $20,
                    external_source = $21,
                    external_synced_at = $22,
                    updated_at = NOW()
                WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL
                RETURNING ${PAYROLL_WITH_SUB_COLUMNS}
              `,
              [
                organizationId,
                id,
                patch.periodLabel ?? existing.periodLabel,
                patch.frequency ?? existing.frequency,
                patch.startDate !== undefined ? patch.startDate : existing.startDate,
                patch.endDate !== undefined ? patch.endDate : existing.endDate,
                patch.paymentDate ?? existing.paymentDate,
                patch.status ?? existing.status,
                patch.paymentMethod ?? existing.paymentMethod,
                patch.employeesCount ?? existing.employeesCount,
                patch.totalGross ?? existing.totalGross,
                patch.totalBonuses ?? existing.totalBonuses,
                patch.totalDeductions ?? existing.totalDeductions,
                patch.totalNet ?? existing.totalNet,
                patch.notes !== undefined ? patch.notes : existing.notes,
                JSON.stringify(nextReceiptsPayload),
                nextSubsidiaryId,
                patch.bankAccountId !== undefined ? patch.bankAccountId : existing.bankAccountId,
                patch.expensePolicyId !== undefined ? patch.expensePolicyId : existing.expensePolicyId,
                nextExternalId ?? null,
                nextExternalSource ?? null,
                nextExternalSyncedAt ?? null,
              ]
            )
          : await client.query<PayrollRow>(
              `
                UPDATE crm_payroll_runs
                SET period_label = $3,
                    frequency = $4,
                    start_date = $5,
                    end_date = $6,
                    payment_date = $7,
                    status = $8,
                    payment_method = $9,
                    employees_count = $10,
                    total_gross = $11,
                    total_bonuses = $12,
                    total_deductions = $13,
                    total_net = $14,
                    notes = $15,
                    receipts = $16::jsonb,
                    bank_account_id = $17,
                    expense_policy_id = $18,
                    external_id = $19,
                    external_source = $20,
                    external_synced_at = $21,
                    updated_at = NOW()
                WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL
                RETURNING ${PAYROLL_BASE_COLUMNS}
              `,
              [
                organizationId,
                id,
                patch.periodLabel ?? existing.periodLabel,
                patch.frequency ?? existing.frequency,
                patch.startDate !== undefined ? patch.startDate : existing.startDate,
                patch.endDate !== undefined ? patch.endDate : existing.endDate,
                patch.paymentDate ?? existing.paymentDate,
                patch.status ?? existing.status,
                patch.paymentMethod ?? existing.paymentMethod,
                patch.employeesCount ?? existing.employeesCount,
                patch.totalGross ?? existing.totalGross,
                patch.totalBonuses ?? existing.totalBonuses,
                patch.totalDeductions ?? existing.totalDeductions,
                patch.totalNet ?? existing.totalNet,
                patch.notes !== undefined ? patch.notes : existing.notes,
                JSON.stringify(nextReceiptsPayload),
                patch.bankAccountId !== undefined ? patch.bankAccountId : existing.bankAccountId,
                patch.expensePolicyId !== undefined ? patch.expensePolicyId : existing.expensePolicyId,
                nextExternalId ?? null,
                nextExternalSource ?? null,
                nextExternalSyncedAt ?? null,
              ]
            )

        const updated = res.rows[0] ? mapPayrollRow(res.rows[0]) : undefined
        if (updated?.externalId && updated.externalSource) {
          await upsertPayrollExternalMappingTx(
            client,
            organizationId,
            updated.id,
            updated.externalSource,
            updated.externalId,
            'bidirectional'
          )
        }
        return updated
      })
    }

    const db = readDb()
    const list = db.payrollRuns || []
    const idx = list.findIndex((p) => p.organizationId === organizationId && p.id === id && !p.deletedAt)
    if (idx < 0) return undefined
    const updated: PayrollRunEntity = {
      ...list[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    list[idx] = updated
    db.payrollRuns = list
    persistDb(db)
    return updated
  }

  async softDelete(organizationId: string, id: string): Promise<boolean> {
    if (isPostgresEnabled()) {
      const res = await queryPg(
        `
          UPDATE crm_payroll_runs
          SET deleted_at = NOW(), updated_at = NOW()
          WHERE organization_id = $1 AND id = $2 AND deleted_at IS NULL
        `,
        [organizationId, id]
      )
      return (res.rowCount ?? 0) > 0
    }

    const db = readDb()
    const list = db.payrollRuns || []
    const idx = list.findIndex((p) => p.organizationId === organizationId && p.id === id && !p.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now }
    db.payrollRuns = list
    persistDb(db)
    return true
  }
}
