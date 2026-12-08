import type { Request, Response } from 'express'
import { z } from 'zod'
import { CrmService } from '../services/crm.service.ts'
import { externalReferenceInputSchema, parsePaginationQuery } from '../validators/common.validator.ts'

const addressSchema = z.object({
  id: z.string().max(64).optional(),
  street: z.string().max(200).optional(),
  colony: z.string().max(140).optional(),
  city: z.string().max(120).optional(),
  state: z.string().max(120).optional(),
  zipCode: z.string().max(20).optional(),
  country: z.string().min(2).max(8).optional(),
  isShipping: z.boolean().optional(),
  isBilling: z.boolean().optional(),
})

const isoCurrencyField = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'El código de moneda debe seguir el formato ISO-4217 de 3 letras.')

const createClientSchema = externalReferenceInputSchema.extend({
  clientCode: z.string().max(40).nullable().optional(),
  entityType: z.enum(['company', 'individual']).optional(),
  company: z.string().trim().min(1).max(180),
  name: z.string().trim().min(1).max(150),
  email: z.string().trim().email().max(180),
  phone: z.string().max(40).optional(),
  rfc: z.string().max(24).nullable().optional(),
  status: z.enum(['Activo', 'Prospecto', 'Inactivo']).optional(),
  country: z.string().min(2).max(8).optional(),
  currency: isoCurrencyField.optional(),
  paymentTerms: z.enum(['Contado', 'Crédito 15 días', 'Crédito 30 días', 'Crédito 60 días']).optional(),
  city: z.string().max(120).nullable().optional(),
  state: z.string().max(120).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  addresses: z.array(addressSchema).optional(),
})

const updateClientSchema = createClientSchema.partial()

const supplierSubsidiaryAssignmentSchema = z.object({
  subsidiaryId: z.string().uuid(),
  isPrimary: z.boolean().optional(),
  localTaxId: z.string().trim().max(32).nullable().optional(),
  currency: isoCurrencyField.nullable().optional(),
  paymentTerms: z
    .enum(['Contado', 'Crédito 15 días', 'Crédito 30 días', 'Crédito 60 días'])
    .nullable()
    .optional(),
  notes: z.string().trim().max(200).nullable().optional(),
})

const createVendorSchema = externalReferenceInputSchema.extend({
  vendorCode: z.string().max(40).nullable().optional(),
  entityType: z.enum(['company', 'individual']).optional(),
  company: z.string().trim().min(1).max(180),
  name: z.string().trim().min(1).max(150),
  email: z.string().trim().email().max(180),
  phone: z.string().max(40).optional(),
  rfc: z.string().max(24).nullable().optional(),
  category: z.string().max(80).nullable().optional(),
  status: z.enum(['Activo', 'Inactivo']).optional(),
  country: z.string().min(2).max(8).optional(),
  currency: isoCurrencyField.optional(),
  paymentTerms: z.enum(['Contado', 'Crédito 15 días', 'Crédito 30 días', 'Crédito 60 días']).optional(),
  notes: z.string().max(2000).nullable().optional(),
  subsidiaryId: z.string().uuid().nullable().optional(),
  additionalSubsidiaryIds: z.array(z.string().uuid()).max(50).optional(),
  subsidiaryAssignments: z.array(supplierSubsidiaryAssignmentSchema).max(50).optional(),
  addresses: z.array(addressSchema).optional(),
})

const updateVendorSchema = createVendorSchema.partial()

const createSupplierBankAccountSchema = externalReferenceInputSchema.extend({
  supplierId: z.string().min(1).max(80).optional(),
  alias: z.string().trim().min(1).max(120),
  bankName: z.string().trim().min(1).max(120),
  clabe: z.string().max(32).nullable().optional(),
  accountNumber: z.string().max(40).nullable().optional(),
  currency: isoCurrencyField.optional(),
  defaultReference: z.string().max(120).nullable().optional(),
  isDefault: z.boolean().optional(),
  bankPackValues: z.record(z.string(), z.unknown()).nullable().optional(),
})

const updateSupplierBankAccountSchema = createSupplierBankAccountSchema.partial()

const payrollReceiptSchema = z.object({
  id: z.string().max(64).optional(),
  employeeId: z.string().min(1).max(80),
  employeeCode: z.string().max(40).optional(),
  employeeName: z.string().trim().min(1).max(150),
  roleTitle: z.string().max(120).optional(),
  departmentName: z.string().max(120).optional(),
  primarySubsidiaryId: z.string().uuid().nullable().optional(),
  primarySubsidiaryName: z.string().max(180).nullable().optional(),
  bankName: z.string().max(100).optional(),
  clabe: z.string().max(32).optional(),
  daysWorked: z.number().min(0).max(366).optional(),
  baseGross: z.number().min(0).optional(),
  bonuses: z.number().min(0).optional(),
  isrDeduction: z.number().min(0).optional(),
  imssDeduction: z.number().min(0).optional(),
  otherDeductions: z.number().min(0).optional(),
  netPay: z.number().min(0).optional(),
})

const createPayrollSchema = externalReferenceInputSchema.extend({
  folio: z.string().trim().max(40).optional(),
  periodLabel: z.string().trim().min(1).max(160),
  frequency: z.enum(['Quincenal', 'Semanal', 'Mensual', 'Extraordinaria']).optional(),
  startDate: z.string().max(32).nullable().optional(),
  endDate: z.string().max(32).nullable().optional(),
  paymentDate: z.string().min(4).max(32),
  status: z.enum(['Borrador', 'Aprobada', 'Pagada']).optional(),
  paymentMethod: z.string().max(80).optional(),
  subsidiaryId: z.string().uuid().nullable().optional(),
  subsidiaryName: z.string().max(180).nullable().optional(),
  employeesCount: z.number().int().min(0).optional(),
  totalGross: z.number().min(0).optional(),
  totalBonuses: z.number().min(0).optional(),
  totalDeductions: z.number().min(0).optional(),
  totalNet: z.number().min(0).optional(),
  notes: z.string().max(2000).nullable().optional(),
  receipts: z.array(payrollReceiptSchema).optional(),
  bankAccountId: z.string().max(80).nullable().optional(),
  expensePolicyId: z.string().max(80).nullable().optional(),
})

const updatePayrollSchema = createPayrollSchema.partial()

const payPayrollSchema = z.object({
  bankAccountId: z.string().max(80).nullable().optional(),
  paymentDate: z.string().min(4).max(32).optional(),
  paymentMethod: z.string().max(80).optional(),
})

const createOpportunitySchema = externalReferenceInputSchema.extend({
  title: z.string().trim().min(1).max(200),
  clientId: z.string().max(80).nullable().optional(),
  company: z.string().trim().min(1).max(180).optional(),
  ownerName: z.string().trim().min(1).max(140).optional(),
  stage: z.enum(['Prospecto', 'Calificada', 'Propuesta', 'Negociación', 'Ganada', 'Perdida']).optional(),
  value: z.number().min(0).optional(),
  currency: isoCurrencyField.optional(),
  probability: z.number().int().min(0).max(100).optional(),
  expectedCloseDate: z.string().max(32).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
})

const updateOpportunitySchema = createOpportunitySchema.partial()

const createActivitySchema = externalReferenceInputSchema.extend({
  title: z.string().trim().min(1).max(200),
  relatedEntity: z.string().max(180).nullable().optional(),
  clientId: z.string().max(80).nullable().optional(),
  opportunityId: z.string().max(80).nullable().optional(),
  assignee: z.string().trim().min(1).max(140).optional(),
  dueDate: z.string().min(4).max(40),
  status: z.enum(['Pendiente', 'Completada', 'Reprogramada']).optional(),
  icon: z.string().max(40).nullable().optional(),
  tone: z.string().max(32).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
})

const updateActivitySchema = createActivitySchema.partial()

export class CrmController {
  private readonly crmService = new CrmService()

  getSummary = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.crmService.getSummary(req.tenantContext!))
  }

  // --- Clients ---
  listClients = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    res.json(await this.crmService.listClients(req.tenantContext!, query))
  }

  getClient = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.crmService.getClient(req.tenantContext!, String(req.params.id)))
  }

  createClient = async (req: Request, res: Response): Promise<void> => {
    const body = createClientSchema.parse(req.body)
    res.status(201).json(await this.crmService.createClient(req.tenantContext!, body))
  }

  updateClient = async (req: Request, res: Response): Promise<void> => {
    const body = updateClientSchema.parse(req.body)
    res.json(await this.crmService.updateClient(req.tenantContext!, String(req.params.id), body))
  }

  deleteClient = async (req: Request, res: Response): Promise<void> => {
    await this.crmService.deleteClient(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Vendors ---
  listVendors = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const rawSubId =
      typeof req.query.subsidiaryId === 'string' && req.query.subsidiaryId.trim()
        ? req.query.subsidiaryId.trim()
        : undefined
    const subsidiaryId = rawSubId ? z.string().uuid().parse(rawSubId) : undefined
    res.json(await this.crmService.listVendors(req.tenantContext!, query, subsidiaryId))
  }

  getVendor = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.crmService.getVendor(req.tenantContext!, String(req.params.id)))
  }

  createVendor = async (req: Request, res: Response): Promise<void> => {
    const body = createVendorSchema.parse(req.body)
    res.status(201).json(await this.crmService.createVendor(req.tenantContext!, body))
  }

  updateVendor = async (req: Request, res: Response): Promise<void> => {
    const body = updateVendorSchema.parse(req.body)
    res.json(await this.crmService.updateVendor(req.tenantContext!, String(req.params.id), body))
  }

  deleteVendor = async (req: Request, res: Response): Promise<void> => {
    await this.crmService.deleteVendor(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Supplier Bank Accounts ---
  listSupplierBankAccounts = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const supplierId = req.params.vendorId
      ? String(req.params.vendorId)
      : typeof req.query.supplierId === 'string' && req.query.supplierId.trim()
        ? req.query.supplierId.trim()
        : undefined
    res.json(await this.crmService.listSupplierBankAccounts(req.tenantContext!, query, supplierId))
  }

  getSupplierBankAccount = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.crmService.getSupplierBankAccount(req.tenantContext!, String(req.params.id)))
  }

  createSupplierBankAccount = async (req: Request, res: Response): Promise<void> => {
    const parsed = createSupplierBankAccountSchema.parse(req.body)
    const supplierId = req.params.vendorId ? String(req.params.vendorId) : parsed.supplierId || ''
    if (!supplierId) {
      res.status(422).json({
        error: { code: 'VALIDATION_ERROR', message: 'Debe proporcionar supplierId para la cuenta bancaria.' },
      })
      return
    }
    res.status(201).json(
      await this.crmService.createSupplierBankAccount(req.tenantContext!, {
        ...parsed,
        supplierId,
      })
    )
  }

  updateSupplierBankAccount = async (req: Request, res: Response): Promise<void> => {
    const body = updateSupplierBankAccountSchema.parse(req.body)
    res.json(await this.crmService.updateSupplierBankAccount(req.tenantContext!, String(req.params.id), body))
  }

  deleteSupplierBankAccount = async (req: Request, res: Response): Promise<void> => {
    await this.crmService.deleteSupplierBankAccount(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Payroll Runs ---
  listPayrollRuns = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const rawSubId =
      typeof req.query.subsidiaryId === 'string' && req.query.subsidiaryId.trim()
        ? req.query.subsidiaryId.trim()
        : undefined
    const subsidiaryId = rawSubId ? z.string().uuid().parse(rawSubId) : undefined
    res.json(await this.crmService.listPayrollRuns(req.tenantContext!, query, subsidiaryId))
  }

  getPayrollRun = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.crmService.getPayrollRun(req.tenantContext!, String(req.params.id)))
  }

  createPayrollRun = async (req: Request, res: Response): Promise<void> => {
    const body = createPayrollSchema.parse(req.body)
    res.status(201).json(await this.crmService.createPayrollRun(req.tenantContext!, body))
  }

  updatePayrollRun = async (req: Request, res: Response): Promise<void> => {
    const body = updatePayrollSchema.parse(req.body)
    res.json(await this.crmService.updatePayrollRun(req.tenantContext!, String(req.params.id), body))
  }

  approvePayrollRun = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.crmService.approvePayrollRun(req.tenantContext!, String(req.params.id)))
  }

  payPayrollRun = async (req: Request, res: Response): Promise<void> => {
    const body = payPayrollSchema.parse(req.body ?? {})
    res.json(await this.crmService.payPayrollRun(req.tenantContext!, String(req.params.id), body))
  }

  deletePayrollRun = async (req: Request, res: Response): Promise<void> => {
    await this.crmService.deletePayrollRun(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Opportunities ---
  listOpportunities = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const filters = {
      stage: typeof req.query.stage === 'string' && req.query.stage.trim() ? req.query.stage.trim() : undefined,
      clientId:
        typeof req.query.clientId === 'string' && req.query.clientId.trim() ? req.query.clientId.trim() : undefined,
    }
    res.json(await this.crmService.listOpportunities(req.tenantContext!, query, filters))
  }

  getOpportunity = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.crmService.getOpportunity(req.tenantContext!, String(req.params.id)))
  }

  createOpportunity = async (req: Request, res: Response): Promise<void> => {
    const body = createOpportunitySchema.parse(req.body)
    res.status(201).json(await this.crmService.createOpportunity(req.tenantContext!, body))
  }

  updateOpportunity = async (req: Request, res: Response): Promise<void> => {
    const body = updateOpportunitySchema.parse(req.body)
    res.json(await this.crmService.updateOpportunity(req.tenantContext!, String(req.params.id), body))
  }

  deleteOpportunity = async (req: Request, res: Response): Promise<void> => {
    await this.crmService.deleteOpportunity(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Activities ---
  listActivities = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const filters = {
      status: typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status.trim() : undefined,
      clientId:
        typeof req.query.clientId === 'string' && req.query.clientId.trim() ? req.query.clientId.trim() : undefined,
      opportunityId:
        typeof req.query.opportunityId === 'string' && req.query.opportunityId.trim()
          ? req.query.opportunityId.trim()
          : undefined,
    }
    res.json(await this.crmService.listActivities(req.tenantContext!, query, filters))
  }

  getActivity = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.crmService.getActivity(req.tenantContext!, String(req.params.id)))
  }

  createActivity = async (req: Request, res: Response): Promise<void> => {
    const body = createActivitySchema.parse(req.body)
    res.status(201).json(await this.crmService.createActivity(req.tenantContext!, body))
  }

  updateActivity = async (req: Request, res: Response): Promise<void> => {
    const body = updateActivitySchema.parse(req.body)
    res.json(await this.crmService.updateActivity(req.tenantContext!, String(req.params.id), body))
  }

  deleteActivity = async (req: Request, res: Response): Promise<void> => {
    await this.crmService.deleteActivity(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }
}
