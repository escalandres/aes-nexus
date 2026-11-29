import { Router } from 'express'
import { CompraController } from '../controllers/compra.controller.ts'
import { authenticateTenantMiddleware, requireSectionAccess } from '../middlewares/tenantAuth.ts'

export const compraRouter = Router()
const controller = new CompraController()

compraRouter.use(authenticateTenantMiddleware)

// IMPORTANT: Specific section sub-routes must come BEFORE root `/:id` routes.

// Resumen
compraRouter.get('/summary', requireSectionAccess('Compras', 'Resumen', 'view'), controller.getSummary)

// Requisiciones
compraRouter.get(
  '/requisitions',
  requireSectionAccess('Compras', 'Requisiciones', 'view'),
  controller.listRequisitions
)
compraRouter.get(
  '/requisitions/:id',
  requireSectionAccess('Compras', 'Requisiciones', 'view'),
  controller.getRequisitionById
)
compraRouter.post(
  '/requisitions',
  requireSectionAccess('Compras', 'Requisiciones', 'create'),
  controller.createRequisition
)
compraRouter.put(
  '/requisitions/:id',
  requireSectionAccess('Compras', 'Requisiciones', 'edit'),
  controller.updateRequisition
)
compraRouter.patch(
  '/requisitions/:id',
  requireSectionAccess('Compras', 'Requisiciones', 'edit'),
  controller.updateRequisition
)
compraRouter.patch(
  '/requisitions/:id/status',
  requireSectionAccess('Compras', 'Requisiciones', 'edit'),
  controller.updateRequisitionStatus
)
compraRouter.post(
  '/requisitions/:id/convert-to-order',
  requireSectionAccess('Compras', 'Órdenes de compra', 'create'),
  controller.convertRequisitionToOrder
)
compraRouter.delete(
  '/requisitions/:id',
  requireSectionAccess('Compras', 'Requisiciones', 'full'),
  controller.deleteRequisition
)

// Recepciones de Mercancía
compraRouter.get(
  '/receptions',
  requireSectionAccess('Compras', 'Recepciones', 'view'),
  controller.listReceptions
)
compraRouter.get(
  '/receptions/:id',
  requireSectionAccess('Compras', 'Recepciones', 'view'),
  controller.getReceptionById
)
compraRouter.post(
  '/receptions',
  requireSectionAccess('Compras', 'Recepciones', 'create'),
  controller.createReception
)
compraRouter.delete(
  '/receptions/:id',
  requireSectionAccess('Compras', 'Recepciones', 'full'),
  controller.deleteReception
)

// Facturas de Proveedor (CXP)
compraRouter.get(
  '/bills',
  requireSectionAccess('Compras', 'Facturas', 'view'),
  controller.listBills
)
compraRouter.get(
  '/bills/:id',
  requireSectionAccess('Compras', 'Facturas', 'view'),
  controller.getBillById
)
compraRouter.post(
  '/bills',
  requireSectionAccess('Compras', 'Facturas', 'create'),
  controller.createBill
)
compraRouter.put(
  '/bills/:id',
  requireSectionAccess('Compras', 'Facturas', 'edit'),
  controller.updateBill
)
compraRouter.patch(
  '/bills/:id',
  requireSectionAccess('Compras', 'Facturas', 'edit'),
  controller.updateBill
)
compraRouter.post(
  '/bills/:id/cancel',
  requireSectionAccess('Compras', 'Facturas', 'edit'),
  controller.cancelBill
)
compraRouter.delete(
  '/bills/:id',
  requireSectionAccess('Compras', 'Facturas', 'full'),
  controller.deleteBill
)

// Devoluciones a Proveedor
compraRouter.get(
  '/returns',
  requireSectionAccess('Compras', 'Devoluciones', 'view'),
  controller.listSupplierReturns
)
compraRouter.get(
  '/returns/:id',
  requireSectionAccess('Compras', 'Devoluciones', 'view'),
  controller.getSupplierReturnById
)
compraRouter.post(
  '/returns',
  requireSectionAccess('Compras', 'Devoluciones', 'create'),
  controller.createSupplierReturn
)
compraRouter.put(
  '/returns/:id',
  requireSectionAccess('Compras', 'Devoluciones', 'edit'),
  controller.updateSupplierReturn
)
compraRouter.patch(
  '/returns/:id',
  requireSectionAccess('Compras', 'Devoluciones', 'edit'),
  controller.updateSupplierReturn
)
compraRouter.post(
  '/returns/:id/transition',
  requireSectionAccess('Compras', 'Devoluciones', 'edit'),
  controller.transitionSupplierReturn
)
compraRouter.delete(
  '/returns/:id',
  requireSectionAccess('Compras', 'Devoluciones', 'full'),
  controller.deleteSupplierReturn
)

// Órdenes de compra (aliases bajo /orders para simetría con /sales/orders + rutas raíz legacy)
compraRouter.get(
  '/orders',
  requireSectionAccess('Compras', 'Órdenes de compra', 'view'),
  controller.list
)
compraRouter.get(
  '/orders/external/:externalSource/:externalId',
  requireSectionAccess('Compras', 'Órdenes de compra', 'view'),
  controller.getByExternal
)
compraRouter.get(
  '/orders/:id',
  requireSectionAccess('Compras', 'Órdenes de compra', 'view'),
  controller.getById
)
compraRouter.post(
  '/orders',
  requireSectionAccess('Compras', 'Órdenes de compra', 'create'),
  controller.create
)
compraRouter.put(
  '/orders/:id',
  requireSectionAccess('Compras', 'Órdenes de compra', 'edit'),
  controller.update
)
compraRouter.patch(
  '/orders/:id',
  requireSectionAccess('Compras', 'Órdenes de compra', 'edit'),
  controller.update
)
compraRouter.patch(
  '/orders/:id/status',
  requireSectionAccess('Compras', 'Órdenes de compra', 'edit'),
  controller.updateStatus
)
compraRouter.post(
  '/orders/:id/convert-to-bill',
  requireSectionAccess('Compras', 'Facturas', 'create'),
  controller.createBillFromOrder
)
compraRouter.delete(
  '/orders/:id',
  requireSectionAccess('Compras', 'Órdenes de compra', 'full'),
  controller.delete
)

// Rutas raíz de Órdenes de compra (retrocompatibilidad con /api/v1/compras)
compraRouter.get('/', requireSectionAccess('Compras', 'Órdenes de compra', 'view'), controller.list)
compraRouter.get(
  '/external/:externalSource/:externalId',
  requireSectionAccess('Compras', 'Órdenes de compra', 'view'),
  controller.getByExternal
)
compraRouter.get('/:id', requireSectionAccess('Compras', 'Órdenes de compra', 'view'), controller.getById)
compraRouter.post('/', requireSectionAccess('Compras', 'Órdenes de compra', 'create'), controller.create)
compraRouter.put('/:id', requireSectionAccess('Compras', 'Órdenes de compra', 'edit'), controller.update)
compraRouter.patch('/:id', requireSectionAccess('Compras', 'Órdenes de compra', 'edit'), controller.update)
compraRouter.patch('/:id/status', requireSectionAccess('Compras', 'Órdenes de compra', 'edit'), controller.updateStatus)
compraRouter.post(
  '/:id/convert-to-bill',
  requireSectionAccess('Compras', 'Facturas', 'create'),
  controller.createBillFromOrder
)
compraRouter.delete('/:id', requireSectionAccess('Compras', 'Órdenes de compra', 'full'), controller.delete)
