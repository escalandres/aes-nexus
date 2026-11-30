import type { QueryResultRow } from 'pg'
import { isPostgresEnabled, queryPg, toIsoString } from '../db/postgres.ts'
import { persistDb, readDb, type IdempotencyRecord } from '../db/storage.ts'

interface IdempotencyRow extends QueryResultRow {
  organization_id: string
  idempotency_key: string
  request_hash: string
  status_code: number
  response_body: unknown
  created_at: Date | string
  expires_at: Date | string
}

function mapRow(row: IdempotencyRow): IdempotencyRecord {
  return {
    organizationId: row.organization_id,
    idempotencyKey: row.idempotency_key,
    requestHash: row.request_hash,
    statusCode: row.status_code,
    responseBody: row.response_body,
    createdAt: toIsoString(row.created_at),
    expiresAt: toIsoString(row.expires_at),
  }
}

export class IdempotencyRepository {
  async findActiveKey(organizationId: string, idempotencyKey: string): Promise<IdempotencyRecord | null> {
    if (isPostgresEnabled()) {
      const res = await queryPg<IdempotencyRow>(
        `
          SELECT organization_id, idempotency_key, request_hash, status_code, response_body, created_at, expires_at
          FROM sys_idempotency_keys
          WHERE organization_id = $1 AND idempotency_key = $2 AND expires_at > NOW()
          LIMIT 1
        `,
        [organizationId, idempotencyKey]
      )
      return res.rows[0] ? mapRow(res.rows[0]) : null
    }

    const db = readDb()
    const nowMs = Date.now()
    const valid = db.idempotencyKeys.filter((item) => {
      const exp = Date.parse(item.expiresAt)
      return !Number.isNaN(exp) && exp > nowMs
    })
    if (valid.length !== db.idempotencyKeys.length) {
      db.idempotencyKeys = valid
      persistDb(db)
    }

    return (
      valid.find(
        (item) => item.organizationId === organizationId && item.idempotencyKey === idempotencyKey
      ) || null
    )
  }

  async saveKey(record: IdempotencyRecord): Promise<void> {
    if (isPostgresEnabled()) {
      await queryPg(
        `
          INSERT INTO sys_idempotency_keys (
            organization_id, idempotency_key, request_hash, status_code, response_body, created_at, expires_at
          )
          VALUES ($1, $2, $3, $4, $5::jsonb, $6::timestamptz, $7::timestamptz)
          ON CONFLICT (organization_id, idempotency_key) DO UPDATE
          SET request_hash = EXCLUDED.request_hash,
              status_code = EXCLUDED.status_code,
              response_body = EXCLUDED.response_body,
              created_at = EXCLUDED.created_at,
              expires_at = EXCLUDED.expires_at
          WHERE sys_idempotency_keys.expires_at <= NOW()
        `,
        [
          record.organizationId,
          record.idempotencyKey,
          record.requestHash,
          record.statusCode,
          JSON.stringify(record.responseBody ?? null),
          record.createdAt,
          record.expiresAt,
        ]
      )
      return
    }

    const db = readDb()
    const nowMs = Date.now()
    db.idempotencyKeys = db.idempotencyKeys.filter((item) => {
      const exp = Date.parse(item.expiresAt)
      if (Number.isNaN(exp) || exp <= nowMs) return false
      return !(item.organizationId === record.organizationId && item.idempotencyKey === record.idempotencyKey)
    })
    db.idempotencyKeys.push(record)
    if (db.idempotencyKeys.length > 2000) {
      db.idempotencyKeys = db.idempotencyKeys.slice(-2000)
    }
    persistDb(db)
  }
}
