import { Router } from 'express'
import { CrmController } from '../controllers/crm.controller.ts'
import { authenticateTenantMiddleware, requireSectionAccess } from '../middlewares/tenantAuth.ts'
import { empleadoRouter } from './empleado.routes.ts'

export const crmRouter = Router()
const controller = new CrmController()

crmRouter.use('/employees', empleadoRouter)
crmRouter.use(authenticateTenantMiddleware)

// Summary
crmRouter.get('/summary', requireSectionAccess('CRM', 'Resumen', 'view'), controller.getSummary)

// Customers
crmRouter.get('/customers', requireSectionAccess('CRM', 'Clientes', 'view'), controller.listClients)
crmRouter.get('/customers/:id', requireSectionAccess('CRM', 'Clientes', 'view'), controller.getClient)
crmRouter.post('/customers', requireSectionAccess('CRM', 'Clientes', 'create'), controller.createClient)
crmRouter.put('/customers/:id', requireSectionAccess('CRM', 'Clientes', 'edit'), controller.updateClient)
crmRouter.patch('/customers/:id', requireSectionAccess('CRM', 'Clientes', 'edit'), controller.updateClient)
crmRouter.delete('/customers/:id', requireSectionAccess('CRM', 'Clientes', 'full'), controller.deleteClient)

// Vendors
crmRouter.get('/vendors', requireSectionAccess('CRM', 'Proveedores', 'view'), controller.listVendors)
crmRouter.get('/vendors/:id', requireSectionAccess('CRM', 'Proveedores', 'view'), controller.getVendor)
crmRouter.post('/vendors', requireSectionAccess('CRM', 'Proveedores', 'create'), controller.createVendor)
crmRouter.put('/vendors/:id', requireSectionAccess('CRM', 'Proveedores', 'edit'), controller.updateVendor)
crmRouter.patch('/vendors/:id', requireSectionAccess('CRM', 'Proveedores', 'edit'), controller.updateVendor)
crmRouter.delete('/vendors/:id', requireSectionAccess('CRM', 'Proveedores', 'full'), controller.deleteVendor)

// Supplier Bank Accounts (nested & flat routes)
crmRouter.get(
  '/vendors/:vendorId/bank-accounts',
  requireSectionAccess('CRM', 'Proveedores', 'view'),
  controller.listSupplierBankAccounts
)
crmRouter.post(
  '/vendors/:vendorId/bank-accounts',
  requireSectionAccess('CRM', 'Proveedores', 'create'),
  controller.createSupplierBankAccount
)
crmRouter.get(
  '/supplier-bank-accounts',
  requireSectionAccess('CRM', 'Proveedores', 'view'),
  controller.listSupplierBankAccounts
)
crmRouter.get(
  '/supplier-bank-accounts/:id',
  requireSectionAccess('CRM', 'Proveedores', 'view'),
  controller.getSupplierBankAccount
)
crmRouter.post(
  '/supplier-bank-accounts',
  requireSectionAccess('CRM', 'Proveedores', 'create'),
  controller.createSupplierBankAccount
)
crmRouter.put(
  '/supplier-bank-accounts/:id',
  requireSectionAccess('CRM', 'Proveedores', 'edit'),
  controller.updateSupplierBankAccount
)
crmRouter.patch(
  '/supplier-bank-accounts/:id',
  requireSectionAccess('CRM', 'Proveedores', 'edit'),
  controller.updateSupplierBankAccount
)
crmRouter.delete(
  '/supplier-bank-accounts/:id',
  requireSectionAccess('CRM', 'Proveedores', 'full'),
  controller.deleteSupplierBankAccount
)

// Payroll Runs (Nómina)
crmRouter.get('/payroll', requireSectionAccess('CRM', 'Nómina', 'view'), controller.listPayrollRuns)
crmRouter.get('/payroll/:id', requireSectionAccess('CRM', 'Nómina', 'view'), controller.getPayrollRun)
crmRouter.post('/payroll', requireSectionAccess('CRM', 'Nómina', 'create'), controller.createPayrollRun)
crmRouter.put('/payroll/:id', requireSectionAccess('CRM', 'Nómina', 'edit'), controller.updatePayrollRun)
crmRouter.patch('/payroll/:id', requireSectionAccess('CRM', 'Nómina', 'edit'), controller.updatePayrollRun)
crmRouter.post('/payroll/:id/approve', requireSectionAccess('CRM', 'Nómina', 'edit'), controller.approvePayrollRun)
crmRouter.post('/payroll/:id/pay', requireSectionAccess('CRM', 'Nómina', 'edit'), controller.payPayrollRun)
crmRouter.delete('/payroll/:id', requireSectionAccess('CRM', 'Nómina', 'full'), controller.deletePayrollRun)

// Opportunities
crmRouter.get('/opportunities', requireSectionAccess('CRM', 'Oportunidades', 'view'), controller.listOpportunities)
crmRouter.get('/opportunities/:id', requireSectionAccess('CRM', 'Oportunidades', 'view'), controller.getOpportunity)
crmRouter.post('/opportunities', requireSectionAccess('CRM', 'Oportunidades', 'create'), controller.createOpportunity)
crmRouter.put('/opportunities/:id', requireSectionAccess('CRM', 'Oportunidades', 'edit'), controller.updateOpportunity)
crmRouter.patch('/opportunities/:id', requireSectionAccess('CRM', 'Oportunidades', 'edit'), controller.updateOpportunity)
crmRouter.delete('/opportunities/:id', requireSectionAccess('CRM', 'Oportunidades', 'full'), controller.deleteOpportunity)

// Activities
crmRouter.get('/activities', requireSectionAccess('CRM', 'Actividades', 'view'), controller.listActivities)
crmRouter.get('/activities/:id', requireSectionAccess('CRM', 'Actividades', 'view'), controller.getActivity)
crmRouter.post('/activities', requireSectionAccess('CRM', 'Actividades', 'create'), controller.createActivity)
crmRouter.put('/activities/:id', requireSectionAccess('CRM', 'Actividades', 'edit'), controller.updateActivity)
crmRouter.patch('/activities/:id', requireSectionAccess('CRM', 'Actividades', 'edit'), controller.updateActivity)
crmRouter.delete('/activities/:id', requireSectionAccess('CRM', 'Actividades', 'full'), controller.deleteActivity)
