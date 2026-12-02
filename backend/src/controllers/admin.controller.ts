import type { Request, Response } from 'express'
import { z } from 'zod'
import { AppError } from '../errors/AppError.ts'
import { AdminService } from '../services/admin.service.ts'
import { externalReferenceInputSchema, parsePaginationQuery } from '../validators/common.validator.ts'

const createDepartmentSchema = externalReferenceInputSchema.extend({
  code: z.string().trim().min(1).max(30),
  name: z.string().trim().min(1).max(140),
  costCenter: z.string().trim().min(1).max(40),
  leader: z.string().trim().min(1).max(150),
  subsidiaryId: z.string().uuid().nullable().optional(),
  locationId: z.string().uuid().nullable().optional(),
  status: z.enum(['Activo', 'Inactivo']).optional(),
})

const updateDepartmentSchema = createDepartmentSchema.partial()

const createLocationSchema = externalReferenceInputSchema.extend({
  code: z.string().trim().min(1).max(30),
  name: z.string().trim().min(1).max(140),
  type: z.enum(['Oficina', 'Sucursal', 'Almacén', 'Centro de distribución']),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().min(1).max(100),
  address: z.string().trim().min(1).max(250),
  subsidiaryId: z.string().uuid().nullable().optional(),
  status: z.enum(['Activa', 'Inactiva']).optional(),
})

const updateLocationSchema = createLocationSchema.partial()

const workflowStepRuleSchema = z.object({
  status: z.string().trim().min(1).max(80),
  enabled: z.boolean(),
  isFinalState: z.boolean(),
  requiresApproval: z.boolean(),
  approverRole: z.enum(['Cualquier editor', 'Operaciones', 'Finanzas', 'Administrador']),
  approvalThresholdAmount: z.number().min(0),
  requireNotesOnEntry: z.boolean(),
  requireDocumentRefOnEntry: z.boolean().optional(),
  allowedNextStatuses: z.array(z.string().trim().min(1).max(80)),
})

const updateSingleWorkflowSchema = externalReferenceInputSchema.extend({
  initialStatus: z.string().trim().min(1).max(80),
  preventDeleteAfterSettlement: z.boolean().optional(),
  steps: z.array(workflowStepRuleSchema).min(1),
})

const updateReturnWorkflowsSchema = z.object({
  customer: updateSingleWorkflowSchema.optional(),
  supplier: updateSingleWorkflowSchema.optional(),
})

function parseWorkflowKind(raw: string): 'customer' | 'supplier' {
  const norm = raw.trim().toLowerCase()
  if (norm === 'customer' || norm === 'clientes') return 'customer'
  if (norm === 'supplier' || norm === 'proveedores') return 'supplier'
  throw new AppError(422, 'VALIDATION_ERROR', "El tipo de flujo debe ser 'customer' o 'supplier'.")
}

export class AdminController {
  private readonly adminService = new AdminService()

  // --- Summary ---
  getSummary = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.adminService.getSummary(req.tenantContext!))
  }

  // --- Departments ---
  listDepartments = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const filters = {
      status: typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status.trim() : undefined,
      subsidiaryId:
        typeof req.query.subsidiaryId === 'string' && req.query.subsidiaryId.trim()
          ? req.query.subsidiaryId.trim()
          : undefined,
    }
    res.json(await this.adminService.listDepartments(req.tenantContext!, query, filters))
  }

  getDepartment = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.adminService.getDepartment(req.tenantContext!, String(req.params.id)))
  }

  createDepartment = async (req: Request, res: Response): Promise<void> => {
    const body = createDepartmentSchema.parse(req.body)
    res.status(201).json(await this.adminService.createDepartment(req.tenantContext!, body))
  }

  updateDepartment = async (req: Request, res: Response): Promise<void> => {
    const body = updateDepartmentSchema.parse(req.body)
    res.json(await this.adminService.updateDepartment(req.tenantContext!, String(req.params.id), body))
  }

  deleteDepartment = async (req: Request, res: Response): Promise<void> => {
    await this.adminService.deleteDepartment(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Locations ---
  listLocations = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const filters = {
      status: typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status.trim() : undefined,
      type: typeof req.query.type === 'string' && req.query.type.trim() ? req.query.type.trim() : undefined,
      subsidiaryId:
        typeof req.query.subsidiaryId === 'string' && req.query.subsidiaryId.trim()
          ? req.query.subsidiaryId.trim()
          : undefined,
    }
    res.json(await this.adminService.listLocations(req.tenantContext!, query, filters))
  }

  getLocation = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.adminService.getLocation(req.tenantContext!, String(req.params.id)))
  }

  createLocation = async (req: Request, res: Response): Promise<void> => {
    const body = createLocationSchema.parse(req.body)
    res.status(201).json(await this.adminService.createLocation(req.tenantContext!, body))
  }

  updateLocation = async (req: Request, res: Response): Promise<void> => {
    const body = updateLocationSchema.parse(req.body)
    res.json(await this.adminService.updateLocation(req.tenantContext!, String(req.params.id), body))
  }

  deleteLocation = async (req: Request, res: Response): Promise<void> => {
    await this.adminService.deleteLocation(req.tenantContext!, String(req.params.id))
    res.status(204).send()
  }

  // --- Return Workflows ---
  getReturnWorkflows = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.adminService.getReturnWorkflows(req.tenantContext!))
  }

  getReturnWorkflowByKind = async (req: Request, res: Response): Promise<void> => {
    const kind = parseWorkflowKind(String(req.params.kind))
    res.json(await this.adminService.getReturnWorkflowByKind(req.tenantContext!, kind))
  }

  updateReturnWorkflows = async (req: Request, res: Response): Promise<void> => {
    const body = updateReturnWorkflowsSchema.parse(req.body)
    res.json(await this.adminService.updateReturnWorkflows(req.tenantContext!, body))
  }

  updateReturnWorkflowByKind = async (req: Request, res: Response): Promise<void> => {
    const kind = parseWorkflowKind(String(req.params.kind))
    const body = updateSingleWorkflowSchema.parse(req.body)
    res.json(await this.adminService.updateReturnWorkflowByKind(req.tenantContext!, kind, body))
  }

  resetReturnWorkflows = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.adminService.resetReturnWorkflows(req.tenantContext!))
  }

  // --- Audit Logs ---
  listAuditLogs = async (req: Request, res: Response): Promise<void> => {
    const query = parsePaginationQuery(req.query as Record<string, unknown>)
    const filters = {
      category:
        typeof req.query.category === 'string' && req.query.category.trim() ? req.query.category.trim() : undefined,
      operation:
        typeof req.query.operation === 'string' && req.query.operation.trim() ? req.query.operation.trim() : undefined,
      entityType:
        typeof req.query.entityType === 'string' && req.query.entityType.trim()
          ? req.query.entityType.trim()
          : undefined,
    }
    res.json(await this.adminService.listAuditLogs(req.tenantContext!, query, filters))
  }

  getAuditLog = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.adminService.getAuditLog(req.tenantContext!, String(req.params.id)))
  }
}
