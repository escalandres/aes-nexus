import crypto from 'node:crypto'
import type { CrmActivity, Prisma } from '@prisma/client'
import { getPrismaClientReady } from '../db/prisma.ts'
import { paginateArray, persistDb, readDb, type CrmActivityEntity } from '../db/storage.ts'
import type { PaginationQuery } from '../types/common.ts'

const SORT_FIELD_MAP: Record<string, keyof Prisma.CrmActivityOrderByWithRelationInput> = {
  title: 'title',
  relatedEntity: 'relatedEntity',
  assignee: 'assignee',
  dueDate: 'dueDate',
  status: 'status',
  externalId: 'externalId',
  external_id: 'externalId',
  externalSource: 'externalSource',
  externalSyncedAt: 'externalSyncedAt',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

function mapPrismaActivity(row: CrmActivity): CrmActivityEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    title: row.title,
    relatedEntity: row.relatedEntity,
    clientId: row.clientId,
    opportunityId: row.opportunityId,
    assignee: row.assignee,
    dueDate: row.dueDate.toISOString(),
    status: (row.status as CrmActivityEntity['status']) || 'Pendiente',
    icon: row.icon,
    tone: row.tone,
    notes: row.notes,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

export class ActivityRepository {
  async list(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { status?: string; clientId?: string; opportunityId?: string }
  ) {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.CrmActivityWhereInput = {
        organizationId,
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.clientId ? { clientId: filters.clientId } : {}),
        ...(filters?.opportunityId ? { opportunityId: filters.opportunityId } : {}),
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(search
          ? {
              OR: [
                { title: { contains: search, mode: 'insensitive' } },
                { relatedEntity: { contains: search, mode: 'insensitive' } },
                { assignee: { contains: search, mode: 'insensitive' } },
                { status: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.crmActivity.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = SORT_FIELD_MAP[query.sortBy] || 'dueDate'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = await prisma.crmActivity.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaActivity),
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
    const rows = (db.crmActivities || []).filter(
      (a) =>
        a.organizationId === organizationId &&
        (!filters?.status || a.status === filters.status) &&
        (!filters?.clientId || a.clientId === filters.clientId) &&
        (!filters?.opportunityId || a.opportunityId === filters.opportunityId)
    )
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['title', 'relatedEntity', 'assignee', 'status', 'externalId']
    )
  }

  async findById(organizationId: string, id: string): Promise<CrmActivityEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.crmActivity.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaActivity(row) : undefined
    }

    const db = readDb()
    return (db.crmActivities || []).find(
      (a) => a.organizationId === organizationId && a.id === id && !a.deletedAt
    )
  }

  async findByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<CrmActivityEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.crmActivity.findFirst({
        where: {
          organizationId,
          externalSource: src,
          externalId: extId,
          deletedAt: null,
        },
      })
      return row ? mapPrismaActivity(row) : undefined
    }

    const db = readDb()
    return (db.crmActivities || []).find(
      (a) =>
        a.organizationId === organizationId &&
        !a.deletedAt &&
        a.externalSource === src &&
        a.externalId === extId
    )
  }

  async create(
    organizationId: string,
    input: Omit<CrmActivityEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<CrmActivityEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const record = await tx.crmActivity.create({
          data: {
            organizationId,
            title: input.title,
            relatedEntity: input.relatedEntity,
            clientId: input.clientId,
            opportunityId: input.opportunityId,
            assignee: input.assignee,
            dueDate: new Date(input.dueDate),
            status: input.status,
            icon: input.icon,
            tone: input.tone,
            notes: input.notes,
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
                entityType: 'activity',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'activity',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return record
      })

      return mapPrismaActivity(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const entity: CrmActivityEntity = {
      ...input,
      id: crypto.randomUUID(),
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.crmActivities = [entity, ...(db.crmActivities || [])]
    persistDb(db)
    return entity
  }

  async update(
    organizationId: string,
    id: string,
    patch: Partial<CrmActivityEntity>
  ): Promise<CrmActivityEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.crmActivity.findFirst({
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
        const record = await tx.crmActivity.update({
          where: { id },
          data: {
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.relatedEntity !== undefined ? { relatedEntity: patch.relatedEntity } : {}),
            ...(patch.clientId !== undefined ? { clientId: patch.clientId } : {}),
            ...(patch.opportunityId !== undefined ? { opportunityId: patch.opportunityId } : {}),
            ...(patch.assignee !== undefined ? { assignee: patch.assignee } : {}),
            ...(patch.dueDate !== undefined ? { dueDate: new Date(patch.dueDate) } : {}),
            ...(patch.status !== undefined ? { status: patch.status } : {}),
            ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
            ...(patch.tone !== undefined ? { tone: patch.tone } : {}),
            ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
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
                entityType: 'activity',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'activity',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'bidirectional',
            },
          })
        }

        return record
      })

      return mapPrismaActivity(updated)
    }

    const db = readDb()
    const list = db.crmActivities || []
    const idx = list.findIndex((a) => a.organizationId === organizationId && a.id === id && !a.deletedAt)
    if (idx < 0) return undefined
    const updated: CrmActivityEntity = {
      ...list[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    list[idx] = updated
    db.crmActivities = list
    persistDb(db)
    return updated
  }

  async softDelete(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.crmActivity.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }

    const db = readDb()
    const list = db.crmActivities || []
    const idx = list.findIndex((a) => a.organizationId === organizationId && a.id === id && !a.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now }
    db.crmActivities = list
    persistDb(db)
    return true
  }
}
