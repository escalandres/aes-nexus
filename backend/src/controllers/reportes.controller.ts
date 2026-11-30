import type { NextFunction, Request, Response } from 'express'
import { z } from 'zod'
import { ReportesService } from '../services/reportes.service.ts'

const reportFilterSchema = z.object({
  dateFrom: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato de fecha inválido (use YYYY-MM-DD)')
    .optional(),
  dateTo: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato de fecha inválido (use YYYY-MM-DD)')
    .optional(),
  currency: z.string().trim().max(12).optional(),
  locationId: z.string().uuid('locationId inválido').optional(),
  departmentId: z.string().uuid('departmentId inválido').optional(),
  status: z.string().trim().max(40).optional(),
  compareYoY: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
})

export class ReportesController {
  private readonly service = new ReportesService()

  private parseFilters(req: Request) {
    return reportFilterSchema.parse(req.query)
  }

  getExecutiveSummary = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const filters = this.parseFilters(req)
      const data = await this.service.getExecutiveSummary(req.tenantContext!, filters)
      res.json({ ok: true, data })
    } catch (err) {
      next(err)
    }
  }

  getIncomeStatement = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const filters = this.parseFilters(req)
      const data = await this.service.getIncomeStatement(req.tenantContext!, filters)
      res.json({ ok: true, data })
    } catch (err) {
      next(err)
    }
  }

  getFinanceAndTreasury = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const filters = this.parseFilters(req)
      const data = await this.service.getFinanceAndTreasury(req.tenantContext!, filters)
      res.json({ ok: true, data })
    } catch (err) {
      next(err)
    }
  }

  getPayablesAndEbp = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const filters = this.parseFilters(req)
      const data = await this.service.getPayablesAndEbp(req.tenantContext!, filters)
      res.json({ ok: true, data })
    } catch (err) {
      next(err)
    }
  }

  getSalesAndReceivables = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const filters = this.parseFilters(req)
      const data = await this.service.getSalesAndReceivables(req.tenantContext!, filters)
      res.json({ ok: true, data })
    } catch (err) {
      next(err)
    }
  }

  getPurchasesAndInventory = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const filters = this.parseFilters(req)
      const data = await this.service.getPurchasesAndInventory(req.tenantContext!, filters)
      res.json({ ok: true, data })
    } catch (err) {
      next(err)
    }
  }

  getPayrollAndHr = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const filters = this.parseFilters(req)
      const data = await this.service.getPayrollAndHr(req.tenantContext!, filters)
      res.json({ ok: true, data })
    } catch (err) {
      next(err)
    }
  }
}
