import type { Request, Response } from 'express'
import { z } from 'zod'
import { SearchService, type SearchFilterType } from '../services/search.service.ts'

const searchQuerySchema = z.object({
  q: z.string().max(200).optional().default(''),
  filter: z
    .enum(['all', 'modules', 'clients', 'suppliers', 'invoices', 'operations', 'help'])
    .optional()
    .default('all'),
  limit: z.coerce.number().int().min(1).max(80).optional().default(32),
})

export class SearchController {
  private readonly service = new SearchService()

  search = async (req: Request, res: Response): Promise<void> => {
    const parsed = searchQuerySchema.parse(req.query)
    const result = await this.service.search(
      req.tenantContext!,
      parsed.q,
      parsed.filter as SearchFilterType,
      parsed.limit
    )
    res.json(result)
  }
}
