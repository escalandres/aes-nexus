import express from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { env } from './config/env.ts'
import { AppError } from './errors/AppError.ts'
import { errorHandlerMiddleware } from './middlewares/errorHandler.ts'
import { requestContextMiddleware } from './middlewares/requestContext.ts'
import { normalizeClientIp } from './utils/ipAllowlist.ts'
import { adminRouter } from './routes/admin.routes.ts'
import { authRouter } from './routes/auth.routes.ts'
import { compraRouter } from './routes/compra.routes.ts'
import { configuracionRouter } from './routes/configuracion.routes.ts'
import { crmRouter } from './routes/crm.routes.ts'
import { empleadoRouter } from './routes/empleado.routes.ts'
import { empresaRouter } from './routes/empresa.routes.ts'
import { finanzasRouter } from './routes/finanzas.routes.ts'
import { gastosRouter } from './routes/gastos.routes.ts'
import { healthRouter } from './routes/health.routes.ts'
import { integrationsRouter } from './routes/integrations.routes.ts'
import { inventarioRouter } from './routes/inventario.routes.ts'
import { operacionesRouter } from './routes/operaciones.routes.ts'
import { productoRouter } from './routes/producto.routes.ts'
import { reportesRouter } from './routes/reportes.routes.ts'
import { salesRouter } from './routes/sales.routes.ts'
import { searchRouter } from './routes/search.routes.ts'
import { soporteRouter } from './routes/soporte.routes.ts'

function resolveRateLimitIp(req: express.Request): string {
  const normalized = normalizeClientIp(req.ip || req.socket.remoteAddress) || '127.0.0.1'
  return ipKeyGenerator(normalized)
}

const apiRateLimiter = rateLimit({
  windowMs: env.rateLimitWindowMs,
  limit: env.rateLimitMax,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `api:${resolveRateLimitIp(req)}`,
  skip: (req) =>
    req.method === 'OPTIONS' || req.path === '/health' || req.path === '/v1/health',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        429,
        'RATE_LIMIT_EXCEEDED',
        'Se excedió el límite de solicitudes permitidas a la API. Intenta de nuevo más tarde.'
      )
    )
  },
})

const authRateLimiter = rateLimit({
  windowMs: env.rateLimitWindowMs,
  limit: env.authRateLimitMax,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `auth:${resolveRateLimitIp(req)}`,
  skip: (req) => req.method !== 'POST',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        429,
        'RATE_LIMIT_EXCEEDED',
        'Demasiados intentos de autenticación desde esta dirección IP. Espera unos minutos antes de reintentar.'
      )
    )
  },
})

function applyCommonApiMiddlewares(router: express.Router) {
  router.use(requestContextMiddleware)

  // Strict origin handling for cross-origin API calls (no wildcard with auth)
  const allowedOrigins = env.corsOrigin
    ? env.corsOrigin.split(',').map((o) => o.trim()).filter(Boolean)
    : []

  router.use((req, res, next) => {
    const origin = req.header('Origin')
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Organization-Id, X-External-System, Idempotency-Key, X-Request-Id')
      res.setHeader('Access-Control-Expose-Headers', 'RateLimit, RateLimit-Policy, Retry-After')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
      if (req.method === 'OPTIONS') {
        res.status(204).send()
        return
      }
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    next()
  })

  router.use(apiRateLimiter)
  router.use(express.json({ limit: '2mb' }))
}

function mountV1Routes(router: express.Router) {
  router.use('/health', healthRouter)
  router.use('/auth/login', authRateLimiter)
  router.use('/auth/bootstrap-admin', authRateLimiter)
  router.use('/auth', authRouter)
  router.use('/integrations', integrationsRouter)
  router.use('/crm', crmRouter)
  router.use('/sales', salesRouter)
  router.use('/admin', adminRouter)
  router.use('/empresas', empresaRouter)
  router.use('/empleados', empleadoRouter)
  router.use('/productos', productoRouter)
  router.use('/compras', compraRouter)
  router.use('/inventario', inventarioRouter)
  router.use('/operaciones', operacionesRouter)
  router.use('/finanzas', finanzasRouter)
  router.use('/gastos', gastosRouter)
  router.use('/reportes', reportesRouter)
  router.use('/search', searchRouter)
  router.use('/configuracion', configuracionRouter)
  router.use('/soporte', soporteRouter)
}

export function createV1Router() {
  const v1 = express.Router()
  applyCommonApiMiddlewares(v1)
  mountV1Routes(v1)

  v1.use((_req, _res, next) => {
    next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Endpoint de API no encontrado.'))
  })

  v1.use(errorHandlerMiddleware)
  return v1
}

export function createApiRouter() {
  const api = express.Router()
  applyCommonApiMiddlewares(api)

  const v1 = express.Router()
  mountV1Routes(v1)
  api.use('/v1', v1)

  api.use((_req, _res, next) => {
    next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Endpoint de API no encontrado.'))
  })

  api.use(errorHandlerMiddleware)
  return api
}
