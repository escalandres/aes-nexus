import crypto from 'node:crypto'
import type { Opportunity, Prisma } from '@prisma/client'
import { getPrismaClientReady } from '../db/prisma.ts'
import {
  paginateArray,
  persistDb,
  readDb,
  type OpportunityEntity,
  type OpportunityStage,
} from '../db/storage.ts'
import type { PaginationQuery } from '../types/common.ts'

const SORT_FIELD_MAP: Record<string, keyof Prisma.OpportunityOrderByWithRelationInput> = {
  title: 'title',
  company: 'company',
  ownerName: 'ownerName',
  stage: 'stage',
  value: 'value',
  probability: 'probability',
  expectedCloseDate: 'expectedCloseDate',
  externalId: 'externalId',
  external_id: 'externalId',
  externalSource: 'externalSource',
  externalSyncedAt: 'externalSyncedAt',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

function mapPrismaOpportunity(row: Opportunity): OpportunityEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    title: row.title,
    clientId: row.clientId,
    company: row.company,
    ownerName: row.ownerName,
    stage: (row.stage as OpportunityStage) || 'Prospecto',
    value: Number(row.value),
    currency: row.currency,
    probability: row.probability,
    expectedCloseDate: row.expectedCloseDate ? row.expectedCloseDate.toISOString().slice(0, 10) : null,
    notes: row.notes,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

export class OpportunityRepository {
  async list(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: { stage?: string; clientId?: string }
  ) {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.OpportunityWhereInput = {
        organizationId,
        ...(filters?.stage ? { stage: filters.stage } : {}),
        ...(filters?.clientId ? { clientId: filters.clientId } : {}),
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(search
          ? {
              OR: [
                { title: { contains: search, mode: 'insensitive' } },
                { company: { contains: search, mode: 'insensitive' } },
                { ownerName: { contains: search, mode: 'insensitive' } },
                { stage: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.opportunity.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = SORT_FIELD_MAP[query.sortBy] || 'updatedAt'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = await prisma.opportunity.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaOpportunity),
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
    const rows = (db.opportunities || []).filter(
      (o) =>
        o.organizationId === organizationId &&
        (!filters?.stage || o.stage === filters.stage) &&
        (!filters?.clientId || o.clientId === filters.clientId)
    )
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['title', 'company', 'ownerName', 'stage', 'externalId']
    )
  }

  async findById(organizationId: string, id: string): Promise<OpportunityEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.opportunity.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaOpportunity(row) : undefined
    }

    const db = readDb()
    return (db.opportunities || []).find(
      (o) => o.organizationId === organizationId && o.id === id && !o.deletedAt
    )
  }

  async findByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<OpportunityEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.opportunity.findFirst({
        where: {
          organizationId,
          externalSource: src,
          externalId: extId,
          deletedAt: null,
        },
      })
      return row ? mapPrismaOpportunity(row) : undefined
    }

    const db = readDb()
    return (db.opportunities || []).find(
      (o) =>
        o.organizationId === organizationId &&
        !o.deletedAt &&
        o.externalSource === src &&
        o.externalId === extId
    )
  }

  async create(
    organizationId: string,
    input: Omit<OpportunityEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<OpportunityEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const record = await tx.opportunity.create({
          data: {
            organizationId,
            title: input.title,
            clientId: input.clientId,
            company: input.company,
            ownerName: input.ownerName,
            stage: input.stage,
            value: input.value,
            currency: input.currency,
            probability: input.probability,
            expectedCloseDate: input.expectedCloseDate ? new Date(input.expectedCloseDate) : null,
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
                entityType: 'opportunity',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'opportunity',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return record
      })

      return mapPrismaOpportunity(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const entity: OpportunityEntity = {
      ...input,
      id: crypto.randomUUID(),
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.opportunities = [entity, ...(db.opportunities || [])]
    persistDb(db)
    return entity
  }

  async update(
    organizationId: string,
    id: string,
    patch: Partial<OpportunityEntity>
  ): Promise<OpportunityEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.opportunity.findFirst({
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
        const record = await tx.opportunity.update({
          where: { id },
          data: {
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.clientId !== undefined ? { clientId: patch.clientId } : {}),
            ...(patch.company !== undefined ? { company: patch.company } : {}),
            ...(patch.ownerName !== undefined ? { ownerName: patch.ownerName } : {}),
            ...(patch.stage !== undefined ? { stage: patch.stage } : {}),
            ...(patch.value !== undefined ? { value: patch.value } : {}),
            ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
            ...(patch.probability !== undefined ? { probability: patch.probability } : {}),
            ...(patch.expectedCloseDate !== undefined
              ? {
                  expectedCloseDate: patch.expectedCloseDate
                    ? new Date(patch.expectedCloseDate)
                    : null,
                }
              : {}),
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
                entityType: 'opportunity',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'opportunity',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'bidirectional',
            },
          })
        }

        return record
      })

      return mapPrismaOpportunity(updated)
    }

    const db = readDb()
    const list = db.opportunities || []
    const idx = list.findIndex((o) => o.organizationId === organizationId && o.id === id && !o.deletedAt)
    if (idx < 0) return undefined
    const updated: OpportunityEntity = {
      ...list[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    list[idx] = updated
    db.opportunities = list
    persistDb(db)
    return updated
  }

  async softDelete(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.opportunity.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date() },
      })
      return res.count > 0
    }

    const db = readDb()
    const list = db.opportunities || []
    const idx = list.findIndex((o) => o.organizationId === organizationId && o.id === id && !o.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now }
    db.opportunities = list
    persistDb(db)
    return true
  }
}
