import { Router } from 'express'
import { ReportesController } from '../controllers/reportes.controller.ts'
import { authenticateTenantMiddleware, requireSectionAccess } from '../middlewares/tenantAuth.ts'

export const reportesRouter = Router()
const controller = new ReportesController()

reportesRouter.use(authenticateTenantMiddleware)

reportesRouter.get(
  '/resumen-ejecutivo',
  requireSectionAccess('Reportes', 'Resumen ejecutivo', 'view'),
  controller.getExecutiveSummary
)

reportesRouter.get(
  '/estado-de-resultados',
  requireSectionAccess('Reportes', 'Estado de Resultados', 'view'),
  controller.getIncomeStatement
)

reportesRouter.get(
  '/finanzas-y-tesoreria',
  requireSectionAccess('Reportes', 'Finanzas y Tesorería', 'view'),
  controller.getFinanceAndTreasury
)

reportesRouter.get(
  '/cxp-y-pagos-ebp',
  requireSectionAccess('Reportes', 'CxP y Pagos EBP', 'view'),
  controller.getPayablesAndEbp
)

reportesRouter.get(
  '/ventas-y-cxc',
  requireSectionAccess('Reportes', 'Ventas y CxC', 'view'),
  controller.getSalesAndReceivables
)

reportesRouter.get(
  '/compras-e-inventario',
  requireSectionAccess('Reportes', 'Compras e Inventario', 'view'),
  controller.getPurchasesAndInventory
)

reportesRouter.get(
  '/nomina-y-rrhh',
  requireSectionAccess('Reportes', 'Nómina y RRHH', 'view'),
  controller.getPayrollAndHr
)
