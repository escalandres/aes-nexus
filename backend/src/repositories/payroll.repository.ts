import crypto from 'node:crypto'
import type { PayrollRun, Prisma } from '@prisma/client'
import { getPrismaClientReady } from '../db/prisma.ts'
import {
  nextFolio,
  paginateArray,
  persistDb,
  readDb,
  type PayrollReceiptLineEntity,
  type PayrollRunEntity,
} from '../db/storage.ts'
import type { PaginationQuery } from '../types/common.ts'

const SORT_FIELD_MAP: Record<string, keyof Prisma.PayrollRunOrderByWithRelationInput> = {
  folio: 'folio',
  periodLabel: 'periodLabel',
  frequency: 'frequency',
  paymentDate: 'paymentDate',
  status: 'status',
  totalNet: 'totalNet',
  totalGross: 'totalGross',
  externalId: 'externalId',
  external_id: 'externalId',
  externalSource: 'externalSource',
  externalSyncedAt: 'externalSyncedAt',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

function mapPrismaPayrollRun(row: PayrollRun): PayrollRunEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    folio: row.folio,
    periodLabel: row.periodLabel,
    frequency: (row.frequency as PayrollRunEntity['frequency']) || 'Quincenal',
    startDate: row.startDate ? row.startDate.toISOString().slice(0, 10) : null,
    endDate: row.endDate ? row.endDate.toISOString().slice(0, 10) : null,
    paymentDate: row.paymentDate.toISOString().slice(0, 10),
    status: (row.status as PayrollRunEntity['status']) || 'Borrador',
    paymentMethod: row.paymentMethod,
    employeesCount: row.employeesCount,
    totalGross: Number(row.totalGross),
    totalBonuses: Number(row.totalBonuses),
    totalDeductions: Number(row.totalDeductions),
    totalNet: Number(row.totalNet),
    notes: row.notes,
    receipts: Array.isArray(row.receipts) ? (row.receipts as unknown as PayrollReceiptLineEntity[]) : [],
    bankAccountId: row.bankAccountId,
    expensePolicyId: row.expensePolicyId,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

export class PayrollRepository {
  async list(organizationId: string, query: PaginationQuery, requestId: string) {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.PayrollRunWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(search
          ? {
              OR: [
                { folio: { contains: search, mode: 'insensitive' } },
                { periodLabel: { contains: search, mode: 'insensitive' } },
                { status: { contains: search, mode: 'insensitive' } },
                { frequency: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.payrollRun.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = SORT_FIELD_MAP[query.sortBy] || 'paymentDate'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = await prisma.payrollRun.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaPayrollRun),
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
    const rows = (db.payrollRuns || []).filter((p) => p.organizationId === organizationId)
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['folio', 'periodLabel', 'status', 'frequency', 'externalId']
    )
  }

  async findById(organizationId: string, id: string): Promise<PayrollRunEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.payrollRun.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaPayrollRun(row) : undefined
    }

    const db = readDb()
    return (db.payrollRuns || []).find(
      (p) => p.organizationId === organizationId && p.id === id && !p.deletedAt
    )
  }

  async findByFolio(organizationId: string, folio: string): Promise<PayrollRunEntity | undefined> {
    const norm = folio.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.payrollRun.findFirst({
        where: {
          organizationId,
          folio: { equals: norm, mode: 'insensitive' },
          deletedAt: null,
        },
      })
      return row ? mapPrismaPayrollRun(row) : undefined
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
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.payrollRun.findFirst({
        where: {
          organizationId,
          externalSource: src,
          externalId: extId,
          deletedAt: null,
        },
      })
      return row ? mapPrismaPayrollRun(row) : undefined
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
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const year = new Date().getUTCFullYear()
        let resolvedFolio = input.folio?.trim()
        if (!resolvedFolio) {
          const count = await tx.payrollRun.count({ where: { organizationId } })
          resolvedFolio = `NOM-${year}-${String(count + 1).padStart(3, '0')}`
        }

        const record = await tx.payrollRun.create({
          data: {
            organizationId,
            folio: resolvedFolio,
            periodLabel: input.periodLabel,
            frequency: input.frequency,
            startDate: input.startDate ? new Date(input.startDate) : null,
            endDate: input.endDate ? new Date(input.endDate) : null,
            paymentDate: new Date(input.paymentDate),
            status: input.status,
            paymentMethod: input.paymentMethod,
            employeesCount: input.employeesCount,
            totalGross: input.totalGross,
            totalBonuses: input.totalBonuses,
            totalDeductions: input.totalDeductions,
            totalNet: input.totalNet,
            notes: input.notes,
            receipts: input.receipts as unknown as Prisma.InputJsonValue,
            bankAccountId: input.bankAccountId,
            expensePolicyId: input.expensePolicyId,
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
                entityType: 'payroll_run',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'payroll_run',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return record
      })

      return mapPrismaPayrollRun(created)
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
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.payrollRun.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      if (!existing) return undefined

      const nextExternalId = patch.externalId !== undefined ? patch.externalId : existing.externalId
      const nextExternalSource =
        patch.externalSource !== undefined ? patch.externalSource : existing.externalSource
      const nextExternalSyncedAt =
        patch.externalSyncedAt !== undefined
          ? patch.externalSyncedAt
            ? new Date(patch.externalSyncedAt)
            : null
          : existing.externalSyncedAt

      const updated = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const record = await tx.payrollRun.update({
          where: { id },
          data: {
            ...(patch.periodLabel !== undefined ? { periodLabel: patch.periodLabel } : {}),
            ...(patch.frequency !== undefined ? { frequency: patch.frequency } : {}),
            ...(patch.startDate !== undefined
              ? { startDate: patch.startDate ? new Date(patch.startDate) : null }
              : {}),
            ...(patch.endDate !== undefined
              ? { endDate: patch.endDate ? new Date(patch.endDate) : null }
              : {}),
            ...(patch.paymentDate !== undefined ? { paymentDate: new Date(patch.paymentDate) } : {}),
            ...(patch.status !== undefined ? { status: patch.status } : {}),
            ...(patch.paymentMethod !== undefined ? { paymentMethod: patch.paymentMethod } : {}),
            ...(patch.employeesCount !== undefined ? { employeesCount: patch.employeesCount } : {}),
            ...(patch.totalGross !== undefined ? { totalGross: patch.totalGross } : {}),
            ...(patch.totalBonuses !== undefined ? { totalBonuses: patch.totalBonuses } : {}),
            ...(patch.totalDeductions !== undefined ? { totalDeductions: patch.totalDeductions } : {}),
            ...(patch.totalNet !== undefined ? { totalNet: patch.totalNet } : {}),
            ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
            ...(patch.receipts !== undefined
              ? { receipts: patch.receipts as unknown as Prisma.InputJsonValue }
              : {}),
            ...(patch.bankAccountId !== undefined ? { bankAccountId: patch.bankAccountId } : {}),
            ...(patch.expensePolicyId !== undefined ? { expensePolicyId: patch.expensePolicyId } : {}),
            externalId: nextExternalId ?? null,
            externalSource: nextExternalSource ?? null,
            externalSyncedAt: nextExternalSyncedAt,
          },
        })

        if (record.externalId && record.externalSource) {
          await tx.externalIdMapping.upsert({
            where: {
              organizationId_entityType_entityId_externalSystem: {
                organizationId,
                entityType: 'payroll_run',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'payroll_run',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'bidirectional',
            },
          })
        }

        return record
      })

      return mapPrismaPayrollRun(updated)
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
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.payrollRun.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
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
