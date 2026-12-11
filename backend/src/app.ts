import express from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { pinoHttp } from 'pino-http'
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
import { notificacionesRouter } from './routes/notificaciones.routes.ts'
import { operacionesRouter } from './routes/operaciones.routes.ts'
import { productoRouter } from './routes/producto.routes.ts'
import { reportesRouter } from './routes/reportes.routes.ts'
import { salesRouter } from './routes/sales.routes.ts'
import { searchRouter } from './routes/search.routes.ts'
import { soporteRouter } from './routes/soporte.routes.ts'
import { storageRouter } from './routes/storage.routes.ts'

function resolveRateLimitIp(req: express.Request): string {
  const normalized = normalizeClientIp(req.ip || req.socket.remoteAddress) || '127.0.0.1'
  return ipKeyGenerator(normalized)
}

function resolveLogPath(req: express.Request): string {
  const raw = req.originalUrl || req.url || '/'
  const qIdx = raw.indexOf('?')
  return qIdx >= 0 ? raw.slice(0, qIdx) : raw
}

const apiHttpLogger = pinoHttp<express.Request, express.Response>({
  level: process.env.LOG_LEVEL?.trim() || 'info',
  genReqId: (req) => req.requestId || 'unknown',
  customAttributeKeys: {
    reqId: 'requestId',
    responseTime: 'latencyMs',
  },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-api-key"]',
      'req.headers["x-auth-token"]',
      'res.headers["set-cookie"]',
    ],
    censor: '[REDACTED]',
  },
  serializers: {
    req(serializedReq) {
      const rawReq = serializedReq.raw as express.Request | undefined
      return {
        id: serializedReq.id,
        method: serializedReq.method,
        path: rawReq ? resolveLogPath(rawReq) : (serializedReq.url || '/').split('?')[0],
        remoteAddress: normalizeClientIp(serializedReq.remoteAddress) || 'unknown',
      }
    },
    res(serializedRes) {
      return {
        statusCode: serializedRes.statusCode,
      }
    },
  },
  autoLogging: {
    ignore: (req) => req.method === 'OPTIONS',
  },
  customLogLevel: (_req, res, err) => {
    if (err || res.statusCode >= 500) return 'error'
    if (res.statusCode >= 400) return 'warn'
    return 'info'
  },
  customSuccessObject: (req, res, val) => ({
    ...val,
    method: req.method,
    path: resolveLogPath(req),
    status: res.statusCode,
  }),
  customErrorObject: (req, res, _err, val) => ({
    ...val,
    method: req.method,
    path: resolveLogPath(req),
    status: res.statusCode,
  }),
  customSuccessMessage: (req, res, responseTime) =>
    `${req.method} ${resolveLogPath(req)} ${res.statusCode} ${Math.round(responseTime)}ms`,
  customErrorMessage: (req, res, err) =>
    `${req.method} ${resolveLogPath(req)} ${res.statusCode} ${err.message}`,
})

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
  skip: (req) => req.method !== 'POST' && req.method !== 'PUT',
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
  router.use(apiHttpLogger)

  // Strict origin handling for cross-origin API calls (no wildcard with auth)
  const allowedOrigins = env.corsOrigin
    ? env.corsOrigin.split(',').map((o) => o.trim()).filter(Boolean)
    : []

  router.use((req, res, next) => {
    const origin = req.header('Origin')
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Access-Control-Allow-Credentials', 'true')
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Organization-Id, X-External-System, Idempotency-Key, X-Request-Id, X-Requested-With, X-Client-App')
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
  const uploadJsonParser = express.json({ limit: '15mb' })
  const installCompanyJsonParser = express.json({ limit: '4mb' })
  const csvImportJsonParser = express.json({ limit: '6mb' })
  const standardJsonParser = express.json({ limit: '2mb' })
  router.use((req, res, next) => {
    if (req.path === '/storage/upload' || req.path === '/v1/storage/upload') {
      uploadJsonParser(req, res, next)
      return
    }
    if (
      req.path === '/auth/install/complete-company' ||
      req.path === '/v1/auth/install/complete-company'
    ) {
      installCompanyJsonParser(req, res, next)
      return
    }
    if (
      req.path === '/configuracion/imports/preview' ||
      req.path === '/v1/configuracion/imports/preview' ||
      req.path === '/configuracion/imports/execute' ||
      req.path === '/v1/configuracion/imports/execute'
    ) {
      csvImportJsonParser(req, res, next)
      return
    }
    standardJsonParser(req, res, next)
  })
}

function mountV1Routes(router: express.Router) {
  router.use('/health', healthRouter)
  router.use('/auth/login', authRateLimiter)
  router.use('/auth/login/mfa', authRateLimiter)
  router.use('/auth/login/fido2/options', authRateLimiter)
  router.use('/auth/login/fido2/verify', authRateLimiter)
  router.use('/auth/password-reset/request', authRateLimiter)
  router.use('/auth/password-reset/confirm', authRateLimiter)
  router.use('/auth/password-reset/mfa', authRateLimiter)
  router.use('/auth/bootstrap-admin', authRateLimiter)
  router.use('/auth/install/start', authRateLimiter)
  router.use('/auth/install/mfa-setup', authRateLimiter)
  router.use('/auth/install/verify-mfa', authRateLimiter)
  router.use('/auth/install/localization', authRateLimiter)
  router.use('/auth/install/complete-company', authRateLimiter)
  router.use('/auth/mfa/fido2/register-options', authRateLimiter)
  router.use('/auth/mfa/fido2/register-verify', authRateLimiter)
  router.use('/auth/mfa/recovery-codes/regenerate', authRateLimiter)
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
  router.use('/notificaciones', notificacionesRouter)
  router.use('/soporte', soporteRouter)
  router.use('/storage', storageRouter)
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
