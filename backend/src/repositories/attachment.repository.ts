import crypto from 'node:crypto'
import type { QueryResultRow } from 'pg'
import { isPostgresEnabled, queryPg, toIsoString } from '../db/postgres.ts'
import { persistDb, readDb, type AttachmentEntity } from '../db/storage.ts'

interface PgAttachmentRow extends QueryResultRow {
  id: string
  organization_id: string
  entity_type: string
  entity_id: string
  storage_bucket: string
  storage_key: string
  file_name: string
  mime_type: string
  size_bytes: string | number
  sha256_checksum: string
  is_encrypted_secret: boolean
  created_by: string | null
  created_at: Date | string
}

function mapPgAttachmentRow(r: PgAttachmentRow): AttachmentEntity {
  return {
    id: r.id,
    organizationId: r.organization_id,
    entityType: r.entity_type,
    entityId: r.entity_id,
    storageBucket: r.storage_bucket,
    storageKey: r.storage_key,
    fileName: r.file_name,
    mimeType: r.mime_type,
    sizeBytes: Number(r.size_bytes ?? 0),
    sha256Checksum: r.sha256_checksum,
    isEncryptedSecret: Boolean(r.is_encrypted_secret),
    createdBy: r.created_by,
    createdAt: toIsoString(r.created_at),
  }
}

export class AttachmentRepository {
  async create(input: {
    id?: string
    organizationId: string
    entityType: string
    entityId: string
    storageBucket: string
    storageKey: string
    fileName: string
    mimeType: string
    sizeBytes: number
    sha256Checksum: string
    isEncryptedSecret?: boolean
    createdBy?: string | null
  }): Promise<AttachmentEntity> {
    const id = input.id || crypto.randomUUID()
    const createdBy = input.createdBy ?? null
    const isEncryptedSecret = Boolean(input.isEncryptedSecret)

    if (isPostgresEnabled()) {
      const res = await queryPg<PgAttachmentRow>(
        `
          INSERT INTO obj_attachments (
            id, organization_id, entity_type, entity_id,
            storage_bucket, storage_key, file_name, mime_type,
            size_bytes, sha256_checksum, is_encrypted_secret, created_by
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
          RETURNING
            id, organization_id, entity_type, entity_id,
            storage_bucket, storage_key, file_name, mime_type,
            size_bytes, sha256_checksum, is_encrypted_secret, created_by, created_at
        `,
        [
          id,
          input.organizationId,
          input.entityType,
          input.entityId,
          input.storageBucket,
          input.storageKey,
          input.fileName,
          input.mimeType,
          input.sizeBytes,
          input.sha256Checksum,
          isEncryptedSecret,
          createdBy,
        ]
      )
      return mapPgAttachmentRow(res.rows[0])
    }

    const db = readDb()
    const record: AttachmentEntity = {
      id,
      organizationId: input.organizationId,
      entityType: input.entityType,
      entityId: input.entityId,
      storageBucket: input.storageBucket,
      storageKey: input.storageKey,
      fileName: input.fileName,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      sha256Checksum: input.sha256Checksum,
      isEncryptedSecret,
      createdBy,
      createdAt: new Date().toISOString(),
    }
    db.attachments.unshift(record)
    persistDb(db)
    return record
  }

  async listByOrganization(
    organizationId: string,
    filters?: { entityType?: string; entityId?: string; limit?: number }
  ): Promise<AttachmentEntity[]> {
    const limit = Math.max(1, Math.min(200, filters?.limit ?? 50))

    if (isPostgresEnabled()) {
      const params: unknown[] = [organizationId]
      const where: string[] = ['organization_id = $1']

      if (filters?.entityType) {
        params.push(filters.entityType)
        where.push(`entity_type = $${params.length}`)
      }
      if (filters?.entityId) {
        params.push(filters.entityId)
        where.push(`entity_id = $${params.length}`)
      }

      params.push(limit)
      const res = await queryPg<PgAttachmentRow>(
        `
          SELECT
            id, organization_id, entity_type, entity_id,
            storage_bucket, storage_key, file_name, mime_type,
            size_bytes, sha256_checksum, is_encrypted_secret, created_by, created_at
          FROM obj_attachments
          WHERE ${where.join(' AND ')}
          ORDER BY created_at DESC
          LIMIT $${params.length}
        `,
        params
      )
      return res.rows.map(mapPgAttachmentRow)
    }

    const db = readDb()
    return db.attachments
      .filter((a) => {
        if (a.organizationId !== organizationId) return false
        if (filters?.entityType && a.entityType !== filters.entityType) return false
        if (filters?.entityId && a.entityId !== filters.entityId) return false
        return true
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
  }

  async findById(organizationId: string, id: string): Promise<AttachmentEntity | null> {
    if (isPostgresEnabled()) {
      const res = await queryPg<PgAttachmentRow>(
        `
          SELECT
            id, organization_id, entity_type, entity_id,
            storage_bucket, storage_key, file_name, mime_type,
            size_bytes, sha256_checksum, is_encrypted_secret, created_by, created_at
          FROM obj_attachments
          WHERE organization_id = $1 AND id = $2
          LIMIT 1
        `,
        [organizationId, id]
      )
      return res.rows[0] ? mapPgAttachmentRow(res.rows[0]) : null
    }

    const db = readDb()
    return db.attachments.find((a) => a.organizationId === organizationId && a.id === id) ?? null
  }

  async deleteById(organizationId: string, id: string): Promise<AttachmentEntity | null> {
    if (isPostgresEnabled()) {
      const res = await queryPg<PgAttachmentRow>(
        `
          DELETE FROM obj_attachments
          WHERE organization_id = $1 AND id = $2
          RETURNING
            id, organization_id, entity_type, entity_id,
            storage_bucket, storage_key, file_name, mime_type,
            size_bytes, sha256_checksum, is_encrypted_secret, created_by, created_at
        `,
        [organizationId, id]
      )
      return res.rows[0] ? mapPgAttachmentRow(res.rows[0]) : null
    }

    const db = readDb()
    const idx = db.attachments.findIndex((a) => a.organizationId === organizationId && a.id === id)
    if (idx === -1) return null
    const [removed] = db.attachments.splice(idx, 1)
    persistDb(db)
    return removed
  }
}
