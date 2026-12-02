import { Router } from 'express'
import { GastosController } from '../controllers/gastos.controller.ts'
import { authenticateTenantMiddleware, requireSectionAccess } from '../middlewares/tenantAuth.ts'

export const gastosRouter = Router()
const controller = new GastosController()

gastosRouter.use(authenticateTenantMiddleware)

// Resumen y control + alertas presupuestales
gastosRouter.get('/summary', requireSectionAccess('Gastos', 'Resumen y control', 'view'), controller.getSummary)
gastosRouter.get(
  '/budgets/alerts',
  requireSectionAccess('Gastos', 'Resumen y control', 'view'),
  controller.listBudgetAlerts
)

// Registro y pólizas de gastos
gastosRouter.get('/expenses', requireSectionAccess('Gastos', 'Registro y pólizas', 'view'), controller.listExpenses)
gastosRouter.get('/expenses/:id', requireSectionAccess('Gastos', 'Registro y pólizas', 'view'), controller.getExpense)
gastosRouter.post('/expenses', requireSectionAccess('Gastos', 'Registro y pólizas', 'create'), controller.createExpense)
gastosRouter.put('/expenses/:id', requireSectionAccess('Gastos', 'Registro y pólizas', 'edit'), controller.updateExpense)
gastosRouter.patch('/expenses/:id', requireSectionAccess('Gastos', 'Registro y pólizas', 'edit'), controller.updateExpense)
gastosRouter.post(
  '/expenses/:id/approve',
  requireSectionAccess('Gastos', 'Registro y pólizas', 'edit'),
  controller.approveExpense
)
gastosRouter.post(
  '/expenses/:id/pay',
  requireSectionAccess('Gastos', 'Registro y pólizas', 'edit'),
  controller.payExpense
)
gastosRouter.post(
  '/expenses/:id/cancel',
  requireSectionAccess('Gastos', 'Registro y pólizas', 'edit'),
  controller.cancelExpense
)
gastosRouter.delete(
  '/expenses/:id',
  requireSectionAccess('Gastos', 'Registro y pólizas', 'full'),
  controller.deleteExpense
)

// Presupuestos y alertas
gastosRouter.get('/budgets', requireSectionAccess('Gastos', 'Presupuestos y alertas', 'view'), controller.listBudgets)
gastosRouter.get(
  '/budgets/:id',
  requireSectionAccess('Gastos', 'Presupuestos y alertas', 'view'),
  controller.getBudget
)
gastosRouter.post(
  '/budgets',
  requireSectionAccess('Gastos', 'Presupuestos y alertas', 'create'),
  controller.createBudget
)
gastosRouter.put(
  '/budgets/:id',
  requireSectionAccess('Gastos', 'Presupuestos y alertas', 'edit'),
  controller.updateBudget
)
gastosRouter.patch(
  '/budgets/:id',
  requireSectionAccess('Gastos', 'Presupuestos y alertas', 'edit'),
  controller.updateBudget
)
gastosRouter.delete(
  '/budgets/:id',
  requireSectionAccess('Gastos', 'Presupuestos y alertas', 'full'),
  controller.deleteBudget
)

// Gastos recurrentes
gastosRouter.get('/recurring', requireSectionAccess('Gastos', 'Gastos recurrentes', 'view'), controller.listRecurring)
gastosRouter.get(
  '/recurring/:id',
  requireSectionAccess('Gastos', 'Gastos recurrentes', 'view'),
  controller.getRecurring
)
gastosRouter.post(
  '/recurring',
  requireSectionAccess('Gastos', 'Gastos recurrentes', 'create'),
  controller.createRecurring
)
gastosRouter.put(
  '/recurring/:id',
  requireSectionAccess('Gastos', 'Gastos recurrentes', 'edit'),
  controller.updateRecurring
)
gastosRouter.patch(
  '/recurring/:id',
  requireSectionAccess('Gastos', 'Gastos recurrentes', 'edit'),
  controller.updateRecurring
)
gastosRouter.post(
  '/recurring/:id/run',
  requireSectionAccess('Gastos', 'Gastos recurrentes', 'edit'),
  controller.runRecurring
)
gastosRouter.delete(
  '/recurring/:id',
  requireSectionAccess('Gastos', 'Gastos recurrentes', 'full'),
  controller.deleteRecurring
)
