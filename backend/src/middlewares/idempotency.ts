import crypto from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { AppError } from '../errors/AppError.ts'
import { IdempotencyRepository } from '../repositories/idempotency.repository.ts'

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000
const idempotencyRepo = new IdempotencyRepository()

function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null'
  if (typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`
  }
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`
}

function buildRequestHash(req: Request): string {
  const fullPath = `${req.baseUrl || ''}${req.path || ''}`
  const canonical = `${req.method.toUpperCase()}:${fullPath}:${stableStringify(req.body ?? {})}`
  return crypto.createHash('sha256').update(canonical).digest('hex')
}

export async function enforceIdempotencyMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const ctx = req.tenantContext
    const method = req.method.toUpperCase()
    if (!ctx || !MUTATING_METHODS.has(method)) {
      next()
      return
    }

    const rawKey = req.header('Idempotency-Key')?.trim()
    if (!rawKey) {
      next()
      return
    }

    if (rawKey.length > 120) {
      throw new AppError(422, 'VALIDATION_ERROR', 'El encabezado Idempotency-Key no puede exceder 120 caracteres.')
    }

    const requestHash = buildRequestHash(req)
    const existing = await idempotencyRepo.findActiveKey(ctx.organizationId, rawKey)

    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new AppError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'La llave Idempotency-Key ya fue utilizada para una operación o payload distinto.'
        )
      }

      res.setHeader('X-Idempotency-Replayed', 'true')
      res.status(existing.statusCode)
      if (existing.statusCode === 204 || existing.responseBody === null || existing.responseBody === undefined) {
        res.send()
      } else {
        res.json(existing.responseBody)
      }
      return
    }

    let persisted = false
    const recordResponse = (body: unknown) => {
      if (persisted) return
      const statusCode = res.statusCode || 200
      if (statusCode < 200 || statusCode >= 300) return
      persisted = true
      const createdAt = new Date().toISOString()
      const expiresAt = new Date(Date.now() + IDEMPOTENCY_TTL_MS).toISOString()
      void idempotencyRepo
        .saveKey({
          organizationId: ctx.organizationId,
          idempotencyKey: rawKey,
          requestHash,
          statusCode,
          responseBody: body === undefined ? null : body,
          createdAt,
          expiresAt,
        })
        .catch((err) => {
          console.error('[idempotency] Error al persistir Idempotency-Key:', err)
        })
    }

    const originalJson = res.json.bind(res)
    const originalSend = res.send.bind(res)

    res.json = ((body?: unknown) => {
      recordResponse(body ?? null)
      return originalJson(body)
    }) as Response['json']

    res.send = ((body?: unknown) => {
      if (!persisted && res.statusCode === 204) {
        recordResponse(null)
      }
      return originalSend(body)
    }) as Response['send']

    next()
  } catch (err) {
    next(err)
  }
}
