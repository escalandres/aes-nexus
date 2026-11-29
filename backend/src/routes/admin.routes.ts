import { Router } from 'express'
import { AdminController } from '../controllers/admin.controller.ts'
import { authenticateTenantMiddleware, requireSectionAccess } from '../middlewares/tenantAuth.ts'
import { empresaRouter } from './empresa.routes.ts'

export const adminRouter = Router()
const controller = new AdminController()

adminRouter.use('/empresas', empresaRouter)
adminRouter.use('/subsidiaries', empresaRouter)

adminRouter.use(authenticateTenantMiddleware)

// Summary
adminRouter.get('/summary', requireSectionAccess('Administración', 'Resumen', 'view'), controller.getSummary)

// Departments
adminRouter.get('/departments', requireSectionAccess('Administración', 'Departamentos', 'view'), controller.listDepartments)
adminRouter.get('/departments/:id', requireSectionAccess('Administración', 'Departamentos', 'view'), controller.getDepartment)
adminRouter.post('/departments', requireSectionAccess('Administración', 'Departamentos', 'create'), controller.createDepartment)
adminRouter.put('/departments/:id', requireSectionAccess('Administración', 'Departamentos', 'edit'), controller.updateDepartment)
adminRouter.patch('/departments/:id', requireSectionAccess('Administración', 'Departamentos', 'edit'), controller.updateDepartment)
adminRouter.delete('/departments/:id', requireSectionAccess('Administración', 'Departamentos', 'full'), controller.deleteDepartment)

// Locations
adminRouter.get('/locations', requireSectionAccess('Administración', 'Ubicaciones', 'view'), controller.listLocations)
adminRouter.get('/locations/:id', requireSectionAccess('Administración', 'Ubicaciones', 'view'), controller.getLocation)
adminRouter.post('/locations', requireSectionAccess('Administración', 'Ubicaciones', 'create'), controller.createLocation)
adminRouter.put('/locations/:id', requireSectionAccess('Administración', 'Ubicaciones', 'edit'), controller.updateLocation)
adminRouter.patch('/locations/:id', requireSectionAccess('Administración', 'Ubicaciones', 'edit'), controller.updateLocation)
adminRouter.delete('/locations/:id', requireSectionAccess('Administración', 'Ubicaciones', 'full'), controller.deleteLocation)

// Return Workflows (Flujos de devoluciones)
adminRouter.get('/return-workflows', requireSectionAccess('Administración', 'Flujos de devoluciones', 'view'), controller.getReturnWorkflows)
adminRouter.get('/return-workflows/:kind', requireSectionAccess('Administración', 'Flujos de devoluciones', 'view'), controller.getReturnWorkflowByKind)
adminRouter.put('/return-workflows', requireSectionAccess('Administración', 'Flujos de devoluciones', 'edit'), controller.updateReturnWorkflows)
adminRouter.patch('/return-workflows', requireSectionAccess('Administración', 'Flujos de devoluciones', 'edit'), controller.updateReturnWorkflows)
adminRouter.put('/return-workflows/:kind', requireSectionAccess('Administración', 'Flujos de devoluciones', 'edit'), controller.updateReturnWorkflowByKind)
adminRouter.patch('/return-workflows/:kind', requireSectionAccess('Administración', 'Flujos de devoluciones', 'edit'), controller.updateReturnWorkflowByKind)
adminRouter.post('/return-workflows/reset', requireSectionAccess('Administración', 'Flujos de devoluciones', 'edit'), controller.resetReturnWorkflows)

// Audit Logs (Historial de Auditoría)
adminRouter.get('/audit-logs', requireSectionAccess('Administración', 'Historial de Auditoría', 'view'), controller.listAuditLogs)
adminRouter.get('/audit-logs/:id', requireSectionAccess('Administración', 'Historial de Auditoría', 'view'), controller.getAuditLog)
