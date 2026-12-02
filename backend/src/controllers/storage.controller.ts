import type { Request, Response } from 'express'
import { z } from 'zod'
import { objectStorageService } from '../services/objectStorage.service.ts'

const uuidSchema = z.string().uuid()

const uploadSchema = z.object({
  fileName: z.string().trim().min(1).max(240),
  mimeType: z.string().trim().min(1).max(120).optional(),
  contentBase64: z.string().min(1).max(15 * 1024 * 1024),
  entityType: z.string().trim().min(1).max(64).optional(),
  entityId: uuidSchema.optional(),
})

export class StorageController {
  getStatus = (_req: Request, res: Response): void => {
    res.json(objectStorageService.getStatus())
  }

  listObjects = async (req: Request, res: Response): Promise<void> => {
    const entityType =
      typeof req.query.entityType === 'string' && req.query.entityType.trim()
        ? req.query.entityType.trim()
        : undefined
    const entityId =
      typeof req.query.entityId === 'string' && req.query.entityId.trim()
        ? uuidSchema.parse(req.query.entityId.trim())
        : undefined
    const rawLimit = Number(req.query.limit)
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(200, Math.floor(rawLimit)))
      : 50

    const items = await objectStorageService.listObjects(req.tenantContext!, {
      entityType,
      entityId,
      limit,
    })
    res.json({ items })
  }

  uploadObject = async (req: Request, res: Response): Promise<void> => {
    const body = uploadSchema.parse(req.body)
    const result = await objectStorageService.uploadObject(req.tenantContext!, {
      fileName: body.fileName,
      mimeType: body.mimeType || 'application/octet-stream',
      contentBase64: body.contentBase64,
      entityType: body.entityType,
      entityId: body.entityId,
    })
    res.status(201).json(result)
  }

  getObject = async (req: Request, res: Response): Promise<void> => {
    const id = uuidSchema.parse(req.params.id)
    const rawExpires = Number(req.query.expiresIn)
    const expiresIn = Number.isFinite(rawExpires) ? rawExpires : 900
    res.json(await objectStorageService.getSignedAccessUrl(req.tenantContext!, id, expiresIn))
  }

  downloadObject = async (req: Request, res: Response): Promise<void> => {
    const id = uuidSchema.parse(req.params.id)
    const { attachment, bytes } = await objectStorageService.downloadObject(req.tenantContext!, id)
    const safeDownloadName = attachment.fileName.replace(/["\r\n]/g, '_')
    res.setHeader('Content-Type', attachment.mimeType || 'application/octet-stream')
    res.setHeader('Content-Length', String(bytes.length))
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.status(200).send(bytes)
  }

  deleteObject = async (req: Request, res: Response): Promise<void> => {
    const id = uuidSchema.parse(req.params.id)
    res.json(await objectStorageService.deleteObject(req.tenantContext!, id))
  }
}
