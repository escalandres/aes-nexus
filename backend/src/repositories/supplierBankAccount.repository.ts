import crypto from 'node:crypto'
import type { Prisma, SupplierBankAccount } from '@prisma/client'
import { getPrismaClientReady } from '../db/prisma.ts'
import {
  paginateArray,
  persistDb,
  readDb,
  type SupplierBankAccountEntity,
} from '../db/storage.ts'
import type { PaginationQuery } from '../types/common.ts'

const SORT_FIELD_MAP: Record<string, keyof Prisma.SupplierBankAccountOrderByWithRelationInput> = {
  alias: 'alias',
  bankName: 'bankName',
  currency: 'currency',
  isDefault: 'isDefault',
  externalId: 'externalId',
  external_id: 'externalId',
  externalSource: 'externalSource',
  externalSyncedAt: 'externalSyncedAt',
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
}

function mapPrismaBankAccount(row: SupplierBankAccount): SupplierBankAccountEntity {
  return {
    id: row.id,
    organizationId: row.organizationId,
    supplierId: row.supplierId,
    alias: row.alias,
    bankName: row.bankName,
    clabe: row.clabe,
    accountNumber: row.accountNumber,
    currency: row.currency,
    defaultReference: row.defaultReference,
    isDefault: row.isDefault,
    bankPackValues:
      row.bankPackValues && typeof row.bankPackValues === 'object' && !Array.isArray(row.bankPackValues)
        ? (row.bankPackValues as Record<string, unknown>)
        : null,
    externalId: row.externalId,
    externalSource: row.externalSource,
    externalSyncedAt: row.externalSyncedAt ? row.externalSyncedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  }
}

export class SupplierBankAccountRepository {
  async list(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    supplierId?: string
  ) {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const search = query.search.trim()
      const where: Prisma.SupplierBankAccountWhereInput = {
        organizationId,
        ...(supplierId ? { supplierId } : {}),
        ...(query.includeDeleted ? {} : { deletedAt: null }),
        ...(query.externalSource ? { externalSource: query.externalSource.trim().toLowerCase() } : {}),
        ...(query.externalId ? { externalId: query.externalId.trim() } : {}),
        ...(search
          ? {
              OR: [
                { alias: { contains: search, mode: 'insensitive' } },
                { bankName: { contains: search, mode: 'insensitive' } },
                { clabe: { contains: search, mode: 'insensitive' } },
                { accountNumber: { contains: search, mode: 'insensitive' } },
                { externalId: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }

      const totalItems = await prisma.supplierBankAccount.count({ where })
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const skip = (safePage - 1) * query.pageSize
      const sortField = SORT_FIELD_MAP[query.sortBy] || 'isDefault'
      const sortDir: Prisma.SortOrder = query.sortDir === 'asc' ? 'asc' : 'desc'

      const rows = await prisma.supplierBankAccount.findMany({
        where,
        orderBy: [{ [sortField]: sortDir }, { updatedAt: 'desc' }, { id: 'desc' }],
        skip,
        take: query.pageSize,
      })

      return {
        data: rows.map(mapPrismaBankAccount),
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
    const rows = (db.supplierBankAccounts || []).filter(
      (b) => b.organizationId === organizationId && (!supplierId || b.supplierId === supplierId)
    )
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['alias', 'bankName', 'clabe', 'accountNumber', 'externalId']
    )
  }

  async findById(organizationId: string, id: string): Promise<SupplierBankAccountEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.supplierBankAccount.findFirst({
        where: { id, organizationId, deletedAt: null },
      })
      return row ? mapPrismaBankAccount(row) : undefined
    }

    const db = readDb()
    return (db.supplierBankAccounts || []).find(
      (b) => b.organizationId === organizationId && b.id === id && !b.deletedAt
    )
  }

  async findByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<SupplierBankAccountEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const row = await prisma.supplierBankAccount.findFirst({
        where: {
          organizationId,
          externalSource: src,
          externalId: extId,
          deletedAt: null,
        },
      })
      return row ? mapPrismaBankAccount(row) : undefined
    }

    const db = readDb()
    return (db.supplierBankAccounts || []).find(
      (b) =>
        b.organizationId === organizationId &&
        !b.deletedAt &&
        b.externalSource === src &&
        b.externalId === extId
    )
  }

  async create(
    organizationId: string,
    input: Omit<SupplierBankAccountEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<SupplierBankAccountEntity> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const created = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        if (input.isDefault) {
          await tx.supplierBankAccount.updateMany({
            where: { organizationId, supplierId: input.supplierId, deletedAt: null, isDefault: true },
            data: { isDefault: false },
          })
        }

        const record = await tx.supplierBankAccount.create({
          data: {
            organizationId,
            supplierId: input.supplierId,
            alias: input.alias,
            bankName: input.bankName,
            clabe: input.clabe,
            accountNumber: input.accountNumber,
            currency: input.currency,
            defaultReference: input.defaultReference,
            isDefault: input.isDefault,
            bankPackValues: input.bankPackValues
              ? (input.bankPackValues as Prisma.InputJsonValue)
              : undefined,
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
                entityType: 'supplier_bank_account',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'supplier_bank_account',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'inbound',
            },
          })
        }

        return record
      })

      return mapPrismaBankAccount(created)
    }

    const db = readDb()
    const now = new Date().toISOString()
    const list = db.supplierBankAccounts || []
    if (input.isDefault) {
      for (let i = 0; i < list.length; i += 1) {
        if (list[i].organizationId === organizationId && list[i].supplierId === input.supplierId && !list[i].deletedAt) {
          list[i] = { ...list[i], isDefault: false }
        }
      }
    }
    const entity: SupplierBankAccountEntity = {
      ...input,
      id: crypto.randomUUID(),
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.supplierBankAccounts = [entity, ...list]
    persistDb(db)
    return entity
  }

  async update(
    organizationId: string,
    id: string,
    patch: Partial<SupplierBankAccountEntity>
  ): Promise<SupplierBankAccountEntity | undefined> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const existing = await prisma.supplierBankAccount.findFirst({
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
        if (patch.isDefault === true) {
          await tx.supplierBankAccount.updateMany({
            where: {
              organizationId,
              supplierId: existing.supplierId,
              deletedAt: null,
              isDefault: true,
              id: { not: id },
            },
            data: { isDefault: false },
          })
        }

        const record = await tx.supplierBankAccount.update({
          where: { id },
          data: {
            ...(patch.alias !== undefined ? { alias: patch.alias } : {}),
            ...(patch.bankName !== undefined ? { bankName: patch.bankName } : {}),
            ...(patch.clabe !== undefined ? { clabe: patch.clabe } : {}),
            ...(patch.accountNumber !== undefined ? { accountNumber: patch.accountNumber } : {}),
            ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
            ...(patch.defaultReference !== undefined ? { defaultReference: patch.defaultReference } : {}),
            ...(patch.isDefault !== undefined ? { isDefault: patch.isDefault } : {}),
            ...(patch.bankPackValues !== undefined
              ? {
                  bankPackValues: patch.bankPackValues
                    ? (patch.bankPackValues as Prisma.InputJsonValue)
                    : undefined,
                }
              : {}),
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
                entityType: 'supplier_bank_account',
                entityId: record.id,
                externalSystem: record.externalSource,
              },
            },
            update: { externalId: record.externalId, lastSyncedAt: new Date() },
            create: {
              organizationId,
              entityType: 'supplier_bank_account',
              entityId: record.id,
              externalSystem: record.externalSource,
              externalId: record.externalId,
              syncDirection: 'bidirectional',
            },
          })
        }

        return record
      })

      return mapPrismaBankAccount(updated)
    }

    const db = readDb()
    const list = db.supplierBankAccounts || []
    const idx = list.findIndex((b) => b.organizationId === organizationId && b.id === id && !b.deletedAt)
    if (idx < 0) return undefined
    if (patch.isDefault === true) {
      const targetSupplierId = list[idx].supplierId
      for (let i = 0; i < list.length; i += 1) {
        if (list[i].organizationId === organizationId && list[i].supplierId === targetSupplierId && list[i].id !== id) {
          list[i] = { ...list[i], isDefault: false }
        }
      }
    }
    const updated: SupplierBankAccountEntity = {
      ...list[idx],
      ...patch,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    list[idx] = updated
    db.supplierBankAccounts = list
    persistDb(db)
    return updated
  }

  async softDelete(organizationId: string, id: string): Promise<boolean> {
    const prisma = await getPrismaClientReady()
    if (prisma) {
      const res = await prisma.supplierBankAccount.updateMany({
        where: { id, organizationId, deletedAt: null },
        data: { deletedAt: new Date(), isDefault: false },
      })
      return res.count > 0
    }

    const db = readDb()
    const list = db.supplierBankAccounts || []
    const idx = list.findIndex((b) => b.organizationId === organizationId && b.id === id && !b.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now, isDefault: false }
    db.supplierBankAccounts = list
    persistDb(db)
    return true
  }
}
