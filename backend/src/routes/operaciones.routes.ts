import { Router } from 'express'
import { OperacionesController } from '../controllers/operaciones.controller.ts'
import { authenticateTenantMiddleware, requireSectionAccess } from '../middlewares/tenantAuth.ts'

export const operacionesRouter = Router()
const controller = new OperacionesController()

operacionesRouter.use(authenticateTenantMiddleware)

// IMPORTANT: Specific `/external/...` routes MUST be registered BEFORE `/:id` routes.

// Resumen de Operaciones
operacionesRouter.get('/summary', requireSectionAccess('Operaciones', 'Resumen', 'view'), controller.getSummary)

// Almacenes
operacionesRouter.get(
  '/warehouses',
  requireSectionAccess('Operaciones', 'Inventario', 'view'),
  controller.listWarehouses
)
operacionesRouter.get(
  '/warehouses/external/:externalSource/:externalId',
  requireSectionAccess('Operaciones', 'Inventario', 'view'),
  controller.getWarehouseByExternal
)
operacionesRouter.get(
  '/warehouses/:id',
  requireSectionAccess('Operaciones', 'Inventario', 'view'),
  controller.getWarehouseById
)
operacionesRouter.post(
  '/warehouses',
  requireSectionAccess('Operaciones', 'Inventario', 'create'),
  controller.createWarehouse
)
operacionesRouter.put(
  '/warehouses/:id',
  requireSectionAccess('Operaciones', 'Inventario', 'edit'),
  controller.updateWarehouse
)
operacionesRouter.patch(
  '/warehouses/:id',
  requireSectionAccess('Operaciones', 'Inventario', 'edit'),
  controller.updateWarehouse
)
operacionesRouter.delete(
  '/warehouses/:id',
  requireSectionAccess('Operaciones', 'Inventario', 'full'),
  controller.deleteWarehouse
)

// Inventario
operacionesRouter.get(
  '/inventory',
  requireSectionAccess('Operaciones', 'Inventario', 'view'),
  controller.listInventory
)
operacionesRouter.get(
  '/inventory/external/:externalSource/:externalId',
  requireSectionAccess('Operaciones', 'Inventario', 'view'),
  controller.getInventoryByExternal
)
operacionesRouter.get(
  '/inventory/:id',
  requireSectionAccess('Operaciones', 'Inventario', 'view'),
  controller.getInventoryById
)
operacionesRouter.post(
  '/inventory',
  requireSectionAccess('Operaciones', 'Inventario', 'create'),
  controller.createInventory
)
operacionesRouter.put(
  '/inventory/:id',
  requireSectionAccess('Operaciones', 'Inventario', 'edit'),
  controller.updateInventory
)
operacionesRouter.patch(
  '/inventory/:id',
  requireSectionAccess('Operaciones', 'Inventario', 'edit'),
  controller.updateInventory
)
operacionesRouter.post(
  '/inventory/:id/adjust',
  requireSectionAccess('Operaciones', 'Inventario', 'edit'),
  controller.adjustInventoryStock
)
operacionesRouter.patch(
  '/inventory/:id/threshold',
  requireSectionAccess('Operaciones', 'Inventario', 'edit'),
  controller.updateInventoryThreshold
)
operacionesRouter.delete(
  '/inventory/:id',
  requireSectionAccess('Operaciones', 'Inventario', 'full'),
  controller.deleteInventory
)

// Movimientos / Kardex
operacionesRouter.get(
  '/movements',
  requireSectionAccess('Operaciones', 'Inventario', 'view'),
  controller.listMovements
)
operacionesRouter.get(
  '/movements/external/:externalSource/:externalId',
  requireSectionAccess('Operaciones', 'Inventario', 'view'),
  controller.getMovementByExternal
)
operacionesRouter.get(
  '/movements/:id',
  requireSectionAccess('Operaciones', 'Inventario', 'view'),
  controller.getMovementById
)
operacionesRouter.post(
  '/movements',
  requireSectionAccess('Operaciones', 'Inventario', 'create'),
  controller.createMovement
)

// Traslados entre Almacenes
operacionesRouter.get(
  '/transfers',
  requireSectionAccess('Operaciones', 'Traslados', 'view'),
  controller.listTransfers
)
operacionesRouter.get(
  '/transfers/external/:externalSource/:externalId',
  requireSectionAccess('Operaciones', 'Traslados', 'view'),
  controller.getTransferByExternal
)
operacionesRouter.get(
  '/transfers/:id',
  requireSectionAccess('Operaciones', 'Traslados', 'view'),
  controller.getTransferById
)
operacionesRouter.post(
  '/transfers',
  requireSectionAccess('Operaciones', 'Traslados', 'create'),
  controller.createTransfer
)
operacionesRouter.post(
  '/transfers/:id/complete',
  requireSectionAccess('Operaciones', 'Traslados', 'edit'),
  controller.completeTransfer
)
operacionesRouter.post(
  '/transfers/:id/cancel',
  requireSectionAccess('Operaciones', 'Traslados', 'edit'),
  controller.cancelTransfer
)
operacionesRouter.delete(
  '/transfers/:id',
  requireSectionAccess('Operaciones', 'Traslados', 'full'),
  controller.deleteTransfer
)

// Compras operativas (recepción de órdenes en Operaciones -> Compras)
operacionesRouter.get(
  '/purchases',
  requireSectionAccess('Operaciones', 'Compras', 'view'),
  controller.listPurchases
)
operacionesRouter.get(
  '/purchases/:id',
  requireSectionAccess('Operaciones', 'Compras', 'view'),
  controller.getPurchaseById
)
operacionesRouter.post(
  '/purchases/:id/receive',
  requireSectionAccess('Operaciones', 'Compras', 'edit'),
  controller.receivePurchaseOrder
)

// Entregas / Embarques
operacionesRouter.get(
  '/shipments',
  requireSectionAccess('Operaciones', 'Entregas', 'view'),
  controller.listShipments
)
operacionesRouter.get(
  '/shipments/external/:externalSource/:externalId',
  requireSectionAccess('Operaciones', 'Entregas', 'view'),
  controller.getShipmentByExternal
)
operacionesRouter.get(
  '/shipments/:id',
  requireSectionAccess('Operaciones', 'Entregas', 'view'),
  controller.getShipmentById
)
operacionesRouter.post(
  '/shipments',
  requireSectionAccess('Operaciones', 'Entregas', 'create'),
  controller.createShipment
)
operacionesRouter.put(
  '/shipments/:id',
  requireSectionAccess('Operaciones', 'Entregas', 'edit'),
  controller.updateShipment
)
operacionesRouter.patch(
  '/shipments/:id',
  requireSectionAccess('Operaciones', 'Entregas', 'edit'),
  controller.updateShipment
)
operacionesRouter.patch(
  '/shipments/:id/status',
  requireSectionAccess('Operaciones', 'Entregas', 'edit'),
  controller.updateShipmentStatus
)
operacionesRouter.delete(
  '/shipments/:id',
  requireSectionAccess('Operaciones', 'Entregas', 'full'),
  controller.deleteShipment
)
