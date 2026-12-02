import { Router } from 'express'
import { env } from '../config/env.ts'
import { databaseService } from '../services/databaseService.ts'
import { objectStorageService } from '../services/objectStorage.service.ts'

export const healthRouter = Router()

healthRouter.get('/', async (_req, res) => {
  const db = await databaseService.getStatus()
  const storage = objectStorageService.getStatus()
  res.status(db.connected ? 200 : 503).json({
    ok: db.connected,
    service: 'aes-nexus-api',
    dbProvider: env.dbProvider,
    dbConfigured: db.configured,
    storageMode: db.mode,
    objectStorageProvider: storage.provider,
    objectStorageConfigured: storage.configured,
    objectStorageBucket: storage.bucket,
    timestamp: db.timestamp,
  })
})
