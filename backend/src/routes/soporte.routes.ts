import { Router } from 'express'
import { ConfiguracionController } from '../controllers/configuracion.controller.ts'
import { authenticateTenantMiddleware } from '../middlewares/tenantAuth.ts'

export const soporteRouter = Router()
const controller = new ConfiguracionController()

soporteRouter.use(authenticateTenantMiddleware)

soporteRouter.get('/tickets', controller.listTickets)
soporteRouter.get('/tickets/:id', controller.getTicket)
soporteRouter.post('/tickets', controller.createTicket)
soporteRouter.put('/tickets/:id', controller.updateTicket)
soporteRouter.patch('/tickets/:id', controller.updateTicket)
soporteRouter.post('/tickets/:id/notes', controller.addTicketNote)
soporteRouter.delete('/tickets/:id', controller.deleteTicket)
