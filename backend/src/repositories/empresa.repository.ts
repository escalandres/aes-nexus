import crypto from 'node:crypto'
import type { PoolClient, QueryResultRow } from 'pg'
import {
  executePaginatedPgQuery,
  hasSubsidiaryParentColumn,
  isPostgresEnabled,
  queryPg,
  toIsoString,
  toNullableIsoString,
  withPgTransaction,
} from '../db/postgres.ts'
import { paginateArray, persistDb, readDb, type SubsidiaryEntity } from '../db/storage.ts'
import type { PaginationQuery } from '../types/common.ts'

interface SubsidiaryRow extends QueryResultRow {
  id: string
  organization_id: string
  code: string
  legal_name: string
  trade_name: string
  tax_id: string
  country: string
  currency: string
  status: string
  is_headquarters: boolean
  parent_subsidiary_id?: string | null
  linked_department_ids: string[] | null
  linked_location_ids: string[] | null
  external_id: string | null
  external_source: string | null
  external_synced_at: Date | string | null
  created_at: Date | string
  updated_at: Date | string
  deleted_at: Date | string | null
}

const SORT_COLUMN_MAP: Record<string, string> = {
  code: 'code',
  legalName: 'legal_name',
  tradeName: 'trade_name',
  taxId: 'tax_id',
  country: 'country',
  currency: 'currency',
  status: 'status',
  externalId: 'external_id',
  external_id: 'external_id',
  externalSource: 'external_source',
  externalSyncedAt: 'external_synced_at',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
}

const SUB_BASE_COLUMNS = `
  id, organization_id, code, legal_name, trade_name, tax_id, country, currency,
  status, is_headquarters, linked_department_ids, linked_location_ids,
  external_id, external_source, external_synced_at, created_at, updated_at, deleted_at
`

const SUB_WITH_PARENT_COLUMNS = `
  id, organization_id, code, legal_name, trade_name, tax_id, country, currency,
  status, is_headquarters, parent_subsidiary_id, linked_department_ids, linked_location_ids,
  external_id, external_source, external_synced_at, created_at, updated_at, deleted_at
`

function mapPgSubsidiary(
  row: SubsidiaryRow,
  fallbackParentMap?: Record<string, string | null>
): SubsidiaryEntity {
  const isHq = Boolean(row.is_headquarters)
  const rawParent =
    row.parent_subsidiary_id !== undefined
      ? row.parent_subsidiary_id
      : fallbackParentMap?.[row.id] ?? null
  return {
    id: row.id,
    organizationId: row.organization_id,
    code: row.code,
    legalName: row.legal_name,
    tradeName: row.trade_name,
    taxId: row.tax_id,
    country: row.country,
    currency: row.currency,
    status: row.status === 'Inactiva' ? 'Inactiva' : 'Activa',
    isHeadquarters: isHq,
    parentSubsidiaryId: isHq ? null : rawParent || null,
    linkedDepartmentIds: Array.isArray(row.linked_department_ids) ? row.linked_department_ids : [],
    linkedLocationIds: Array.isArray(row.linked_location_ids) ? row.linked_location_ids : [],
    externalId: row.external_id,
    externalSource: row.external_source,
    externalSyncedAt: toNullableIsoString(row.external_synced_at),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
    deletedAt: toNullableIsoString(row.deleted_at),
  }
}

async function readFallbackParentMap(organizationId: string): Promise<Record<string, string | null>> {
  try {
    const res = await queryPg<{ map: Record<string, string | null> | null }>(
      `
        SELECT organization_settings->'subsidiaryParentMap' AS map
        FROM cfg_workspace_settings
        WHERE organization_id = $1 AND deleted_at IS NULL
        LIMIT 1
      `,
      [organizationId]
    )
    const raw = res.rows[0]?.map
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return raw
    }
  } catch {
    // fallback silencioso si cfg_workspace_settings no existe aún
  }
  return {}
}

async function writeFallbackParentEntry(
  client: PoolClient,
  organizationId: string,
  subsidiaryId: string,
  parentSubsidiaryId: string | null | undefined
): Promise<void> {
  const currentRes = await client.query<{ map: Record<string, string | null> | null }>(
    `
      SELECT organization_settings->'subsidiaryParentMap' AS map
      FROM cfg_workspace_settings
      WHERE organization_id = $1 AND deleted_at IS NULL
      LIMIT 1
    `,
    [organizationId]
  )
  if (currentRes.rowCount === 0) return

  const nextMap: Record<string, string | null> = {
    ...((currentRes.rows[0]?.map && typeof currentRes.rows[0].map === 'object'
      ? currentRes.rows[0].map
      : {}) as Record<string, string | null>),
  }
  if (parentSubsidiaryId === undefined) return
  if (parentSubsidiaryId === null) {
    delete nextMap[subsidiaryId]
  } else {
    nextMap[subsidiaryId] = parentSubsidiaryId
  }

  await client.query(
    `
      UPDATE cfg_workspace_settings
      SET organization_settings = jsonb_set(
            COALESCE(organization_settings, '{}'::jsonb),
            '{subsidiaryParentMap}',
            $2::jsonb,
            TRUE
          ),
          updated_at = NOW()
      WHERE organization_id = $1 AND deleted_at IS NULL
    `,
    [organizationId, JSON.stringify(nextMap)]
  )
}

async function upsertSubsidiaryExternalMapping(
  client: PoolClient,
  organizationId: string,
  subsidiaryId: string,
  externalSource: string,
  externalId: string,
  syncDirection: 'inbound' | 'bidirectional'
): Promise<void> {
  await client.query(
    `
      INSERT INTO int_external_id_mappings (
        organization_id, entity_type, entity_id, external_system, external_id, sync_direction, last_synced_at
      )
      VALUES ($1, 'subsidiary', $2, $3, $4, $5, NOW())
      ON CONFLICT (organization_id, entity_type, entity_id, external_system)
      DO UPDATE SET
        external_id = EXCLUDED.external_id,
        sync_direction = EXCLUDED.sync_direction,
        last_synced_at = NOW(),
        updated_at = NOW()
    `,
    [organizationId, subsidiaryId, externalSource, externalId, syncDirection]
  )
}

export class EmpresaRepository {
  async list(organizationId: string, query: PaginationQuery, requestId: string) {
    if (isPostgresEnabled()) {
      const hasParentCol = await hasSubsidiaryParentColumn()
      const fallbackMap = hasParentCol ? undefined : await readFallbackParentMap(organizationId)
      return executePaginatedPgQuery<SubsidiaryRow, SubsidiaryEntity>(
        {
          table: 'admin_subsidiaries',
          organizationId,
          query,
          requestId,
          selectColumns: hasParentCol ? SUB_WITH_PARENT_COLUMNS : SUB_BASE_COLUMNS,
          searchColumns: ['code', 'legal_name', 'trade_name', 'tax_id', 'external_id'],
          sortColumnMap: SORT_COLUMN_MAP,
        },
        (row) => mapPgSubsidiary(row, fallbackMap)
      )
    }

    const db = readDb()
    const rows = (db.subsidiaries || []).filter((s) => s.organizationId === organizationId)
    return paginateArray(
      rows as unknown as Array<Record<string, unknown>>,
      query,
      requestId,
      ['code', 'legalName', 'tradeName', 'taxId', 'externalId']
    )
  }

  async listAllActive(organizationId: string): Promise<SubsidiaryEntity[]> {
    if (isPostgresEnabled()) {
      const hasParentCol = await hasSubsidiaryParentColumn()
      const fallbackMap = hasParentCol ? undefined : await readFallbackParentMap(organizationId)
      const res = await queryPg<SubsidiaryRow>(
        `
          SELECT ${hasParentCol ? SUB_WITH_PARENT_COLUMNS : SUB_BASE_COLUMNS}
          FROM admin_subsidiaries
          WHERE organization_id = $1 AND deleted_at IS NULL
          ORDER BY is_headquarters DESC, created_at ASC, id ASC
        `,
        [organizationId]
      )
      return res.rows.map((row) => mapPgSubsidiary(row, fallbackMap))
    }

    const db = readDb()
    return (db.subsidiaries || [])
      .filter((s) => s.organizationId === organizationId && !s.deletedAt)
      .sort((a, b) => Number(b.isHeadquarters) - Number(a.isHeadquarters) || a.createdAt.localeCompare(b.createdAt))
  }

  async findById(organizationId: string, id: string): Promise<SubsidiaryEntity | undefined> {
    if (isPostgresEnabled()) {
      const hasParentCol = await hasSubsidiaryParentColumn()
      const res = await queryPg<SubsidiaryRow>(
        `
          SELECT ${hasParentCol ? SUB_WITH_PARENT_COLUMNS : SUB_BASE_COLUMNS}
          FROM admin_subsidiaries
          WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL
          LIMIT 1
        `,
        [id, organizationId]
      )
      if (!res.rows[0]) return undefined
      const fallbackMap = hasParentCol ? undefined : await readFallbackParentMap(organizationId)
      return mapPgSubsidiary(res.rows[0], fallbackMap)
    }

    const db = readDb()
    return (db.subsidiaries || []).find(
      (s) => s.organizationId === organizationId && s.id === id && !s.deletedAt
    )
  }

  async findByCode(organizationId: string, code: string): Promise<SubsidiaryEntity | undefined> {
    const normCode = code.trim()
    if (isPostgresEnabled()) {
      const hasParentCol = await hasSubsidiaryParentColumn()
      const res = await queryPg<SubsidiaryRow>(
        `
          SELECT ${hasParentCol ? SUB_WITH_PARENT_COLUMNS : SUB_BASE_COLUMNS}
          FROM admin_subsidiaries
          WHERE organization_id = $1 AND LOWER(code) = LOWER($2) AND deleted_at IS NULL
          LIMIT 1
        `,
        [organizationId, normCode]
      )
      if (!res.rows[0]) return undefined
      const fallbackMap = hasParentCol ? undefined : await readFallbackParentMap(organizationId)
      return mapPgSubsidiary(res.rows[0], fallbackMap)
    }

    const db = readDb()
    return (db.subsidiaries || []).find(
      (s) =>
        s.organizationId === organizationId &&
        !s.deletedAt &&
        s.code.trim().toLowerCase() === normCode.toLowerCase()
    )
  }

  async countActive(organizationId: string): Promise<number> {
    if (isPostgresEnabled()) {
      const res = await queryPg<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM admin_subsidiaries WHERE organization_id = $1 AND deleted_at IS NULL`,
        [organizationId]
      )
      return res.rows[0]?.total ?? 0
    }

    const db = readDb()
    return (db.subsidiaries || []).filter(
      (s) => s.organizationId === organizationId && !s.deletedAt
    ).length
  }

  async countActiveChildren(organizationId: string, parentId: string): Promise<number> {
    const all = await this.listAllActive(organizationId)
    return all.filter((s) => (s.parentSubsidiaryId || null) === parentId).length
  }

  async findHeadquarters(organizationId: string): Promise<SubsidiaryEntity | undefined> {
    if (isPostgresEnabled()) {
      const hasParentCol = await hasSubsidiaryParentColumn()
      const res = await queryPg<SubsidiaryRow>(
        `
          SELECT ${hasParentCol ? SUB_WITH_PARENT_COLUMNS : SUB_BASE_COLUMNS}
          FROM admin_subsidiaries
          WHERE organization_id = $1 AND is_headquarters = TRUE AND deleted_at IS NULL
          ORDER BY created_at ASC, id ASC
        `,
        [organizationId]
      )
      if (res.rows.length === 0) return undefined
      const matrizRow = res.rows.find((r) => r.code.trim().toUpperCase() === 'MATRIZ') || res.rows[0]
      const fallbackMap = hasParentCol ? undefined : await readFallbackParentMap(organizationId)
      return mapPgSubsidiary(matrizRow, fallbackMap)
    }

    const db = readDb()
    const rows = (db.subsidiaries || [])
      .filter((s) => s.organizationId === organizationId && !s.deletedAt && s.isHeadquarters)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    if (rows.length === 0) return undefined
    return rows.find((r) => r.code.trim().toUpperCase() === 'MATRIZ') || rows[0]
  }

  async findFoundingSubsidiary(organizationId: string): Promise<SubsidiaryEntity | undefined> {
    if (isPostgresEnabled()) {
      const hasParentCol = await hasSubsidiaryParentColumn()
      const res = await queryPg<SubsidiaryRow>(
        `
          SELECT ${hasParentCol ? SUB_WITH_PARENT_COLUMNS : SUB_BASE_COLUMNS}
          FROM admin_subsidiaries
          WHERE organization_id = $1 AND deleted_at IS NULL
          ORDER BY created_at ASC, id ASC
          LIMIT 1
        `,
        [organizationId]
      )
      if (!res.rows[0]) return undefined
      const fallbackMap = hasParentCol ? undefined : await readFallbackParentMap(organizationId)
      return mapPgSubsidiary(res.rows[0], fallbackMap)
    }

    const db = readDb()
    const rows = (db.subsidiaries || [])
      .filter((s) => s.organizationId === organizationId && !s.deletedAt)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    return rows[0]
  }

  async findByExternal(
    organizationId: string,
    externalSource: string,
    externalId: string
  ): Promise<SubsidiaryEntity | undefined> {
    const src = externalSource.trim().toLowerCase()
    const extId = externalId.trim()
    if (isPostgresEnabled()) {
      const hasParentCol = await hasSubsidiaryParentColumn()
      const res = await queryPg<SubsidiaryRow>(
        `
          SELECT ${hasParentCol ? SUB_WITH_PARENT_COLUMNS : SUB_BASE_COLUMNS}
          FROM admin_subsidiaries
          WHERE organization_id = $1 AND external_source = $2 AND external_id = $3 AND deleted_at IS NULL
          LIMIT 1
        `,
        [organizationId, src, extId]
      )
      if (!res.rows[0]) return undefined
      const fallbackMap = hasParentCol ? undefined : await readFallbackParentMap(organizationId)
      return mapPgSubsidiary(res.rows[0], fallbackMap)
    }

    const db = readDb()
    return (db.subsidiaries || []).find(
      (s) =>
        s.organizationId === organizationId &&
        !s.deletedAt &&
        s.externalSource === src &&
        s.externalId === extId
    )
  }

  async create(
    organizationId: string,
    input: Omit<SubsidiaryEntity, 'id' | 'organizationId' | 'createdAt' | 'updatedAt' | 'deletedAt'>
  ): Promise<SubsidiaryEntity> {
    if (isPostgresEnabled()) {
      const hasParentCol = await hasSubsidiaryParentColumn()
      const resolvedParentId = input.isHeadquarters ? null : input.parentSubsidiaryId ?? null

      const created = await withPgTransaction(organizationId, async (client) => {
        const res = hasParentCol
          ? await client.query<SubsidiaryRow>(
              `
                INSERT INTO admin_subsidiaries (
                  organization_id, code, legal_name, trade_name, tax_id, country, currency,
                  status, is_headquarters, parent_subsidiary_id, linked_department_ids, linked_location_ids,
                  external_id, external_source, external_synced_at
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::uuid[], $12::uuid[], $13, $14, $15)
                RETURNING ${SUB_WITH_PARENT_COLUMNS}
              `,
              [
                organizationId,
                input.code,
                input.legalName,
                input.tradeName,
                input.taxId,
                input.country,
                input.currency,
                input.status,
                input.isHeadquarters,
                resolvedParentId,
                input.linkedDepartmentIds,
                input.linkedLocationIds,
                input.externalId ?? null,
                input.externalSource ?? null,
                input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
              ]
            )
          : await client.query<SubsidiaryRow>(
              `
                INSERT INTO admin_subsidiaries (
                  organization_id, code, legal_name, trade_name, tax_id, country, currency,
                  status, is_headquarters, linked_department_ids, linked_location_ids,
                  external_id, external_source, external_synced_at
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::uuid[], $11::uuid[], $12, $13, $14)
                RETURNING ${SUB_BASE_COLUMNS}
              `,
              [
                organizationId,
                input.code,
                input.legalName,
                input.tradeName,
                input.taxId,
                input.country,
                input.currency,
                input.status,
                input.isHeadquarters,
                input.linkedDepartmentIds,
                input.linkedLocationIds,
                input.externalId ?? null,
                input.externalSource ?? null,
                input.externalSyncedAt ? new Date(input.externalSyncedAt) : null,
              ]
            )

        const row = res.rows[0]
        if (!hasParentCol && resolvedParentId !== null) {
          await writeFallbackParentEntry(client, organizationId, row.id, resolvedParentId)
        }
        if (row.external_id && row.external_source) {
          await upsertSubsidiaryExternalMapping(
            client,
            organizationId,
            row.id,
            row.external_source,
            row.external_id,
            'inbound'
          )
        }
        return mapPgSubsidiary(row, resolvedParentId ? { [row.id]: resolvedParentId } : undefined)
      })

      return created
    }

    const db = readDb()
    const now = new Date().toISOString()
    const entity: SubsidiaryEntity = {
      ...input,
      parentSubsidiaryId: input.isHeadquarters ? null : input.parentSubsidiaryId ?? null,
      id: crypto.randomUUID(),
      organizationId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }
    db.subsidiaries = [entity, ...(db.subsidiaries || [])]
    persistDb(db)
    return entity
  }

  async update(
    organizationId: string,
    id: string,
    patch: Partial<SubsidiaryEntity>
  ): Promise<SubsidiaryEntity | undefined> {
    if (isPostgresEnabled()) {
      const existing = await this.findById(organizationId, id)
      if (!existing) return undefined

      const hasParentCol = await hasSubsidiaryParentColumn()
      const nextIsHq = patch.isHeadquarters !== undefined ? patch.isHeadquarters : existing.isHeadquarters
      const nextParentId = nextIsHq
        ? null
        : patch.parentSubsidiaryId !== undefined
        ? patch.parentSubsidiaryId
        : existing.parentSubsidiaryId ?? null

      const nextExternalId = patch.externalId !== undefined ? patch.externalId : existing.externalId
      const nextExternalSource =
        patch.externalSource !== undefined ? patch.externalSource : existing.externalSource
      const nextExternalSyncedAt =
        patch.externalSyncedAt !== undefined
          ? patch.externalSyncedAt
            ? new Date(patch.externalSyncedAt)
            : null
          : existing.externalSyncedAt
          ? new Date(existing.externalSyncedAt)
          : null

      const updated = await withPgTransaction(organizationId, async (client) => {
        const res = hasParentCol
          ? await client.query<SubsidiaryRow>(
              `
                UPDATE admin_subsidiaries
                SET
                  code = $3,
                  legal_name = $4,
                  trade_name = $5,
                  tax_id = $6,
                  country = $7,
                  currency = $8,
                  status = $9,
                  is_headquarters = $10,
                  parent_subsidiary_id = $11,
                  linked_department_ids = $12::uuid[],
                  linked_location_ids = $13::uuid[],
                  external_id = $14,
                  external_source = $15,
                  external_synced_at = $16,
                  updated_at = NOW()
                WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL
                RETURNING ${SUB_WITH_PARENT_COLUMNS}
              `,
              [
                id,
                organizationId,
                patch.code ?? existing.code,
                patch.legalName ?? existing.legalName,
                patch.tradeName ?? existing.tradeName,
                patch.taxId ?? existing.taxId,
                patch.country ?? existing.country,
                patch.currency ?? existing.currency,
                patch.status ?? existing.status,
                nextIsHq,
                nextParentId,
                patch.linkedDepartmentIds ?? existing.linkedDepartmentIds,
                patch.linkedLocationIds ?? existing.linkedLocationIds,
                nextExternalId ?? null,
                nextExternalSource ?? null,
                nextExternalSyncedAt,
              ]
            )
          : await client.query<SubsidiaryRow>(
              `
                UPDATE admin_subsidiaries
                SET
                  code = $3,
                  legal_name = $4,
                  trade_name = $5,
                  tax_id = $6,
                  country = $7,
                  currency = $8,
                  status = $9,
                  is_headquarters = $10,
                  linked_department_ids = $11::uuid[],
                  linked_location_ids = $12::uuid[],
                  external_id = $13,
                  external_source = $14,
                  external_synced_at = $15,
                  updated_at = NOW()
                WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL
                RETURNING ${SUB_BASE_COLUMNS}
              `,
              [
                id,
                organizationId,
                patch.code ?? existing.code,
                patch.legalName ?? existing.legalName,
                patch.tradeName ?? existing.tradeName,
                patch.taxId ?? existing.taxId,
                patch.country ?? existing.country,
                patch.currency ?? existing.currency,
                patch.status ?? existing.status,
                nextIsHq,
                patch.linkedDepartmentIds ?? existing.linkedDepartmentIds,
                patch.linkedLocationIds ?? existing.linkedLocationIds,
                nextExternalId ?? null,
                nextExternalSource ?? null,
                nextExternalSyncedAt,
              ]
            )

        const row = res.rows[0]
        if (!row) return undefined

        if (!hasParentCol && (patch.parentSubsidiaryId !== undefined || nextIsHq)) {
          await writeFallbackParentEntry(client, organizationId, id, nextParentId)
        }

        if (row.external_id && row.external_source) {
          await upsertSubsidiaryExternalMapping(
            client,
            organizationId,
            row.id,
            row.external_source,
            row.external_id,
            'bidirectional'
          )
        }
        return mapPgSubsidiary(row, nextParentId ? { [row.id]: nextParentId } : undefined)
      })

      return updated
    }

    const db = readDb()
    const list = db.subsidiaries || []
    const idx = list.findIndex((s) => s.organizationId === organizationId && s.id === id && !s.deletedAt)
    if (idx < 0) return undefined
    const nextIsHq = patch.isHeadquarters !== undefined ? patch.isHeadquarters : list[idx].isHeadquarters
    const updated: SubsidiaryEntity = {
      ...list[idx],
      ...patch,
      isHeadquarters: nextIsHq,
      parentSubsidiaryId: nextIsHq
        ? null
        : patch.parentSubsidiaryId !== undefined
        ? patch.parentSubsidiaryId
        : list[idx].parentSubsidiaryId ?? null,
      organizationId,
      id,
      updatedAt: new Date().toISOString(),
    }
    list[idx] = updated
    db.subsidiaries = list
    persistDb(db)
    return updated
  }

  async softDelete(organizationId: string, id: string): Promise<boolean> {
    if (isPostgresEnabled()) {
      const hasParentCol = await hasSubsidiaryParentColumn()
      return withPgTransaction(organizationId, async (client) => {
        const res = await client.query(
          `
            UPDATE admin_subsidiaries
            SET deleted_at = NOW(), updated_at = NOW()
            WHERE id = $1 AND organization_id = $2 AND deleted_at IS NULL
          `,
          [id, organizationId]
        )
        if ((res.rowCount ?? 0) > 0 && !hasParentCol) {
          await writeFallbackParentEntry(client, organizationId, id, null)
        }
        return (res.rowCount ?? 0) > 0
      })
    }

    const db = readDb()
    const list = db.subsidiaries || []
    const idx = list.findIndex((s) => s.organizationId === organizationId && s.id === id && !s.deletedAt)
    if (idx < 0) return false
    const now = new Date().toISOString()
    list[idx] = { ...list[idx], deletedAt: now, updatedAt: now }
    db.subsidiaries = list
    persistDb(db)
    return true
  }
}
