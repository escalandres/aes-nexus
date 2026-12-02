import type { Request, Response } from 'express'
import { z } from 'zod'
import { GastosService } from '../services/gastos.service.ts'
import {
  externalReferenceInputSchema,
  normalizeExternalPayload,
  parsePaginationQuery,
} from '../validators/common.validator.ts'

const EXPENSE_CATEGORIES = [
  'Arrendamiento',
  'Servicios',
  'Nómina y honorarios',
  'Logística y fletes',
  'Software y herramientas',
  'Impuestos y derechos',
  'Viáticos y representación',
  'Comisiones e intereses',
] as const

const COMPANY_CATEGORIES = [
  'Gastos administrativos',
  'Gastos operativos',
  'Gastos financieros',
] as const

const EXPENSE_NATURES = [
  'Administrativo',
  'Operativo',
  'Financiero',
  'Costo de venta',
  'Impuestos',
] as const

const createExpenseSchema = externalReferenceInputSchema.extend({
  folio: z.string().trim().max(40).nullable().optional(),
  expenseDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  category: z.enum(EXPENSE_CATEGORIES),
  companyCategory: z.enum(COMPANY_CATEGORIES).optional(),
  expenseNature: z.enum(EXPENSE_NATURES).optional(),
  costBehavior: z.enum(['Fijo', 'Variable']).optional(),
  departmentId: z.string().uuid().nullable().optional(),
  departmentName: z.string().trim().max(140).nullable().optional(),
  costCenter: z.string().trim().max(40).nullable().optional(),
  locationId: z.string().uuid().nullable().optional(),
  locationName: z.string().trim().max(140).nullable().optional(),
  chartAccountId: z.string().uuid().nullable().optional(),
  accountCode: z.string().trim().max(32).nullable().optional(),
  accountName: z.string().trim().max(180).nullable().optional(),
  bankAccountId: z.string().uuid().nullable().optional(),
  bankAccountName: z.string().trim().max(180).nullable().optional(),
  description: z.string().trim().min(2).max(1000),
  beneficiary: z.string().trim().min(2).max(180),
  amount: z.number().positive(),
  tax: z.number().min(0).optional(),
  paymentMethod: z.string().trim().max(80).optional(),
  referenceDoc: z.string().trim().max(120).nullable().optional(),
  issuerRfc: z.string().trim().max(24).nullable().optional(),
  isRecurring: z.boolean().optional(),
  recurrenceId: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(1500).nullable().optional(),
})

const updateExpenseSchema = createExpenseSchema.partial()

const payExpenseSchema = z.object({
  bankAccountId: z.string().uuid().nullable().optional(),
  paymentMethod: z.string().trim().max(80).optional(),
  referenceDoc: z.string().trim().max(120).optional(),
})

const createBudgetSchema = externalReferenceInputSchema.extend({
  nature: z.enum(EXPENSE_NATURES),
  category: z.enum(EXPENSE_CATEGORIES).nullable().optional(),
  departmentId: z.string().uuid().nullable().optional(),
  departmentName: z.string().trim().max(140).nullable().optional(),
  monthlyLimit: z.number().positive(),
  warningThresholdPct: z.number().positive().max(100).optional(),
  criticalThresholdPct: z.number().positive().max(200).optional(),
  alertsEnabled: z.boolean().optional(),
  active: z.boolean().optional(),
})

const updateBudgetSchema = createBudgetSchema.partial()

const createRecurringSchema = externalReferenceInputSchema.extend({
  title: z.string().trim().min(2).max(200),
  nature: z.enum(EXPENSE_NATURES).optional(),
  category: z.enum(EXPENSE_CATEGORIES),
  costBehavior: z.enum(['Fijo', 'Variable']).optional(),
  beneficiary: z.string().trim().min(2).max(180),
  description: z.string().trim().min(2).max(1000),
  amount: z.number().positive(),
  hasTax: z.boolean().optional(),
  paymentMethod: z.string().trim().max(80).optional(),
  bankAccountId: z.string().uuid().nullable().optional(),
  bankAccountName: z.string().trim().max(180).optional(),
  departmentId: z.string().uuid().nullable().optional(),
  departmentName: z.string().trim().max(140).optional(),
  costCenter: z.string().trim().max(40).nullable().optional(),
  locationId: z.string().uuid().nullable().optional(),
  locationName: z.string().trim().max(140).nullable().optional(),
  chartAccountId: z.string().uuid().nullable().optional(),
  accountCode: z.string().trim().max(32).nullable().optional(),
  accountName: z.string().trim().max(180).nullable().optional(),
  frequency: z.enum(['Mensual', 'Quincenal', 'Anual']).default('Mensual'),
  nextRunDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  active: z.boolean().optional(),
})

const updateRecurringSchema = createRecurringSchema.partial()

const runRecurringSchema = z.object({
  runDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
})

export class GastosController {
  private readonly service = new GastosService()

  getSummary = async (req: Request, res: Response): Promise<void> => {
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : undefined
    res.json(await this.service.getSummary(req.tenantContext!, month))
  }

  listBudgetAlerts = async (req: Request, res: Response): Promise<void> => {
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : undefined
    res.json({ data: await this.service.listBudgetAlerts(req.tenantContext!, month) })
  }

  listExpenses = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const filters = {
      status: typeof req.query.status === 'string' ? req.query.status.trim() || undefined : undefined,
      nature: typeof req.query.nature === 'string' ? req.query.nature.trim() || undefined : undefined,
      category: typeof req.query.category === 'string' ? req.query.category.trim() || undefined : undefined,
      costBehavior:
        typeof req.query.costBehavior === 'string' ? req.query.costBehavior.trim() || undefined : undefined,
    }
    const result = await this.service.listExpenses(req.tenantContext!, query, filters)
    result.meta.requestId = req.tenantContext!.requestId
    res.json(result)
  }

  getExpense = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getExpense(req.tenantContext!, String(req.params.id)))
  }

  createExpense = async (req: Request, res: Response): Promise<void> => {
    const normalized = normalizeExternalPayload(req.body as Record<string, unknown>)
    const body = createExpenseSchema.parse(normalized)
    res.status(201).json(await this.service.createExpense(req.tenantContext!, body))
  }

  updateExpense = async (req: Request, res: Response): Promise<void> => {
    const normalized = normalizeExternalPayload(req.body as Record<string, unknown>)
    const body = updateExpenseSchema.parse(normalized)
    res.json(await this.service.updateExpense(req.tenantContext!, String(req.params.id), body))
  }

  approveExpense = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.approveExpense(req.tenantContext!, String(req.params.id)))
  }

  payExpense = async (req: Request, res: Response): Promise<void> => {
    const body = payExpenseSchema.parse(req.body || {})
    res.json(await this.service.payExpense(req.tenantContext!, String(req.params.id), body))
  }

  cancelExpense = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.cancelExpense(req.tenantContext!, String(req.params.id)))
  }

  deleteExpense = async (req: Request, res: Response): Promise<void> => {
    await this.service.deleteExpense(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  listBudgets = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const filters = {
      nature: typeof req.query.nature === 'string' ? req.query.nature.trim() || undefined : undefined,
      activeOnly: req.query.activeOnly === 'true',
    }
    const result = await this.service.listBudgets(req.tenantContext!, query, filters)
    result.meta.requestId = req.tenantContext!.requestId
    res.json(result)
  }

  getBudget = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getBudget(req.tenantContext!, String(req.params.id)))
  }

  createBudget = async (req: Request, res: Response): Promise<void> => {
    const normalized = normalizeExternalPayload(req.body as Record<string, unknown>)
    const body = createBudgetSchema.parse(normalized)
    res.status(201).json(await this.service.createBudget(req.tenantContext!, body))
  }

  updateBudget = async (req: Request, res: Response): Promise<void> => {
    const normalized = normalizeExternalPayload(req.body as Record<string, unknown>)
    const body = updateBudgetSchema.parse(normalized)
    res.json(await this.service.updateBudget(req.tenantContext!, String(req.params.id), body))
  }

  deleteBudget = async (req: Request, res: Response): Promise<void> => {
    await this.service.deleteBudget(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  listRecurring = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const filters = {
      activeOnly: req.query.activeOnly === 'true',
      frequency:
        typeof req.query.frequency === 'string' ? req.query.frequency.trim() || undefined : undefined,
    }
    const result = await this.service.listRecurring(req.tenantContext!, query, filters)
    result.meta.requestId = req.tenantContext!.requestId
    res.json(result)
  }

  getRecurring = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.service.getRecurring(req.tenantContext!, String(req.params.id)))
  }

  createRecurring = async (req: Request, res: Response): Promise<void> => {
    const normalized = normalizeExternalPayload(req.body as Record<string, unknown>)
    const body = createRecurringSchema.parse(normalized)
    res.status(201).json(await this.service.createRecurring(req.tenantContext!, body))
  }

  updateRecurring = async (req: Request, res: Response): Promise<void> => {
    const normalized = normalizeExternalPayload(req.body as Record<string, unknown>)
    const body = updateRecurringSchema.parse(normalized)
    res.json(await this.service.updateRecurring(req.tenantContext!, String(req.params.id), body))
  }

  runRecurring = async (req: Request, res: Response): Promise<void> => {
    const body = runRecurringSchema.parse(req.body || {})
    res.status(201).json(await this.service.runRecurring(req.tenantContext!, String(req.params.id), body.runDate))
  }

  deleteRecurring = async (req: Request, res: Response): Promise<void> => {
    await this.service.deleteRecurring(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }
}
