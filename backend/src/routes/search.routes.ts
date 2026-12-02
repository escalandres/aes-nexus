import { Router } from 'express'
import { SearchController } from '../controllers/search.controller.ts'
import { authenticateTenantMiddleware } from '../middlewares/tenantAuth.ts'

export const searchRouter = Router()
const controller = new SearchController()

searchRouter.use(authenticateTenantMiddleware)
searchRouter.get('/', controller.search)
