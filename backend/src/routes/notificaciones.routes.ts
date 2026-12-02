import { Router } from 'express'
import { NotificacionesController } from '../controllers/notificaciones.controller.ts'
import { authenticateTenantMiddleware, requireSectionAccess } from '../middlewares/tenantAuth.ts'

export const notificacionesRouter = Router()
const controller = new NotificacionesController()

notificacionesRouter.use(authenticateTenantMiddleware)

// Any authenticated workspace user can obtain the VAPID public key & manage their browser push subscription
notificacionesRouter.get('/vapid-public-key', controller.getVapidPublicKey)
notificacionesRouter.post('/push/subscribe', controller.subscribePush)
notificacionesRouter.delete('/push/unsubscribe', controller.unsubscribePush)

// Notification status, delivery history & test dispatches require Notificaciones section permissions
notificacionesRouter.get(
  '/status',
  requireSectionAccess('Configuración', 'Notificaciones', 'view'),
  controller.getStatus
)
notificacionesRouter.get(
  '/logs',
  requireSectionAccess('Configuración', 'Notificaciones', 'view'),
  controller.listLogs
)
notificacionesRouter.post(
  '/push/test',
  requireSectionAccess('Configuración', 'Notificaciones', 'edit'),
  controller.sendTestPush
)
notificacionesRouter.post(
  '/email/test',
  requireSectionAccess('Configuración', 'Notificaciones', 'edit'),
  controller.sendTestEmail
)
