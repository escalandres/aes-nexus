import { Router } from 'express'
import { SalesController } from '../controllers/sales.controller.ts'
import { authenticateTenantMiddleware, requireSectionAccess } from '../middlewares/tenantAuth.ts'

export const salesRouter = Router()
const controller = new SalesController()

salesRouter.use(authenticateTenantMiddleware)

// Resumen de Ventas
salesRouter.get('/summary', requireSectionAccess('Ventas', 'Resumen', 'view'), controller.getSummary)

// Catálogo
salesRouter.get('/catalog', requireSectionAccess('Ventas', 'Catálogo', 'view'), controller.listCatalog)
salesRouter.get('/catalog/:id', requireSectionAccess('Ventas', 'Catálogo', 'view'), controller.getCatalogItem)
salesRouter.post('/catalog', requireSectionAccess('Ventas', 'Catálogo', 'create'), controller.createCatalogItem)
salesRouter.put('/catalog/:id', requireSectionAccess('Ventas', 'Catálogo', 'edit'), controller.updateCatalogItem)
salesRouter.patch('/catalog/:id', requireSectionAccess('Ventas', 'Catálogo', 'edit'), controller.updateCatalogItem)
salesRouter.delete('/catalog/:id', requireSectionAccess('Ventas', 'Catálogo', 'full'), controller.deleteCatalogItem)

// Cotizaciones
salesRouter.get('/quotes', requireSectionAccess('Ventas', 'Cotizaciones', 'view'), controller.listQuotes)
salesRouter.get('/quotes/:id', requireSectionAccess('Ventas', 'Cotizaciones', 'view'), controller.getQuote)
salesRouter.post('/quotes', requireSectionAccess('Ventas', 'Cotizaciones', 'create'), controller.createQuote)
salesRouter.put('/quotes/:id', requireSectionAccess('Ventas', 'Cotizaciones', 'edit'), controller.updateQuote)
salesRouter.patch('/quotes/:id', requireSectionAccess('Ventas', 'Cotizaciones', 'edit'), controller.updateQuote)
salesRouter.patch(
  '/quotes/:id/status',
  requireSectionAccess('Ventas', 'Cotizaciones', 'edit'),
  controller.updateQuoteStatus
)
salesRouter.post(
  '/quotes/:id/convert-to-order',
  requireSectionAccess('Ventas', 'Pedidos', 'create'),
  controller.convertQuoteToOrder
)
salesRouter.delete('/quotes/:id', requireSectionAccess('Ventas', 'Cotizaciones', 'full'), controller.deleteQuote)

// Pedidos
salesRouter.get('/orders', requireSectionAccess('Ventas', 'Pedidos', 'view'), controller.listOrders)
salesRouter.get('/orders/:id', requireSectionAccess('Ventas', 'Pedidos', 'view'), controller.getOrder)
salesRouter.post('/orders', requireSectionAccess('Ventas', 'Pedidos', 'create'), controller.createOrder)
salesRouter.put('/orders/:id', requireSectionAccess('Ventas', 'Pedidos', 'edit'), controller.updateOrder)
salesRouter.patch('/orders/:id', requireSectionAccess('Ventas', 'Pedidos', 'edit'), controller.updateOrder)
salesRouter.patch(
  '/orders/:id/status',
  requireSectionAccess('Ventas', 'Pedidos', 'edit'),
  controller.updateOrderStatus
)
salesRouter.post(
  '/orders/:id/convert-to-invoice',
  requireSectionAccess('Ventas', 'Facturas', 'create'),
  controller.convertOrderToInvoice
)
salesRouter.delete('/orders/:id', requireSectionAccess('Ventas', 'Pedidos', 'full'), controller.deleteOrder)

// Facturas
salesRouter.get('/invoices', requireSectionAccess('Ventas', 'Facturas', 'view'), controller.listInvoices)
salesRouter.get('/invoices/:id', requireSectionAccess('Ventas', 'Facturas', 'view'), controller.getInvoice)
salesRouter.post('/invoices', requireSectionAccess('Ventas', 'Facturas', 'create'), controller.createInvoice)
salesRouter.put('/invoices/:id', requireSectionAccess('Ventas', 'Facturas', 'edit'), controller.updateInvoice)
salesRouter.patch('/invoices/:id', requireSectionAccess('Ventas', 'Facturas', 'edit'), controller.updateInvoice)
salesRouter.post('/invoices/:id/stamp', requireSectionAccess('Ventas', 'Facturas', 'edit'), controller.stampInvoice)
salesRouter.post('/invoices/:id/cancel', requireSectionAccess('Ventas', 'Facturas', 'edit'), controller.cancelInvoice)
salesRouter.delete('/invoices/:id', requireSectionAccess('Ventas', 'Facturas', 'full'), controller.deleteInvoice)

// Devoluciones de Clientes
salesRouter.get('/returns', requireSectionAccess('Ventas', 'Devoluciones', 'view'), controller.listCustomerReturns)
salesRouter.get('/returns/:id', requireSectionAccess('Ventas', 'Devoluciones', 'view'), controller.getCustomerReturn)
salesRouter.post('/returns', requireSectionAccess('Ventas', 'Devoluciones', 'create'), controller.createCustomerReturn)
salesRouter.put('/returns/:id', requireSectionAccess('Ventas', 'Devoluciones', 'edit'), controller.updateCustomerReturn)
salesRouter.patch(
  '/returns/:id',
  requireSectionAccess('Ventas', 'Devoluciones', 'edit'),
  controller.updateCustomerReturn
)
salesRouter.post(
  '/returns/:id/transition',
  requireSectionAccess('Ventas', 'Devoluciones', 'edit'),
  controller.transitionCustomerReturn
)
salesRouter.delete(
  '/returns/:id',
  requireSectionAccess('Ventas', 'Devoluciones', 'full'),
  controller.deleteCustomerReturn
)
