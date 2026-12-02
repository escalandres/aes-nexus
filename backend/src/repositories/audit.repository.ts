import crypto from 'node:crypto'
import type { QueryResultRow } from 'pg'
import {
  isPostgresEnabled,
  queryPg,
  toIsoString,
  toNullableIsoString,
} from '../db/postgres.ts'
import { paginateArray, persistDb, readDb } from '../db/storage.ts'
import type { AuditLogRecord, PaginationMeta, PaginationQuery } from '../types/common.ts'

interface AuditRow extends QueryResultRow {
  id: string
  organization_id: string
  category: AuditLogRecord['category']
  operation: AuditLogRecord['operation']
  actor_name: string
  entity_type: string
  entity_id: string | null
  summary: string
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
}

const AUDIT_COLUMNS = `
  id, organization_id, category, operation, actor_name, entity_type, entity_id,
  summary, external_id, external_source, external_synced_at, created_at
`

const AUDIT_SORT_MAP: Record<string, string> = {
  category: 'category',
  operation: 'operation',
  actorName: 'actor_name',
  entityType: 'entity_type',
  externalId: 'external_id',
  timestampIso: 'created_at',
  updatedAt: 'created_at',
  createdAt: 'created_at',
}

function mapAuditRow(row: AuditRow): AuditLogRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    category: row.category,
    operation: row.operation,
    actorName: row.actor_name,
    entityType: row.entity_type,
    entityId: row.entity_id,
    summary: row.summary,
    externalId: row.external_id,
    externalSource: row.external_source,
    externalSyncedAt: toNullableIsoString(row.external_synced_at),
    timestampIso: toIsoString(row.created_at),
  }
}

export interface AuditListFilters {
  category?: string
  operation?: string
  entityType?: string
}

export class AuditRepository {
  async append(entry: Omit<AuditLogRecord, 'id' | 'timestampIso'>): Promise<AuditLogRecord> {
    if (isPostgresEnabled()) {
      const id = crypto.randomUUID()
      const res = await queryPg<AuditRow>(
        `
          INSERT INTO audit_logs (
            id, organization_id, category, operation, actor_name, entity_type, entity_id,
            summary, external_id, external_source, external_synced_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
          RETURNING ${AUDIT_COLUMNS}
        `,
        [
          id,
          entry.organizationId,
          entry.category,
          entry.operation,
          entry.actorName,
          entry.entityType,
          entry.entityId,
          entry.summary,
          entry.externalId ?? null,
          entry.externalSource ?? null,
          entry.externalSyncedAt ?? null,
        ]
      )
      return mapAuditRow(res.rows[0])
    }

    const db = readDb()
    const record: AuditLogRecord = {
      ...entry,
      id: `aud_${crypto.randomUUID()}`,
      timestampIso: new Date().toISOString(),
    }
    db.auditLogs.unshift(record)
    if (db.auditLogs.length > 1000) {
      db.auditLogs = db.auditLogs.slice(0, 1000)
    }
    persistDb(db)
    return record
  }

  async findById(organizationId: string, id: string): Promise<AuditLogRecord | undefined> {
    if (isPostgresEnabled()) {
      const res = await queryPg<AuditRow>(
        `SELECT ${AUDIT_COLUMNS} FROM audit_logs WHERE organization_id = $1 AND id = $2 LIMIT 1`,
        [organizationId, id]
      )
      return res.rows[0] ? mapAuditRow(res.rows[0]) : undefined
    }

    const db = readDb()
    return db.auditLogs.find((a) => a.organizationId === organizationId && a.id === id)
  }

  async list(
    organizationId: string,
    query: PaginationQuery,
    requestId: string,
    filters?: AuditListFilters
  ): Promise<{ data: AuditLogRecord[]; meta: PaginationMeta }> {
    if (isPostgresEnabled()) {
      const params: unknown[] = [organizationId]
      const whereClauses: string[] = ['organization_id = $1']

      if (filters?.category) {
        params.push(filters.category)
        whereClauses.push(`category = $${params.length}`)
      }
      if (filters?.operation) {
        params.push(filters.operation)
        whereClauses.push(`operation = $${params.length}`)
      }
      if (filters?.entityType) {
        params.push(filters.entityType)
        whereClauses.push(`LOWER(entity_type) = LOWER($${params.length})`)
      }
      if (query.externalSource) {
        params.push(query.externalSource.trim().toLowerCase())
        whereClauses.push(`external_source = $${params.length}`)
      }
      if (query.externalId) {
        params.push(query.externalId.trim())
        whereClauses.push(`external_id = $${params.length}`)
      }
      if (query.search.trim()) {
        params.push(`%${query.search.trim()}%`)
        const pIdx = params.length
        whereClauses.push(
          `(COALESCE(actor_name,'') ILIKE $${pIdx} OR COALESCE(entity_type,'') ILIKE $${pIdx} OR COALESCE(summary,'') ILIKE $${pIdx} OR COALESCE(entity_id::text,'') ILIKE $${pIdx} OR COALESCE(external_id,'') ILIKE $${pIdx})`
        )
      }

      const whereSql = whereClauses.join(' AND ')
      const countRes = await queryPg<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM audit_logs WHERE ${whereSql}`,
        params
      )
      const totalItems = countRes.rows[0]?.total ?? 0
      const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize))
      const safePage = Math.min(Math.max(1, query.page), totalPages)
      const offset = (safePage - 1) * query.pageSize

      const sortCol = AUDIT_SORT_MAP[query.sortBy] || 'created_at'
      const sortDir = query.sortDir === 'asc' ? 'ASC' : 'DESC'
      const dataParams = [...params, query.pageSize, offset]

      const dataRes = await queryPg<AuditRow>(
        `
          SELECT ${AUDIT_COLUMNS}
          FROM audit_logs
          WHERE ${whereSql}
          ORDER BY ${sortCol} ${sortDir} NULLS LAST, id DESC
          LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
        `,
        dataParams
      )

      return {
        data: dataRes.rows.map(mapAuditRow),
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
    const rows = db.auditLogs.filter(
      (a) =>
        a.organizationId === organizationId &&
        (!filters?.category || a.category === filters.category) &&
        (!filters?.operation || a.operation === filters.operation) &&
        (!filters?.entityType || a.entityType.toLowerCase() === filters.entityType.toLowerCase())
    )
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      { ...query, sortBy: query.sortBy === 'updatedAt' ? 'timestampIso' : query.sortBy },
      requestId,
      ['actorName', 'entityType', 'summary', 'entityId', 'externalId']
    ) as unknown as { data: AuditLogRecord[]; meta: PaginationMeta }
  }
}
