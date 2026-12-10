import { Router } from 'express'
import { AdminController } from '../controllers/admin.controller.ts'
import { ConfiguracionController } from '../controllers/configuracion.controller.ts'
import { CsvImportController } from '../controllers/csvImport.controller.ts'
import { authenticateTenantMiddleware, requireSectionAccess } from '../middlewares/tenantAuth.ts'

export const configuracionRouter = Router()
const controller = new ConfiguracionController()
const adminController = new AdminController()
const csvImportController = new CsvImportController()

configuracionRouter.use(authenticateTenantMiddleware)

// Summary
configuracionRouter.get('/summary', requireSectionAccess('Configuración', 'General', 'view'), controller.getSummary)

// General
configuracionRouter.get(
  '/general',
  requireSectionAccess('Configuración', 'General', 'view'),
  controller.getSectionHandler('generalSettings')
)
configuracionRouter.put(
  '/general',
  requireSectionAccess('Configuración', 'General', 'edit'),
  controller.updateSectionHandler('generalSettings', 'General')
)
configuracionRouter.patch(
  '/general',
  requireSectionAccess('Configuración', 'General', 'edit'),
  controller.updateSectionHandler('generalSettings', 'General')
)

// Organización
configuracionRouter.get(
  '/organizacion',
  requireSectionAccess('Configuración', 'Organización', 'view'),
  controller.getSectionHandler('organizationSettings')
)
configuracionRouter.put(
  '/organizacion',
  requireSectionAccess('Configuración', 'Organización', 'edit'),
  controller.updateSectionHandler('organizationSettings', 'Organización')
)
configuracionRouter.patch(
  '/organizacion',
  requireSectionAccess('Configuración', 'Organización', 'edit'),
  controller.updateSectionHandler('organizationSettings', 'Organización')
)

// Idioma y región
configuracionRouter.get(
  '/idioma-y-region',
  requireSectionAccess('Configuración', 'Idioma y región', 'view'),
  controller.getSectionHandler('localeSettings')
)
configuracionRouter.put(
  '/idioma-y-region',
  requireSectionAccess('Configuración', 'Idioma y región', 'edit'),
  controller.updateSectionHandler('localeSettings', 'Idioma y región')
)
configuracionRouter.patch(
  '/idioma-y-region',
  requireSectionAccess('Configuración', 'Idioma y región', 'edit'),
  controller.updateSectionHandler('localeSettings', 'Idioma y región')
)

// Monedas operativas
configuracionRouter.get(
  '/monedas',
  requireSectionAccess('Configuración', 'Monedas', 'view'),
  controller.getOperatingCurrencies
)
configuracionRouter.put(
  '/monedas',
  requireSectionAccess('Configuración', 'Monedas', 'edit'),
  controller.updateOperatingCurrencies
)
configuracionRouter.patch(
  '/monedas',
  requireSectionAccess('Configuración', 'Monedas', 'edit'),
  controller.updateOperatingCurrencies
)

// Seguridad
configuracionRouter.get(
  '/seguridad',
  requireSectionAccess('Configuración', 'Seguridad', 'view'),
  controller.getSectionHandler('securitySettings')
)
configuracionRouter.put(
  '/seguridad',
  requireSectionAccess('Configuración', 'Seguridad', 'edit'),
  controller.updateSectionHandler('securitySettings', 'Seguridad')
)
configuracionRouter.patch(
  '/seguridad',
  requireSectionAccess('Configuración', 'Seguridad', 'edit'),
  controller.updateSectionHandler('securitySettings', 'Seguridad')
)
configuracionRouter.get(
  '/account-refresh/preview',
  requireSectionAccess('Configuración', 'Seguridad', 'view'),
  controller.getAccountRefreshPreview
)
configuracionRouter.post(
  '/account-refresh/fido2-options',
  requireSectionAccess('Configuración', 'Seguridad', 'full'),
  controller.requestAccountRefreshFido2Options
)
configuracionRouter.post(
  '/account-refresh/execute',
  requireSectionAccess('Configuración', 'Seguridad', 'full'),
  controller.executeAccountRefresh
)

// Apariencia
configuracionRouter.get(
  '/apariencia',
  requireSectionAccess('Configuración', 'Apariencia', 'view'),
  controller.getSectionHandler('appearanceSettings')
)
configuracionRouter.put(
  '/apariencia',
  requireSectionAccess('Configuración', 'Apariencia', 'edit'),
  controller.updateSectionHandler('appearanceSettings', 'Apariencia')
)
configuracionRouter.patch(
  '/apariencia',
  requireSectionAccess('Configuración', 'Apariencia', 'edit'),
  controller.updateSectionHandler('appearanceSettings', 'Apariencia')
)

// Notificaciones + Alertas de Margen
configuracionRouter.get(
  '/notificaciones',
  requireSectionAccess('Configuración', 'Notificaciones', 'view'),
  controller.getSectionHandler('notificationSettings')
)
configuracionRouter.put(
  '/notificaciones',
  requireSectionAccess('Configuración', 'Notificaciones', 'edit'),
  controller.updateSectionHandler('notificationSettings', 'Notificaciones')
)
configuracionRouter.patch(
  '/notificaciones',
  requireSectionAccess('Configuración', 'Notificaciones', 'edit'),
  controller.updateSectionHandler('notificationSettings', 'Notificaciones')
)
configuracionRouter.get(
  '/alertas-margen',
  requireSectionAccess('Configuración', 'Notificaciones', 'view'),
  controller.getSectionHandler('marginAlertSettings')
)
configuracionRouter.put(
  '/alertas-margen',
  requireSectionAccess('Configuración', 'Notificaciones', 'edit'),
  controller.updateSectionHandler('marginAlertSettings', 'Alertas de Margen')
)
configuracionRouter.patch(
  '/alertas-margen',
  requireSectionAccess('Configuración', 'Notificaciones', 'edit'),
  controller.updateSectionHandler('marginAlertSettings', 'Alertas de Margen')
)

// Plan y facturación
configuracionRouter.get(
  '/plan-y-facturacion',
  requireSectionAccess('Configuración', 'Plan y facturación', 'view'),
  controller.getSectionHandler('planSettings')
)
configuracionRouter.put(
  '/plan-y-facturacion',
  requireSectionAccess('Configuración', 'Plan y facturación', 'edit'),
  controller.updateSectionHandler('planSettings', 'Plan y facturación')
)
configuracionRouter.patch(
  '/plan-y-facturacion',
  requireSectionAccess('Configuración', 'Plan y facturación', 'edit'),
  controller.updateSectionHandler('planSettings', 'Plan y facturación')
)

// Usuarios
configuracionRouter.get('/users', requireSectionAccess('Configuración', 'Usuarios', 'view'), controller.listUsers)
configuracionRouter.get('/users/:id', requireSectionAccess('Configuración', 'Usuarios', 'view'), controller.getUser)
configuracionRouter.post('/users', requireSectionAccess('Configuración', 'Usuarios', 'create'), controller.createUser)
configuracionRouter.put('/users/:id', requireSectionAccess('Configuración', 'Usuarios', 'edit'), controller.updateUser)
configuracionRouter.patch('/users/:id', requireSectionAccess('Configuración', 'Usuarios', 'edit'), controller.updateUser)
configuracionRouter.post(
  '/users/:id/reset-2fa',
  requireSectionAccess('Configuración', 'Usuarios', 'edit'),
  controller.resetUserTwoFactor
)
configuracionRouter.put(
  '/default-new-user-role',
  requireSectionAccess('Configuración', 'Usuarios', 'edit'),
  controller.updateDefaultNewUserRole
)

// Roles y permisos
configuracionRouter.get('/roles', requireSectionAccess('Configuración', 'Roles y permisos', 'view'), controller.listRoles)
configuracionRouter.get(
  '/roles/:id',
  requireSectionAccess('Configuración', 'Roles y permisos', 'view'),
  controller.getRole
)
configuracionRouter.post(
  '/roles',
  requireSectionAccess('Configuración', 'Roles y permisos', 'create'),
  controller.createRole
)
configuracionRouter.put(
  '/roles/:id',
  requireSectionAccess('Configuración', 'Roles y permisos', 'edit'),
  controller.updateRole
)
configuracionRouter.patch(
  '/roles/:id',
  requireSectionAccess('Configuración', 'Roles y permisos', 'edit'),
  controller.updateRole
)
configuracionRouter.delete(
  '/roles/:id',
  requireSectionAccess('Configuración', 'Roles y permisos', 'full'),
  controller.deleteRole
)

// Umbrales de stock por categoría
configuracionRouter.get(
  '/stock-thresholds',
  requireSectionAccess('Configuración', 'Umbrales de stock', 'view'),
  controller.listThresholds
)
configuracionRouter.get(
  '/stock-thresholds/:id',
  requireSectionAccess('Configuración', 'Umbrales de stock', 'view'),
  controller.getThreshold
)
configuracionRouter.post(
  '/stock-thresholds',
  requireSectionAccess('Configuración', 'Umbrales de stock', 'create'),
  controller.createThreshold
)
configuracionRouter.put(
  '/stock-thresholds/:id',
  requireSectionAccess('Configuración', 'Umbrales de stock', 'edit'),
  controller.updateThreshold
)
configuracionRouter.patch(
  '/stock-thresholds/:id',
  requireSectionAccess('Configuración', 'Umbrales de stock', 'edit'),
  controller.updateThreshold
)
configuracionRouter.delete(
  '/stock-thresholds/:id',
  requireSectionAccess('Configuración', 'Umbrales de stock', 'full'),
  controller.deleteThreshold
)

// Integraciones comerciales y API keys
configuracionRouter.get(
  '/integrations',
  requireSectionAccess('Configuración', 'Integraciones', 'view'),
  controller.listIntegrations
)
configuracionRouter.post(
  '/commercial-integrations',
  requireSectionAccess('Configuración', 'Integraciones', 'create'),
  controller.createCommercialIntegration
)
configuracionRouter.put(
  '/commercial-integrations/:id',
  requireSectionAccess('Configuración', 'Integraciones', 'edit'),
  controller.updateCommercialIntegration
)
configuracionRouter.patch(
  '/commercial-integrations/:id',
  requireSectionAccess('Configuración', 'Integraciones', 'edit'),
  controller.updateCommercialIntegration
)
configuracionRouter.post(
  '/commercial-integrations/:id/sync',
  requireSectionAccess('Configuración', 'Integraciones', 'edit'),
  controller.syncCommercialIntegration
)
configuracionRouter.delete(
  '/commercial-integrations/:id',
  requireSectionAccess('Configuración', 'Integraciones', 'full'),
  controller.deleteCommercialIntegration
)
configuracionRouter.get(
  '/api-keys/:id',
  requireSectionAccess('Configuración', 'Integraciones', 'view'),
  controller.getCustomIntegration
)
configuracionRouter.post(
  '/api-keys',
  requireSectionAccess('Configuración', 'Integraciones', 'create'),
  controller.createCustomIntegration
)
configuracionRouter.put(
  '/api-keys/:id',
  requireSectionAccess('Configuración', 'Integraciones', 'edit'),
  controller.updateCustomIntegration
)
configuracionRouter.patch(
  '/api-keys/:id',
  requireSectionAccess('Configuración', 'Integraciones', 'edit'),
  controller.updateCustomIntegration
)
configuracionRouter.patch(
  '/api-keys/:id/status',
  requireSectionAccess('Configuración', 'Integraciones', 'edit'),
  controller.updateApiKeyStatus
)
configuracionRouter.post(
  '/api-keys/:id/rotate',
  requireSectionAccess('Configuración', 'Integraciones', 'edit'),
  controller.rotateCustomIntegrationKey
)
configuracionRouter.delete(
  '/api-keys/:id',
  requireSectionAccess('Configuración', 'Integraciones', 'full'),
  controller.deleteCustomIntegration
)
configuracionRouter.post(
  '/api-keys/:id/test',
  requireSectionAccess('Configuración', 'Integraciones', 'edit'),
  controller.testCustomIntegrationEndpoint
)

configuracionRouter.post(
  '/custom-integrations',
  requireSectionAccess('Configuración', 'Integraciones', 'create'),
  controller.createCustomIntegration
)
configuracionRouter.put(
  '/custom-integrations/:id',
  requireSectionAccess('Configuración', 'Integraciones', 'edit'),
  controller.updateCustomIntegration
)
configuracionRouter.patch(
  '/custom-integrations/:id',
  requireSectionAccess('Configuración', 'Integraciones', 'edit'),
  controller.updateCustomIntegration
)
configuracionRouter.post(
  '/custom-integrations/:id/rotate',
  requireSectionAccess('Configuración', 'Integraciones', 'edit'),
  controller.rotateCustomIntegrationKey
)
configuracionRouter.delete(
  '/custom-integrations/:id',
  requireSectionAccess('Configuración', 'Integraciones', 'full'),
  controller.deleteCustomIntegration
)
configuracionRouter.post(
  '/custom-integrations/:id/test',
  requireSectionAccess('Configuración', 'Integraciones', 'edit'),
  controller.testCustomIntegrationEndpoint
)
configuracionRouter.delete(
  '/integration-logs',
  requireSectionAccess('Configuración', 'Integraciones', 'edit'),
  controller.clearIntegrationLogs
)

// Auditoría (desde Configuración)
configuracionRouter.get(
  '/audit-logs',
  requireSectionAccess('Configuración', 'Auditoría', 'view'),
  adminController.listAuditLogs
)
configuracionRouter.get(
  '/audit-logs/:id',
  requireSectionAccess('Configuración', 'Auditoría', 'view'),
  adminController.getAuditLog
)

// Scheduler de tareas programadas y webhooks
configuracionRouter.get(
  '/scheduler/status',
  requireSectionAccess('Configuración', 'Integraciones', 'view'),
  controller.getSchedulerStatus
)
configuracionRouter.post(
  '/scheduler/run',
  requireSectionAccess('Configuración', 'Integraciones', 'edit'),
  controller.runScheduler
)

// Centro de Importación CSV (UTF-8)
configuracionRouter.get(
  '/imports/schemas',
  requireSectionAccess('Configuración', 'Importación CSV', 'view'),
  csvImportController.listSchemas
)
configuracionRouter.get(
  '/imports/template',
  requireSectionAccess('Configuración', 'Importación CSV', 'view'),
  csvImportController.downloadTemplate
)
configuracionRouter.get(
  '/imports/history',
  requireSectionAccess('Configuración', 'Importación CSV', 'view'),
  csvImportController.listHistory
)
configuracionRouter.post(
  '/imports/preview',
  requireSectionAccess('Configuración', 'Importación CSV', 'create'),
  csvImportController.preview
)
configuracionRouter.post(
  '/imports/execute',
  requireSectionAccess('Configuración', 'Importación CSV', 'create'),
  csvImportController.execute
)
