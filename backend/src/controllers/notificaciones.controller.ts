import type { Request, Response } from 'express'
import { z } from 'zod'
import { notificacionesService } from '../services/notificaciones.service.ts'

const stockAlertItemSchema = z.object({
  sku: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(200),
  stock: z.number(),
  minStock: z.number(),
  unitOfMeasure: z.string().trim().max(40).optional(),
  warehouseName: z.string().trim().max(120).optional(),
})

const subscribePushSchema = z.object({
  endpoint: z.string().trim().url().max(1500),
  keys: z.object({
    p256dh: z.string().trim().min(10).max(500),
    auth: z.string().trim().min(6).max(300),
  }),
  userAgent: z.string().trim().max(300).optional(),
})

const unsubscribePushSchema = z.object({
  endpoint: z.string().trim().url().max(1500),
})

const testPushSchema = z.object({
  title: z.string().trim().max(160).optional(),
  body: z.string().trim().max(500).optional(),
  vibrate: z.boolean().optional(),
  highPriority: z.boolean().optional(),
  items: z.array(stockAlertItemSchema).max(20).optional(),
})

const testEmailSchema = z.object({
  recipients: z.array(z.string().trim().email().max(180)).max(25).optional(),
  includePurchaseLink: z.boolean().optional(),
  items: z.array(stockAlertItemSchema).max(20).optional(),
})

export class NotificacionesController {
  getVapidPublicKey = async (_req: Request, res: Response): Promise<void> => {
    res.json(await notificacionesService.getVapidPublicKey())
  }

  getStatus = async (req: Request, res: Response): Promise<void> => {
    res.json(await notificacionesService.getStatus(req.tenantContext!))
  }

  listLogs = async (req: Request, res: Response): Promise<void> => {
    const rawLimit = Number(req.query.limit)
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(100, Math.floor(rawLimit)))
      : 30
    res.json({
      items: await notificacionesService.listDeliveryLogs(req.tenantContext!, limit),
    })
  }

  subscribePush = async (req: Request, res: Response): Promise<void> => {
    const body = subscribePushSchema.parse(req.body)
    res.status(201).json(await notificacionesService.subscribeWebPush(req.tenantContext!, body))
  }

  unsubscribePush = async (req: Request, res: Response): Promise<void> => {
    const rawEndpoint =
      typeof (req.body as Record<string, unknown> | undefined)?.endpoint === 'string'
        ? (req.body as Record<string, unknown>).endpoint
        : typeof req.query.endpoint === 'string'
        ? req.query.endpoint
        : undefined
    const body = unsubscribePushSchema.parse({ endpoint: rawEndpoint })
    res.json(await notificacionesService.unsubscribeWebPush(req.tenantContext!, body.endpoint))
  }

  sendTestPush = async (req: Request, res: Response): Promise<void> => {
    const body = testPushSchema.parse(req.body ?? {})
    res.json(await notificacionesService.sendTestWebPush(req.tenantContext!, body))
  }

  sendTestEmail = async (req: Request, res: Response): Promise<void> => {
    const body = testEmailSchema.parse(req.body ?? {})
    res.json(await notificacionesService.sendTestEmailAlert(req.tenantContext!, body))
  }
}
