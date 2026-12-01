import { Router } from 'express'
import { env } from '../config/env.ts'
import { databaseService } from '../services/databaseService.ts'

export const healthRouter = Router()

healthRouter.get('/', async (_req, res) => {
  const db = await databaseService.getStatus()
  res.status(db.connected ? 200 : 503).json({
    ok: db.connected,
    service: 'aes-nexus-api',
    dbProvider: env.dbProvider,
    dbConfigured: db.configured,
    storageMode: db.mode,
    timestamp: db.timestamp,
  })
})
