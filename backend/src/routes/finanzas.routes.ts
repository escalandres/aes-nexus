import { Router } from 'express'
import { FinanzasController } from '../controllers/finanzas.controller.ts'
import { authenticateTenantMiddleware, requireSectionAccess } from '../middlewares/tenantAuth.ts'

export const finanzasRouter = Router()
const controller = new FinanzasController()

finanzasRouter.use(authenticateTenantMiddleware)

// IMPORTANT: Specific `/summary` and `/external/...` routes MUST be registered BEFORE `/:id` routes.

// Resumen de Finanzas y Tesorería
finanzasRouter.get('/summary', requireSectionAccess('Finanzas', 'Resumen', 'view'), controller.getSummary)

// Cuentas Bancarias y Cajas
finanzasRouter.get(
  '/bank-accounts',
  requireSectionAccess('Finanzas', 'Resumen', 'view'),
  controller.listBankAccounts
)
finanzasRouter.get(
  '/bank-accounts/external/:externalSource/:externalId',
  requireSectionAccess('Finanzas', 'Resumen', 'view'),
  controller.getBankAccountByExternal
)
finanzasRouter.get(
  '/bank-accounts/:id',
  requireSectionAccess('Finanzas', 'Resumen', 'view'),
  controller.getBankAccountById
)
finanzasRouter.post(
  '/bank-accounts',
  requireSectionAccess('Finanzas', 'Resumen', 'create'),
  controller.createBankAccount
)
finanzasRouter.put(
  '/bank-accounts/:id',
  requireSectionAccess('Finanzas', 'Resumen', 'edit'),
  controller.updateBankAccount
)
finanzasRouter.patch(
  '/bank-accounts/:id',
  requireSectionAccess('Finanzas', 'Resumen', 'edit'),
  controller.updateBankAccount
)
finanzasRouter.patch(
  '/bank-accounts/:id/pack-values',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'edit'),
  controller.updateBankAccountPackValues
)
finanzasRouter.delete(
  '/bank-accounts/:id',
  requireSectionAccess('Finanzas', 'Resumen', 'full'),
  controller.deleteBankAccount
)

// Cobros (Cuentas por Cobrar / CxC)
finanzasRouter.get(
  '/receivables',
  requireSectionAccess('Finanzas', 'Cobros', 'view'),
  controller.listReceivables
)
finanzasRouter.get(
  '/receivables/external/:externalSource/:externalId',
  requireSectionAccess('Finanzas', 'Cobros', 'view'),
  controller.getReceivableByExternal
)
finanzasRouter.get(
  '/receivables/:id',
  requireSectionAccess('Finanzas', 'Cobros', 'view'),
  controller.getReceivableById
)
finanzasRouter.post(
  '/receivables',
  requireSectionAccess('Finanzas', 'Cobros', 'create'),
  controller.createReceivable
)
finanzasRouter.put(
  '/receivables/:id',
  requireSectionAccess('Finanzas', 'Cobros', 'edit'),
  controller.updateReceivable
)
finanzasRouter.patch(
  '/receivables/:id',
  requireSectionAccess('Finanzas', 'Cobros', 'edit'),
  controller.updateReceivable
)
finanzasRouter.post(
  '/receivables/:id/collect',
  requireSectionAccess('Finanzas', 'Cobros', 'edit'),
  controller.collectReceivable
)
finanzasRouter.delete(
  '/receivables/:id',
  requireSectionAccess('Finanzas', 'Cobros', 'full'),
  controller.deleteReceivable
)

// Pagos (Cuentas por Pagar / CxP)
finanzasRouter.get(
  '/payables',
  requireSectionAccess('Finanzas', 'Pagos', 'view'),
  controller.listPayables
)
finanzasRouter.get(
  '/payables/external/:externalSource/:externalId',
  requireSectionAccess('Finanzas', 'Pagos', 'view'),
  controller.getPayableByExternal
)
finanzasRouter.get(
  '/payables/:id',
  requireSectionAccess('Finanzas', 'Pagos', 'view'),
  controller.getPayableById
)
finanzasRouter.post(
  '/payables',
  requireSectionAccess('Finanzas', 'Pagos', 'create'),
  controller.createPayable
)
finanzasRouter.put(
  '/payables/:id',
  requireSectionAccess('Finanzas', 'Pagos', 'edit'),
  controller.updatePayable
)
finanzasRouter.patch(
  '/payables/:id',
  requireSectionAccess('Finanzas', 'Pagos', 'edit'),
  controller.updatePayable
)
finanzasRouter.post(
  '/payables/:id/pay',
  requireSectionAccess('Finanzas', 'Pagos', 'edit'),
  controller.payPayable
)
finanzasRouter.delete(
  '/payables/:id',
  requireSectionAccess('Finanzas', 'Pagos', 'full'),
  controller.deletePayable
)

// Bitácora de Transacciones de Tesorería
finanzasRouter.get(
  '/transactions',
  requireSectionAccess('Finanzas', 'Resumen', 'view'),
  controller.listTransactions
)
finanzasRouter.get(
  '/transactions/external/:externalSource/:externalId',
  requireSectionAccess('Finanzas', 'Resumen', 'view'),
  controller.getTransactionByExternal
)
finanzasRouter.get(
  '/transactions/:id',
  requireSectionAccess('Finanzas', 'Resumen', 'view'),
  controller.getTransactionById
)
finanzasRouter.post(
  '/transactions',
  requireSectionAccess('Finanzas', 'Resumen', 'create'),
  controller.createTransaction
)

// Pagos Bancarios Electrónicos (EBP) -> Formatos y Lotes
finanzasRouter.get(
  '/ebp/packs',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'view'),
  controller.listEbpPacks
)
finanzasRouter.get(
  '/ebp/packs/:id',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'view'),
  controller.getEbpPackById
)
finanzasRouter.post(
  '/ebp/packs',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'create'),
  controller.createEbpPack
)
finanzasRouter.put(
  '/ebp/packs/:id',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'edit'),
  controller.updateEbpPack
)
finanzasRouter.patch(
  '/ebp/packs/:id',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'edit'),
  controller.updateEbpPack
)
finanzasRouter.post(
  '/ebp/packs/:id/install',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'edit'),
  controller.installEbpPack
)
finanzasRouter.post(
  '/ebp/packs/:id/uninstall',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'edit'),
  controller.uninstallEbpPack
)
finanzasRouter.delete(
  '/ebp/packs/:id',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'full'),
  controller.deleteEbpPack
)

finanzasRouter.get(
  '/ebp/batches',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'view'),
  controller.listEbpBatches
)
finanzasRouter.get(
  '/ebp/batches/external/:externalSource/:externalId',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'view'),
  controller.getEbpBatchByExternal
)
finanzasRouter.get(
  '/ebp/batches/:id',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'view'),
  controller.getEbpBatchById
)
finanzasRouter.post(
  '/ebp/batches',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'create'),
  controller.createEbpBatch
)
finanzasRouter.post(
  '/ebp/batches/:id/apply',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'edit'),
  controller.applyEbpBatch
)
finanzasRouter.post(
  '/ebp/batches/:id/reject',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'edit'),
  controller.rejectEbpBatch
)
finanzasRouter.delete(
  '/ebp/batches/:id',
  requireSectionAccess('Finanzas', 'Pagos Bancarios', 'full'),
  controller.deleteEbpBatch
)

// Cuentas Contables
finanzasRouter.get(
  '/chart-accounts',
  requireSectionAccess('Finanzas', 'Cuentas contables', 'view'),
  controller.listChartAccounts
)
finanzasRouter.get(
  '/chart-accounts/summary',
  requireSectionAccess('Finanzas', 'Cuentas contables', 'view'),
  controller.getChartAccountsSummary
)
finanzasRouter.get(
  '/chart-accounts/external/:externalSource/:externalId',
  requireSectionAccess('Finanzas', 'Cuentas contables', 'view'),
  controller.getChartAccountByExternal
)
finanzasRouter.get(
  '/chart-accounts/:id',
  requireSectionAccess('Finanzas', 'Cuentas contables', 'view'),
  controller.getChartAccountById
)
finanzasRouter.post(
  '/chart-accounts',
  requireSectionAccess('Finanzas', 'Cuentas contables', 'create'),
  controller.createChartAccount
)
finanzasRouter.put(
  '/chart-accounts/:id',
  requireSectionAccess('Finanzas', 'Cuentas contables', 'edit'),
  controller.updateChartAccount
)
finanzasRouter.patch(
  '/chart-accounts/:id',
  requireSectionAccess('Finanzas', 'Cuentas contables', 'edit'),
  controller.updateChartAccount
)
finanzasRouter.delete(
  '/chart-accounts/:id',
  requireSectionAccess('Finanzas', 'Cuentas contables', 'full'),
  controller.deleteChartAccount
)
