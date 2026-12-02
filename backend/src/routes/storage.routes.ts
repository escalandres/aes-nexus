import { Router } from 'express'
import { StorageController } from '../controllers/storage.controller.ts'
import { authenticateTenantMiddleware, requireSectionAccess } from '../middlewares/tenantAuth.ts'

export const storageRouter = Router()
const controller = new StorageController()

storageRouter.use(authenticateTenantMiddleware)

storageRouter.get('/status', controller.getStatus)
storageRouter.get('/objects', controller.listObjects)
storageRouter.post('/upload', controller.uploadObject)
storageRouter.get('/objects/:id', controller.getObject)
storageRouter.get('/objects/:id/download', controller.downloadObject)
storageRouter.delete(
  '/objects/:id',
  requireSectionAccess('Configuración', 'Organización', 'edit'),
  controller.deleteObject
)
