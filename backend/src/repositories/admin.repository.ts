import crypto from 'node:crypto'
import type { Department, Location, Prisma, ReturnWorkflow } from '@prisma/client'
import { getPrismaClientReady } from '../db/prisma.ts'
import {
  createDefaultReturnWorkflows,
  paginateArray,
  persistDb,
  readDb,
  type DepartmentEntity,
  type LocationEntity,
  type ReturnWorkflowEntity,
  type ReturnWorkflowStepRuleEntity,
} from '../db/storage.ts'
import type { PaginationQuery } from '../types/common.ts'

const DEPT_SORT_MAP: Record<string, keyof Prisma.DepartmentOrderByWithRelationInput> = {
  code: 'code',
  name: 'name',
  costCenter: 'costCenter',
  leader: 'leader',
  status: 'status',
  externalId: 'externalId',
  external_id: 'externalId',
  externalSource: 'externalSource',
  externalSyncedAt: 'externalSyncedAt',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

const LOC_SORT_MAP: Record<string, keyof Prisma.LocationOrderByWithRelationInput> = {
  code: 'code',
  name: 'name',
  type: 'type',
  city: 'city',
  state: 'state',
  status: 'status',
  externalId: 'externalId',
  external_id: 'externalId',
  externalSource: 'externalSource',
  externalSyncedAt: 'externalSyncedAt',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

function mapPrismaDepartment(row: Department): DepartmentEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    code: row.code,
    name: row.name,
    costCenter: row.costCenter,
    leader: row.leader,
    subsidiaryId: row.subsidiaryId,
    locationId: row.locationId,
    status: row.status === 'Inactivo' ? 'Inactivo' : 'Activo',
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

function mapPrismaLocation(row: Location): LocationEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    code: row.code,
    name: row.name,
    type: (row.type as LocationEntity['type']) || 'Oficina',
    city: row.city,
    state: row.state,
    address: row.address,
    subsidiaryId: row.subsidiaryId,
    status: row.status === 'Inactiva' ? 'Inactiva' : 'Activa',
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

function mapPrismaReturnWorkflow(row: ReturnWorkflow): ReturnWorkflowEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    entityKind: row.entityKind === 'supplier' ? 'supplier' : 'customer',
    initialStatus: row.initialStatus,
    preventDeleteAfterSettlement: row.preventDeleteAfterSettlement,
    updatedBy: row.updatedBy,
    steps: Array.isArray(row.steps) ? (row.steps as unknown as ReturnWorkflowStepRuleEntity[]) : [],
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

export class AdminRepository {
  // --- Departments ---
  async listDepartments(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { status?: string; subsidiaryId?: string }
  ) {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.DepartmentWhereInput = {
        organizationId,
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.subsidiaryId ? { subsidiaryId: filters.subsidiaryId } : {}),
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(search
          ? {
              OR: [
                { code: { contains: search, mode: 'insensitive' } },
                { name: { contains: search, mode: 'insensitive' } },
                { costCenter: { contains: search, mode: 'insensitive' } },
                { leader: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.department.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = DEPT_SORT_MAP[query.sortBy] || 'updatedAt'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = await prisma.department.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaDepartment),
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
    const rows = (db.departments || []).filter(
      (d) =>
        d.organizationId === organizationId &&
        (!filters?.status || d.status === filters.status) &&
        (!filters?.subsidiaryId || d.subsidiaryId === filters.subsidiaryId)
    )
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['code', 'name', 'costCenter', 'leader', 'externalId']
    )
  }

  async findDepartmentById(organizationId: string, id: string): Promise<DepartmentEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.department.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaDepartment(row) : undefined
    }

    const db = readDb()
    return db.departments.find((d) => d.organizationId === organizationId && d.id === id && !d.deletedAt)
  }

  async findDepartmentByCode(organizationId: string, code: string): Promise<DepartmentEntity | undefined> {
    const normCode = code.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.department.findFirst({
        where: {
          organizationId,
          code: { equals: normCode, mode: 'insensitive' },
          deletedAt: null,
        },
      })
      return row ? mapPrismaDepartment(row) : undefined
    }

    const db = readDb()
    return db.departments.find(
      (d) =>
        d.organizationId === organizationId &&
        !d.deletedAt &&
        d.code.trim().toLowerCase() === normCode.toLowerCase()
    )
  }

  async findDepartmentByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<DepartmentEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.department.findFirst({
        where: { organizationId, externalSource: src, externalId: extId, deletedAt: null },
      })
      return row ? mapPrismaDepartment(row) : undefined
    }

    const db = readDb()
    return db.departments.find(
      (d) =>
        d.organizationId === organizationId &&
        !d.deletedAt &&
        d.externalSource === src &&
        d.externalId === extId
    )
  }

  async createDepartment(
    organizationId: string,
    input: Omit<DepartmentEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<DepartmentEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const record = await tx.department.create({
          data: {
            organizationId,
            code: input.code,
            name: input.name,
            costCenter: input.costCenter,
            leader: input.leader,
            subsidiaryId: input.subsidiaryId ?? null,
            locationId: input.locationId ?? null,
            status: input.status,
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
                entityType: 'department',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'department',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return record
      })

      return mapPrismaDepartment(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const entity: DepartmentEntity = {
      ...input,
      id: crypto.randomUUID(),
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.departments.unshift(entity)
    persistDb(db)
    return entity
  }

  async updateDepartment(
    organizationId: string,
    id: string,
    patch: Partial<DepartmentEntity>
  ): Promise<DepartmentEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.department.findFirst({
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
        const record = await tx.department.update({
          where: { id },
          data: {
            ...(patch.code !== undefined ? { code: patch.code } : {}),
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.costCenter !== undefined ? { costCenter: patch.costCenter } : {}),
            ...(patch.leader !== undefined ? { leader: patch.leader } : {}),
            ...(patch.subsidiaryId !== undefined ? { subsidiaryId: patch.subsidiaryId } : {}),
            ...(patch.locationId !== undefined ? { locationId: patch.locationId } : {}),
            ...(patch.status !== undefined ? { status: patch.status } : {}),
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
                entityType: 'department',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'department',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'bidirectional',
            },
          })
        }

        return record
      })

      return mapPrismaDepartment(updated)
    }

    const db = readDb()
    const idx = db.departments.findIndex(
      (d) => d.organizationId === organizationId && d.id === id && !d.deletedAt
    )
    if (idx < 0) return undefined
    const updated: DepartmentEntity = {
      ...db.departments[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    db.departments[idx] = updated
    persistDb(db)
    return updated
  }

  async softDeleteDepartment(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.department.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }

    const db = readDb()
    const idx = db.departments.findIndex(
      (d) => d.organizationId === organizationId && d.id === id && !d.deletedAt
    )
    if (idx < 0) return false
    const now = new Date().toISOString()
    db.departments[idx] = { ...db.departments[idx], deletedAt: now, updatedAt: now }
    persistDb(db)
    return true
  }

  // --- Locations ---
  async listLocations(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { status?: string; type?: string; subsidiaryId?: string }
  ) {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.LocationWhereInput = {
        organizationId,
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.type ? { type: filters.type } : {}),
        ...(filters?.subsidiaryId ? { subsidiaryId: filters.subsidiaryId } : {}),
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(search
          ? {
              OR: [
                { code: { contains: search, mode: 'insensitive' } },
                { name: { contains: search, mode: 'insensitive' } },
                { city: { contains: search, mode: 'insensitive' } },
                { state: { contains: search, mode: 'insensitive' } },
                { address: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.location.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = LOC_SORT_MAP[query.sortBy] || 'updatedAt'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = await prisma.location.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaLocation),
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
    const rows = (db.locations || []).filter(
      (l) =>
        l.organizationId === organizationId &&
        (!filters?.status || l.status === filters.status) &&
        (!filters?.type || l.type === filters.type) &&
        (!filters?.subsidiaryId || l.subsidiaryId === filters.subsidiaryId)
    )
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['code', 'name', 'city', 'state', 'address', 'externalId']
    )
  }

  async findLocationById(organizationId: string, id: string): Promise<LocationEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.location.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaLocation(row) : undefined
    }

    const db = readDb()
    return db.locations.find((l) => l.organizationId === organizationId && l.id === id && !l.deletedAt)
  }

  async findLocationByCode(organizationId: string, code: string): Promise<LocationEntity | undefined> {
    const normCode = code.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.location.findFirst({
        where: {
          organizationId,
          code: { equals: normCode, mode: 'insensitive' },
          deletedAt: null,
        },
      })
      return row ? mapPrismaLocation(row) : undefined
    }

    const db = readDb()
    return db.locations.find(
      (l) =>
        l.organizationId === organizationId &&
        !l.deletedAt &&
        l.code.trim().toLowerCase() === normCode.toLowerCase()
    )
  }

  async findLocationByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<LocationEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.location.findFirst({
        where: { organizationId, externalSource: src, externalId: extId, deletedAt: null },
      })
      return row ? mapPrismaLocation(row) : undefined
    }

    const db = readDb()
    return db.locations.find(
      (l) =>
        l.organizationId === organizationId &&
        !l.deletedAt &&
        l.externalSource === src &&
        l.externalId === extId
    )
  }

  async createLocation(
    organizationId: string,
    input: Omit<LocationEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<LocationEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const record = await tx.location.create({
          data: {
            organizationId,
            code: input.code,
            name: input.name,
            type: input.type,
            city: input.city,
            state: input.state,
            address: input.address,
            subsidiaryId: input.subsidiaryId ?? null,
            status: input.status,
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
                entityType: 'location',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'location',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return record
      })

      return mapPrismaLocation(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const entity: LocationEntity = {
      ...input,
      id: crypto.randomUUID(),
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.locations.unshift(entity)
    persistDb(db)
    return entity
  }

  async updateLocation(
    organizationId: string,
    id: string,
    patch: Partial<LocationEntity>
  ): Promise<LocationEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.location.findFirst({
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
        const record = await tx.location.update({
          where: { id },
          data: {
            ...(patch.code !== undefined ? { code: patch.code } : {}),
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.type !== undefined ? { type: patch.type } : {}),
            ...(patch.city !== undefined ? { city: patch.city } : {}),
            ...(patch.state !== undefined ? { state: patch.state } : {}),
            ...(patch.address !== undefined ? { address: patch.address } : {}),
            ...(patch.subsidiaryId !== undefined ? { subsidiaryId: patch.subsidiaryId } : {}),
            ...(patch.status !== undefined ? { status: patch.status } : {}),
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
                entityType: 'location',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'location',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'bidirectional',
            },
          })
        }

        return record
      })

      return mapPrismaLocation(updated)
    }

    const db = readDb()
    const idx = db.locations.findIndex(
      (l) => l.organizationId === organizationId && l.id === id && !l.deletedAt
    )
    if (idx < 0) return undefined
    const updated: LocationEntity = {
      ...db.locations[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    db.locations[idx] = updated
    persistDb(db)
    return updated
  }

  async softDeleteLocation(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.location.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }

    const db = readDb()
    const idx = db.locations.findIndex(
      (l) => l.organizationId === organizationId && l.id === id && !l.deletedAt
    )
    if (idx < 0) return false
    const now = new Date().toISOString()
    db.locations[idx] = { ...db.locations[idx], deletedAt: now, updatedAt: now }
    persistDb(db)
    return true
  }

  // --- Return Workflows ---
  async listReturnWorkflows(organizationId: string): Promise<ReturnWorkflowEntity[]> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const rows = await prisma.returnWorkflow.findMany({
        where: { organizationId, deletedAt: null },
        orderBy: { entityKind: 'asc' },
      })
      if (rows.length > 0) {
        return rows.map(mapPrismaReturnWorkflow)
      }
      return createDefaultReturnWorkflows(organizationId)
    }

    const db = readDb()
    const existing = (db.returnWorkflows || []).filter(
      (w) => w.organizationId === organizationId && !w.deletedAt
    )
    return existing.length > 0 ? existing : createDefaultReturnWorkflows(organizationId)
  }

  async findReturnWorkflowByKind(
    organizationId: string,
    entityKind: 'customer' | 'supplier'
  ): Promise<ReturnWorkflowEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.returnWorkflow.findFirst({
        where: { organizationId, entityKind, deletedAt: null },
      })
      if (row) return mapPrismaReturnWorkflow(row)
      return createDefaultReturnWorkflows(organizationId).find((w) => w.entityKind === entityKind)!
    }

    const db = readDb()
    const existing = (db.returnWorkflows || []).find(
      (w) => w.organizationId === organizationId && w.entityKind === entityKind && !w.deletedAt
    )
    return (
      existing ||
      createDefaultReturnWorkflows(organizationId).find((w) => w.entityKind === entityKind)!
    )
  }

  async findReturnWorkflowByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<ReturnWorkflowEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.returnWorkflow.findFirst({
        where: { organizationId, externalSource: src, externalId: extId, deletedAt: null },
      })
      return row ? mapPrismaReturnWorkflow(row) : undefined
    }

    const db = readDb()
    return (db.returnWorkflows || []).find(
      (w) =>
        w.organizationId === organizationId &&
        !w.deletedAt &&
        w.externalSource === src &&
        w.externalId === extId
    )
  }

  async upsertReturnWorkflow(
    organizationId: string,
    input: {
      entityKind: 'customer' | 'supplier'
      initialStatus: string
      preventDeleteAfterSettlement: boolean
      updatedBy: string
      steps: ReturnWorkflowStepRuleEntity[]
      externalId?: string | null
      externalSource?: string | null
      externalSyncedAt?: string | null
    }
  ): Promise<ReturnWorkflowEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const saved = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const record = await tx.returnWorkflow.upsert({
          where: {
            organizationId_entityKind: {
              organizationId,
              entityKind: input.entityKind,
            },
          },
          update: {
            initialStatus: input.initialStatus,
            preventDeleteAfterSettlement: input.preventDeleteAfterSettlement,
            updatedBy: input.updatedBy,
            steps: input.steps as unknown as Prisma.InputJsonValue,
            deletedAt: null,
            ...(input.externalId !== undefined ? { externalId: input.externalId } : {}),
            ...(input.externalSource !== undefined ? { externalSource: input.externalSource } : {}),
            ...(input.externalSyncedAt !== undefined
              ? { externalSyncedAt: input.externalSyncedAt ? new Date(input.externalSyncedAt) : null }
              : {}),
          },
          create: {
            organizationId,
            entityKind: input.entityKind,
            initialStatus: input.initialStatus,
            preventDeleteAfterSettlement: input.preventDeleteAfterSettlement,
            updatedBy: input.updatedBy,
            steps: input.steps as unknown as Prisma.InputJsonValue,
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
                entityType: 'return_workflow',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'return_workflow',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'bidirectional',
            },
          })
        }

        return record
      })

      return mapPrismaReturnWorkflow(saved)
    }

    const db = readDb()
    const list = db.returnWorkflows || []
    const idx = list.findIndex(
      (w) => w.organizationId === organizationId && w.entityKind === input.entityKind
    )
    const now = new Date().toISOString()
    if (idx >= 0) {
      const updated: ReturnWorkflowEntity = {
        ...list[idx],
        initialStatus: input.initialStatus,
        preventDeleteAfterSettlement: input.preventDeleteAfterSettlement,
        updatedBy: input.updatedBy,
        steps: input.steps,
        ...(input.externalId !== undefined ? { externalId: input.externalId } : {}),
        ...(input.externalSource !== undefined ? { externalSource: input.externalSource } : {}),
        ...(input.externalSyncedAt !== undefined ? { externalSyncedAt: input.externalSyncedAt } : {}),
        updatedAt: now,
        deletedAt: null,
      }
      list[idx] = updated
      db.returnWorkflows = list
      persistDb(db)
      return updated
    }

    const created: ReturnWorkflowEntity = {
      id: crypto.randomUUID(),
      organizationId,
      entityKind: input.entityKind,
      initialStatus: input.initialStatus,
      preventDeleteAfterSettlement: input.preventDeleteAfterSettlement,
      updatedBy: input.updatedBy,
      steps: input.steps,
      externalId: input.externalId ?? null,
      externalSource: input.externalSource ?? null,
      externalSyncedAt: input.externalSyncedAt ?? null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.returnWorkflows = [created, ...list]
    persistDb(db)
    return created
  }
}
