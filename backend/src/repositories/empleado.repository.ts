import crypto from 'node:crypto'
import type { Employee, EmployeeSubsidiaryAssignment, Prisma } from '@prisma/client'
import { hasEmployeeSubsidiariesTable } from '../db/postgres.ts'
import { getPrismaClientReady } from '../db/prisma.ts'
import {
  paginateArray,
  persistDb,
  readDb,
  type EmployeeEntity,
  type EmployeeSubsidiaryAssignmentEntity,
} from '../db/storage.ts'
import type { PaginationQuery } from '../types/common.ts'

const SORT_FIELD_MAP: Record<string, keyof Prisma.EmployeeOrderByWithRelationInput> = {
  employeeCode: 'employeeCode',
  fullName: 'fullName',
  email: 'email',
  position: 'position',
  status: 'status',
  grossMonthlySalary: 'grossMonthlySalary',
  externalId: 'externalId',
  external_id: 'externalId',
  externalSource: 'externalSource',
  externalSyncedAt: 'externalSyncedAt',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const SUB_ASSIGNMENTS_META_KEY = '_subsidiaryAssignments'
const SUB_IDS_META_KEY = '_subsidiaryIds'

type PrismaEmployeeWithSubsidiaries = Employee & {
  subsidiaryAssignments?: EmployeeSubsidiaryAssignment[]
}

function readJsonSubsidiaryAssignments(bankPackValues: Prisma.JsonValue | null): EmployeeSubsidiaryAssignmentEntity[] {
  if (!bankPackValues || typeof bankPackValues !== 'object' || Array.isArray(bankPackValues)) {
    return []
  }
  const rawList = (bankPackValues as Record<string, unknown>)[SUB_ASSIGNMENTS_META_KEY]
  if (!Array.isArray(rawList)) return []
  return rawList
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .filter((item) => typeof item.subsidiaryId === 'string' && item.subsidiaryId.length > 0)
    .map((item) => ({
      subsidiaryId: String(item.subsidiaryId),
      isPrimary: Boolean(item.isPrimary),
      assignmentReason:
        typeof item.assignmentReason === 'string' && item.assignmentReason.trim()
          ? item.assignmentReason.trim().slice(0, 120)
          : null,
    }))
}

function buildBankPackWithSubsidiaryMetadata(
  existingJson: Prisma.JsonValue | null | undefined,
  normalized: {
    primarySubsidiaryId: string | null
    additionalSubsidiaryIds: string[]
    subsidiaryAssignments: EmployeeSubsidiaryAssignmentEntity[]
  }
): Prisma.InputJsonValue {
  const baseObj: Record<string, unknown> =
    existingJson && typeof existingJson === 'object' && !Array.isArray(existingJson)
      ? { ...(existingJson as Record<string, unknown>) }
      : {}
  const allSubIds = Array.from(
    new Set([
      ...(normalized.primarySubsidiaryId ? [normalized.primarySubsidiaryId] : []),
      ...normalized.additionalSubsidiaryIds,
    ])
  )
  baseObj[SUB_ASSIGNMENTS_META_KEY] = normalized.subsidiaryAssignments
  baseObj[SUB_IDS_META_KEY] = allSubIds
  return baseObj as Prisma.InputJsonValue
}

export function normalizeEmployeeSubsidiaryAssignments(
  primarySubsidiaryId: string | null | undefined,
  additionalIds?: string[],
  rawAssignments?: EmployeeSubsidiaryAssignmentEntity[]
): {
  primarySubsidiaryId: string | null
  additionalSubsidiaryIds: string[]
  subsidiaryAssignments: EmployeeSubsidiaryAssignmentEntity[]
} {
  let effectivePrimary = primarySubsidiaryId || null
  if (!effectivePrimary && Array.isArray(rawAssignments)) {
    const primaryRow = rawAssignments.find((a) => a.isPrimary && a.subsidiaryId)
    if (primaryRow) effectivePrimary = primaryRow.subsidiaryId
  }

  const secondaryMap = new Map<string, string | null>()
  let primaryReason: string | null = null

  if (Array.isArray(rawAssignments)) {
    for (const row of rawAssignments) {
      if (!row?.subsidiaryId) continue
      const reason = typeof row.assignmentReason === 'string' && row.assignmentReason.trim()
        ? row.assignmentReason.trim().slice(0, 120)
        : null
      if (row.subsidiaryId === effectivePrimary) {
        if (reason) primaryReason = reason
        continue
      }
      if (!secondaryMap.has(row.subsidiaryId)) {
        secondaryMap.set(row.subsidiaryId, reason)
      }
    }
  }

  if (Array.isArray(additionalIds)) {
    for (const subId of additionalIds) {
      if (!subId || subId === effectivePrimary) continue
      if (!secondaryMap.has(subId)) {
        secondaryMap.set(subId, null)
      }
    }
  }

  const subsidiaryAssignments: EmployeeSubsidiaryAssignmentEntity[] = []
  if (effectivePrimary) {
    subsidiaryAssignments.push({
      subsidiaryId: effectivePrimary,
      isPrimary: true,
      assignmentReason: primaryReason,
    })
  }
  for (const [subsidiaryId, assignmentReason] of secondaryMap.entries()) {
    subsidiaryAssignments.push({
      subsidiaryId,
      isPrimary: false,
      assignmentReason,
    })
  }

  return {
    primarySubsidiaryId: effectivePrimary,
    additionalSubsidiaryIds: Array.from(secondaryMap.keys()),
    subsidiaryAssignments,
  }
}

function mapPrismaEmployee(row: PrismaEmployeeWithSubsidiaries): EmployeeEntity {
  const pivotRows = (row.subsidiaryAssignments || []).map((a) => ({
    subsidiaryId: a.subsidiaryId,
    isPrimary: Boolean(a.isPrimary),
    assignmentReason: a.assignmentReason ?? null,
  }))
  const jsonRows = readJsonSubsidiaryAssignments(row.bankPackValues)
  const rawRows = pivotRows.length > 0 ? [...pivotRows, ...jsonRows] : jsonRows
  const normalized = normalizeEmployeeSubsidiaryAssignments(row.subsidiaryId, undefined, rawRows)

  return {
    id: row.id,
    organizationId: row.organizationId,
    employeeCode: row.employeeCode,
    fullName: row.fullName,
    email: row.email,
    phone: row.phone,
    position: row.position,
    departmentId: row.departmentId,
    locationId: row.locationId,
    subsidiaryId: normalized.primarySubsidiaryId,
    additionalSubsidiaryIds: normalized.additionalSubsidiaryIds,
    subsidiaryAssignments: normalized.subsidiaryAssignments,
    status: row.status === 'Inactivo' ? 'Inactivo' : row.status === 'Vacaciones' ? 'Vacaciones' : 'Activo',
    contractType: row.contractType,
    paymentFrequency: row.paymentFrequency,
    grossMonthlySalary: Number(row.grossMonthlySalary),
    rfc: row.rfc,
    curp: row.curp,
    nss: row.nss,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

export class EmpleadoRepository {
  async list(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    subsidiaryIdFilter?: string
  ) {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const hasPivotTable = await hasEmployeeSubsidiariesTable()
      const search = query.search.trim()
      const where: Prisma.EmployeeWhereInput = {
        organizationId,
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(subsidiaryIdFilter
          ? hasPivotTable
            ? {
                OR: [
                  { subsidiaryId: subsidiaryIdFilter },
                  { subsidiaryAssignments: { some: { subsidiaryId: subsidiaryIdFilter } } },
                ],
              }
            : {
                OR: [
                  { subsidiaryId: subsidiaryIdFilter },
                  {
                    bankPackValues: {
                      path: [SUB_IDS_META_KEY],
                      array_contains: [subsidiaryIdFilter],
                    },
                  },
                ],
              }
          : {}),
        ...(search
          ? {
              AND: [
                {
                  OR: [
                    { employeeCode: { contains: search, mode: 'insensitive' } },
                    { fullName: { contains: search, mode: 'insensitive' } },
                    { email: { contains: search, mode: 'insensitive' } },
                    { position: { contains: search, mode: 'insensitive' } },
                    { externalId: { contains: search, mode: 'insensitive' } },
                  ],
                },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.employee.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = SORT_FIELD_MAP[query.sortBy] || 'updatedAt'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = hasPivotTable
        ? await prisma.employee.findMany({
            where,
            include: {
              subsidiaryAssignments: {
                orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
              },
            },
            orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
            skip,
            take: query.pageSize,
          })
        : await prisma.employee.findMany({
            where,
            orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
            skip,
            take: query.pageSize,
          })

      return {
        data: rows.map(mapPrismaEmployee),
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
    const rows = (db.employees || [])
      .filter((e) => {
        if (e.organizationId !== organizationId) return false
        if (!subsidiaryIdFilter) return true
        if (e.subsidiaryId === subsidiaryIdFilter) return true
        if ((e.additionalSubsidiaryIds || []).includes(subsidiaryIdFilter)) return true
        return (e.subsidiaryAssignments || []).some((a) => a.subsidiaryId === subsidiaryIdFilter)
      })
      .map((e) => {
        const normalized = normalizeEmployeeSubsidiaryAssignments(
          e.subsidiaryId,
          e.additionalSubsidiaryIds,
          e.subsidiaryAssignments
        )
        return {
          ...e,
          subsidiaryId: normalized.primarySubsidiaryId,
          additionalSubsidiaryIds: normalized.additionalSubsidiaryIds,
          subsidiaryAssignments: normalized.subsidiaryAssignments,
        }
      })

    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['employeeCode', 'fullName', 'email', 'position', 'externalId']
    )
  }

  async findById(organizationId: string, id: string): Promise<EmployeeEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const hasPivotTable = await hasEmployeeSubsidiariesTable()
      const row = hasPivotTable
        ? await prisma.employee.findFirst({
            where: { id, organizationId, deletedAt: null },
            include: {
              subsidiaryAssignments: {
                orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
              },
            },
          })
        : await prisma.employee.findFirst({
            where: { id, organizationId, deletedAt: null },
          })
      return row ? mapPrismaEmployee(row) : undefined
    }

    const db = readDb()
    const found = (db.employees || []).find(
      (e) => e.organizationId === organizationId && e.id === id && !e.deletedAt
    )
    if (!found) return undefined
    const normalized = normalizeEmployeeSubsidiaryAssignments(
      found.subsidiaryId,
      found.additionalSubsidiaryIds,
      found.subsidiaryAssignments
    )
    return {
      ...found,
      subsidiaryId: normalized.primarySubsidiaryId,
      additionalSubsidiaryIds: normalized.additionalSubsidiaryIds,
      subsidiaryAssignments: normalized.subsidiaryAssignments,
    }
  }

  async findByCode(organizationId: string, employeeCode: string): Promise<EmployeeEntity | undefined> {
    const normCode = employeeCode.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const hasPivotTable = await hasEmployeeSubsidiariesTable()
      const row = hasPivotTable
        ? await prisma.employee.findFirst({
            where: {
              organizationId,
              employeeCode: { equals: normCode, mode: 'insensitive' },
              deletedAt: null,
            },
            include: {
              subsidiaryAssignments: {
                orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
              },
            },
          })
        : await prisma.employee.findFirst({
            where: {
              organizationId,
              employeeCode: { equals: normCode, mode: 'insensitive' },
              deletedAt: null,
            },
          })
      return row ? mapPrismaEmployee(row) : undefined
    }

    const db = readDb()
    return (db.employees || []).find(
      (e) =>
        e.organizationId === organizationId &&
        !e.deletedAt &&
        e.employeeCode.trim().toLowerCase() === normCode.toLowerCase()
    )
  }

  async findByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<EmployeeEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const hasPivotTable = await hasEmployeeSubsidiariesTable()
      const row = hasPivotTable
        ? await prisma.employee.findFirst({
            where: {
              organizationId,
              externalSource: src,
              externalId: extId,
              deletedAt: null,
            },
            include: {
              subsidiaryAssignments: {
                orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
              },
            },
          })
        : await prisma.employee.findFirst({
            where: {
              organizationId,
              externalSource: src,
              externalId: extId,
              deletedAt: null,
            },
          })
      return row ? mapPrismaEmployee(row) : undefined
    }

    const db = readDb()
    return (db.employees || []).find(
      (e) =>
        e.organizationId === organizationId &&
        !e.deletedAt &&
        e.externalSource === src &&
        e.externalId === extId
    )
  }

  async create(
    organizationId: string,
    input: Omit<EmployeeEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<EmployeeEntity> {
    const normalized = normalizeEmployeeSubsidiaryAssignments(
      input.subsidiaryId,
      input.additionalSubsidiaryIds,
      input.subsidiaryAssignments
    )

    const prisma = await getPrismaClientReady()
    if (prisma) {
      const hasPivotTable = await hasEmployeeSubsidiariesTable()
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const record = await tx.employee.create({
          data: {
            organizationId,
            employeeCode: input.employeeCode,
            fullName: input.fullName,
            email: input.email,
            phone: input.phone,
            position: input.position,
            departmentId: input.departmentId,
            locationId: input.locationId,
            subsidiaryId: normalized.primarySubsidiaryId,
            status: input.status,
            contractType: input.contractType,
            paymentFrequency: input.paymentFrequency,
            grossMonthlySalary: input.grossMonthlySalary,
            rfc: input.rfc,
            curp: input.curp,
            nss: input.nss,
            bankPackValues: buildBankPackWithSubsidiaryMetadata(null, normalized),
            externalId: input.externalId ?? null,
            externalSource: input.externalSource ?? null,
            externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
          },
        })

        if (hasPivotTable && normalized.subsidiaryAssignments.length > 0) {
          await tx.employeeSubsidiaryAssignment.createMany({
            data: normalized.subsidiaryAssignments.map((item) => ({
              organizationId,
              employeeId: record.id,
              subsidiaryId: item.subsidiaryId,
              isPrimary: item.isPrimary,
              assignmentReason: item.assignmentReason,
            })),
          })
        }

        if (record.externalId && record.externalSource) {
          await tx.externalIdMapping.upsert({
            where: {
              organizationId_entityType_entityId_externalSystem: {
                organizationId,
                entityType: 'employee',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'employee',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return hasPivotTable
          ? tx.employee.findFirstOrThrow({
              where: { id: record.id },
              include: {
                subsidiaryAssignments: {
                  orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
                },
              },
            })
          : record
      })

      return mapPrismaEmployee(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const entity: EmployeeEntity = {
      ...input,
      subsidiaryId: normalized.primarySubsidiaryId,
      additionalSubsidiaryIds: normalized.additionalSubsidiaryIds,
      subsidiaryAssignments: normalized.subsidiaryAssignments,
      id: crypto.randomUUID(),
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.employees = [entity, ...(db.employees || [])]
    persistDb(db)
    return entity
  }

  async update(
    organizationId: string,
    id: string,
    patch: Partial<EmployeeEntity>
  ): Promise<EmployeeEntity | undefined> {
    const hasSubsidiaryPatch =
      patch.subsidiaryId !== undefined ||
      patch.additionalSubsidiaryIds !== undefined ||
      patch.subsidiaryAssignments !== undefined

    const prisma = await getPrismaClientReady()
    if (prisma) {
      const hasPivotTable = await hasEmployeeSubsidiariesTable()
      const existing: PrismaEmployeeWithSubsidiaries | null = hasPivotTable
        ? await prisma.employee.findFirst({
            where: { id, organizationId, deletedAt: null },
            include: {
              subsidiaryAssignments: {
                orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
              },
            },
          })
        : await prisma.employee.findFirst({
            where: { id, organizationId, deletedAt: null },
          })
      if (!existing) return undefined

      const pivotExisting: EmployeeSubsidiaryAssignmentEntity[] =
        (existing.subsidiaryAssignments || []).map((a) => ({
          subsidiaryId: a.subsidiaryId,
          isPrimary: a.isPrimary,
          assignmentReason: a.assignmentReason ?? null,
        }))
      const existingAssignments =
        pivotExisting.length > 0
          ? pivotExisting
          : readJsonSubsidiaryAssignments(existing.bankPackValues)

      const normalized = hasSubsidiaryPatch
        ? normalizeEmployeeSubsidiaryAssignments(
            patch.subsidiaryId !== undefined ? patch.subsidiaryId : existing.subsidiaryId,
            patch.additionalSubsidiaryIds !== undefined
              ? patch.additionalSubsidiaryIds
              : existingAssignments.filter((a) => !a.isPrimary).map((a) => a.subsidiaryId),
            patch.subsidiaryAssignments !== undefined
              ? patch.subsidiaryAssignments
              : existingAssignments
          )
        : null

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
        const record = await tx.employee.update({
          where: { id },
          data: {
            ...(patch.employeeCode !== undefined ? { employeeCode: patch.employeeCode } : {}),
            ...(patch.fullName !== undefined ? { fullName: patch.fullName } : {}),
            ...(patch.email !== undefined ? { email: patch.email } : {}),
            ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
            ...(patch.position !== undefined ? { position: patch.position } : {}),
            ...(patch.departmentId !== undefined ? { departmentId: patch.departmentId } : {}),
            ...(patch.locationId !== undefined ? { locationId: patch.locationId } : {}),
            ...(normalized
              ? {
                  subsidiaryId: normalized.primarySubsidiaryId,
                  bankPackValues: buildBankPackWithSubsidiaryMetadata(
                    existing.bankPackValues,
                    normalized
                  ),
                }
              : {}),
            ...(patch.status !== undefined ? { status: patch.status } : {}),
            ...(patch.contractType !== undefined ? { contractType: patch.contractType } : {}),
            ...(patch.paymentFrequency !== undefined ? { paymentFrequency: patch.paymentFrequency } : {}),
            ...(patch.grossMonthlySalary !== undefined ? { grossMonthlySalary: patch.grossMonthlySalary } : {}),
            ...(patch.rfc !== undefined ? { rfc: patch.rfc } : {}),
            ...(patch.curp !== undefined ? { curp: patch.curp } : {}),
            ...(patch.nss !== undefined ? { nss: patch.nss } : {}),
            externalId: nextExternalId ?? null,
            externalSource: nextExternalSource ?? null,
            externalSyncedAt: nextExternalSyncedAt,
          },
        })

        if (hasPivotTable && normalized) {
          await tx.employeeSubsidiaryAssignment.deleteMany({
            where: { employeeId: id, organizationId },
          })
          if (normalized.subsidiaryAssignments.length > 0) {
            await tx.employeeSubsidiaryAssignment.createMany({
              data: normalized.subsidiaryAssignments.map((item) => ({
                organizationId,
                employeeId: id,
                subsidiaryId: item.subsidiaryId,
                isPrimary: item.isPrimary,
                assignmentReason: item.assignmentReason,
              })),
            })
          }
        }

        if (record.externalId && record.externalSource) {
          await tx.externalIdMapping.upsert({
            where: {
              organizationId_entityType_entityId_externalSystem: {
                organizationId,
                entityType: 'employee',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'employee',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'bidirectional',
            },
          })
        }

        return hasPivotTable
          ? tx.employee.findFirstOrThrow({
              where: { id: record.id },
              include: {
                subsidiaryAssignments: {
                  orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
                },
              },
            })
          : record
      })

      return mapPrismaEmployee(updated)
    }

    const db = readDb()
    const list = db.employees || []
    const idx = list.findIndex((e) => e.organizationId === organizationId && e.id === id && !e.deletedAt)
    if (idx < 0) return undefined
    const prev = list[idx]
    const normalized = hasSubsidiaryPatch
      ? normalizeEmployeeSubsidiaryAssignments(
          patch.subsidiaryId !== undefined ? patch.subsidiaryId : prev.subsidiaryId,
          patch.additionalSubsidiaryIds !== undefined
            ? patch.additionalSubsidiaryIds
            : prev.additionalSubsidiaryIds,
          patch.subsidiaryAssignments !== undefined
            ? patch.subsidiaryAssignments
            : prev.subsidiaryAssignments
        )
      : normalizeEmployeeSubsidiaryAssignments(
          prev.subsidiaryId,
          prev.additionalSubsidiaryIds,
          prev.subsidiaryAssignments
        )

    const updated: EmployeeEntity = {
      ...prev,
      ...patch,
      subsidiaryId: normalized.primarySubsidiaryId,
      additionalSubsidiaryIds: normalized.additionalSubsidiaryIds,
      subsidiaryAssignments: normalized.subsidiaryAssignments,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    list[idx] = updated
    db.employees = list
    persistDb(db)
    return updated
  }

  async softDelete(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.employee.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }

    const db = readDb()
    const list = db.employees || []
    const idx = list.findIndex((e) => e.organizationId === organizationId && e.id === id && !e.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now }
    db.employees = list
    persistDb(db)
    return true
  }
}
