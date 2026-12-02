import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Files } from 'files-sdk'
import { neon } from 'files-sdk/neon'
import { env } from '../config/env.ts'
import { getDefaultNeonBucketName, getNeonStorageConfig } from '../config/neonEnv.ts'
import type { AttachmentEntity } from '../db/storage.ts'
import { AppError } from '../errors/AppError.ts'
import { AttachmentRepository } from '../repositories/attachment.repository.ts'
import type { TenantContext } from '../types/common.ts'

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024 // 10 MB
const LOCAL_UPLOADS_DIR = path.resolve(import.meta.dirname, '../../.data/uploads')

const attachmentRepo = new AttachmentRepository()

function sanitizeFileName(rawName: string): string {
  const base = path.posix.basename(rawName.replace(/\\/g, '/')).trim()
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 140)
  return cleaned || 'archivo.bin'
}

function sanitizeEntityType(rawType: string): string {
  const cleaned = rawType
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60)
  return cleaned || 'general'
}

function resolveSafeLocalPath(storageKey: string): string {
  const safeRelative = storageKey.replace(/^\/+/, '')
  const resolved = path.resolve(LOCAL_UPLOADS_DIR, safeRelative)
  if (!resolved.startsWith(LOCAL_UPLOADS_DIR + path.sep)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Ruta de archivo inválida.')
  }
  return resolved
}

function createNeonFilesClient(bucketOverride?: string) {
  const bucket = bucketOverride?.trim() || env.objectStorage.bucket || getDefaultNeonBucketName()
  const storageCfg = getNeonStorageConfig(bucket)
  if (!storageCfg) return null
  return {
    bucket: storageCfg.bucket,
    region: storageCfg.region,
    endpoint: storageCfg.endpoint,
    files: new Files({
      adapter: neon({
        bucket: storageCfg.bucket,
        endpoint: storageCfg.endpoint,
        region: storageCfg.region,
        accessKeyId: storageCfg.accessKeyId,
        secretAccessKey: storageCfg.secretAccessKey,
      }),
    }),
  }
}

export interface ObjectStorageStatus {
  configured: boolean
  provider: 'neon-object-storage' | 'local-fallback'
  bucket: string
  region: string | null
  endpointHost: string | null
}

export class ObjectStorageService {
  getStatus(): ObjectStorageStatus {
    const storageCfg = getNeonStorageConfig(env.objectStorage.bucket)
    if (!storageCfg) {
      return {
        configured: false,
        provider: 'local-fallback',
        bucket: env.objectStorage.bucket || getDefaultNeonBucketName(),
        region: null,
        endpointHost: null,
      }
    }

    let endpointHost: string | null = null
    try {
      endpointHost = new URL(storageCfg.endpoint).host
    } catch {
      endpointHost = null
    }

    return {
      configured: true,
      provider: 'neon-object-storage',
      bucket: storageCfg.bucket,
      region: storageCfg.region,
      endpointHost,
    }
  }

  async uploadObject(
    ctx: TenantContext,
    input: {
      fileName: string
      mimeType: string
      contentBase64: string
      entityType?: string
      entityId?: string
    }
  ): Promise<{ attachment: AttachmentEntity; presignedUrl: string; provider: string }> {
    const rawBase64 = input.contentBase64.replace(/^data:[^;]+;base64,/, '').trim()
    if (!rawBase64) {
      throw new AppError(400, 'VALIDATION_ERROR', 'El contenido del archivo no puede estar vacío.')
    }

    const buffer = Buffer.from(rawBase64, 'base64')
    if (buffer.length === 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'El archivo decodificado está vacío.')
    }
    if (buffer.length > MAX_UPLOAD_BYTES) {
      throw new AppError(413, 'VALIDATION_ERROR', 'El archivo excede el límite permitido de 10 MB.')
    }

    const id = crypto.randomUUID()
    const safeFileName = sanitizeFileName(input.fileName)
    const safeEntityType = sanitizeEntityType(input.entityType || 'general')
    const entityId = input.entityId || ctx.organizationId
    const mimeType = (input.mimeType || 'application/octet-stream').trim().slice(0, 120)
    const sha256Checksum = crypto.createHash('sha256').update(buffer).digest('hex')
    const storageKey = `orgs/${ctx.organizationId}/${safeEntityType}/${id}-${safeFileName}`

    const neonClient = createNeonFilesClient()
    let storageBucket = env.objectStorage.bucket || getDefaultNeonBucketName()
    let presignedUrl = `/api/v1/storage/objects/${id}/download`
    let provider: 'neon-object-storage' | 'local-fallback' = 'local-fallback'

    if (neonClient) {
      storageBucket = neonClient.bucket
      await neonClient.files.upload(storageKey, buffer, {
        contentType: mimeType,
        metadata: {
          organizationId: ctx.organizationId,
          entityType: safeEntityType,
          entityId,
        },
      })
      presignedUrl = await neonClient.files.url(storageKey, { expiresIn: 3600 })
      provider = 'neon-object-storage'
    } else {
      const targetPath = resolveSafeLocalPath(storageKey)
      fs.mkdirSync(path.dirname(targetPath), { recursive: true })
      fs.writeFileSync(targetPath, buffer)
    }

    const attachment = await attachmentRepo.create({
      id,
      organizationId: ctx.organizationId,
      entityType: safeEntityType,
      entityId,
      storageBucket,
      storageKey,
      fileName: safeFileName,
      mimeType,
      sizeBytes: buffer.length,
      sha256Checksum,
      createdBy: ctx.actorType === 'user' ? ctx.actorId : null,
    })

    return { attachment, presignedUrl, provider }
  }

  async listObjects(
    ctx: TenantContext,
    filters?: { entityType?: string; entityId?: string; limit?: number }
  ): Promise<AttachmentEntity[]> {
    return attachmentRepo.listByOrganization(ctx.organizationId, {
      entityType: filters?.entityType ? sanitizeEntityType(filters.entityType) : undefined,
      entityId: filters?.entityId,
      limit: filters?.limit,
    })
  }

  async getSignedAccessUrl(
    ctx: TenantContext,
    id: string,
    expiresIn = 900
  ): Promise<{ attachment: AttachmentEntity; presignedUrl: string; expiresIn: number; provider: string }> {
    const attachment = await attachmentRepo.findById(ctx.organizationId, id)
    if (!attachment) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Archivo adjunto no encontrado.')
    }

    const boundedExpiry = Math.max(60, Math.min(3600, Math.floor(expiresIn)))
    const neonClient = createNeonFilesClient(attachment.storageBucket)
    if (neonClient) {
      const presignedUrl = await neonClient.files.url(attachment.storageKey, {
        expiresIn: boundedExpiry,
      })
      return {
        attachment,
        presignedUrl,
        expiresIn: boundedExpiry,
        provider: 'neon-object-storage',
      }
    }

    return {
      attachment,
      presignedUrl: `/api/v1/storage/objects/${attachment.id}/download`,
      expiresIn: boundedExpiry,
      provider: 'local-fallback',
    }
  }

  async downloadObject(
    ctx: TenantContext,
    id: string
  ): Promise<{ attachment: AttachmentEntity; bytes: Buffer }> {
    const attachment = await attachmentRepo.findById(ctx.organizationId, id)
    if (!attachment) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Archivo adjunto no encontrado.')
    }

    const neonClient = createNeonFilesClient(attachment.storageBucket)
    if (neonClient) {
      const file = await neonClient.files.download(attachment.storageKey)
      const bytes = Buffer.from(await file.arrayBuffer())
      return { attachment, bytes }
    }

    const targetPath = resolveSafeLocalPath(attachment.storageKey)
    if (!fs.existsSync(targetPath)) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Contenido del archivo no encontrado en almacenamiento local.')
    }
    return { attachment, bytes: fs.readFileSync(targetPath) }
  }

  async deleteObject(ctx: TenantContext, id: string): Promise<{ deleted: true; id: string }> {
    const existing = await attachmentRepo.findById(ctx.organizationId, id)
    if (!existing) {
      throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Archivo adjunto no encontrado.')
    }

    const neonClient = createNeonFilesClient(existing.storageBucket)
    if (neonClient) {
      await neonClient.files.delete(existing.storageKey).catch((err) => {
        const msg = err instanceof Error ? err.message : String(err)
        if (!/not\s*found|404|NoSuchKey/i.test(msg)) {
          throw err
        }
      })
    } else {
      const targetPath = resolveSafeLocalPath(existing.storageKey)
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath)
      }
    }

    await attachmentRepo.deleteById(ctx.organizationId, id)
    return { deleted: true, id }
  }
}

export const objectStorageService = new ObjectStorageService()
