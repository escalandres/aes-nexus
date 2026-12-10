import type { NextFunction, Request, Response } from 'express'
import { z } from 'zod'
import { AppError } from '../errors/AppError.ts'
import { CsvImportService } from '../services/csvImport.service.ts'
import { parsePaginationQuery } from '../validators/common.validator.ts'

const csvRunBodySchema = z.object({
  entityKey: z.string().trim().min(1).max(60),
  csvText: z.string().min(1, 'El archivo CSV no puede estar vacío.'),
  delimiter: z.enum(['comma', 'semicolon', 'tab', 'pipe']).optional().default('comma'),
  conflictMode: z.enum(['skip', 'upsert']).optional().default('skip'),
  columnMapping: z.record(z.string(), z.string()).optional(),
  fileName: z.string().trim().max(180).optional(),
})

function parseCsvRunBody(body: unknown) {
  const parsed = csvRunBodySchema.safeParse(body)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || 'Datos de importación inválidos.'
    throw new AppError(422, 'VALIDATION_ERROR', firstIssue)
  }
  return parsed.data
}

export class CsvImportController {
  private readonly service = new CsvImportService()

  listSchemas = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await this.service.listSchemas(req.tenantContext!)
      res.status(200).json({ data, requestId: req.tenantContext!.requestId })
    } catch (err) {
      next(err)
    }
  }

  downloadTemplate = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const entityKey = String(req.query.entityKey || '').trim()
      const delimiter = req.query.delimiter ? String(req.query.delimiter) : 'comma'
      const tpl = await this.service.generateTemplate(req.tenantContext!, entityKey, delimiter)
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${tpl.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`
      )
      res.status(200).send(tpl.content)
    } catch (err) {
      next(err)
    }
  }

  listHistory = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const query = parsePaginationQuery({
        sortBy: 'timestampIso',
        sortDir: 'desc',
        pageSize: 25,
        ...(req.query as Record<string, unknown>),
      })
      const result = await this.service.listHistory(req.tenantContext!, query)
      res.status(200).json(result)
    } catch (err) {
      next(err)
    }
  }

  preview = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = parseCsvRunBody(req.body)
      const data = await this.service.previewImport(req.tenantContext!, body)
      res.status(200).json({ data, requestId: req.tenantContext!.requestId })
    } catch (err) {
      next(err)
    }
  }

  execute = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = parseCsvRunBody(req.body)
      const data = await this.service.executeImport(req.tenantContext!, body)
      res.status(200).json({ data, requestId: req.tenantContext!.requestId })
    } catch (err) {
      next(err)
    }
  }
}
