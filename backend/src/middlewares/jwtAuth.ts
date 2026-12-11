import crypto from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import jwt, { type JwtPayload } from 'jsonwebtoken'
import { env } from '../config/env.ts'
import { hashSecretSha256 } from '../db/storage.ts'
import { AppError } from '../errors/AppError.ts'
import { AuthRepository } from '../repositories/auth.repository.ts'
import { isIpAllowed } from '../utils/ipAllowlist.ts'

export interface JwtSessionPayload extends JwtPayload {
  sub: string
  actorType: 'user'
  tokenType?: 'access' | 'refresh'
  familyId?: string
  orgIds?: string[]
}

export interface JwtRefreshPayload extends JwtSessionPayload {
  tokenType: 'refresh'
  familyId: string
  jti: string
}

declare global {
  namespace Express {
    interface Request {
      jwtPayload?: JwtSessionPayload
    }
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const PUBLIC_V1_ENDPOINTS = new Set<string>([
  'GET /health',
  'GET /auth/bootstrap-status',
  'POST /auth/bootstrap-admin',
  'POST /auth/install/start',
  'POST /auth/login',
  'POST /auth/login/mfa',
  'POST /auth/login/fido2/options',
  'POST /auth/login/fido2/verify',
  'POST /auth/password-reset/request',
  'POST /auth/password-reset/confirm',
  'POST /auth/password-reset/mfa',
  'POST /auth/refresh',
  'POST /auth/logout',
])

const PRE_MFA_ALLOWED_V1_ENDPOINTS = new Set<string>([
  'GET /auth/me',
  'POST /auth/logout',
  'POST /auth/refresh',
  'GET /auth/mfa/status',
  'POST /auth/install/mfa-setup',
  'POST /auth/install/verify-mfa',
  'POST /auth/mfa/fido2/register-options',
  'POST /auth/mfa/fido2/register-verify',
])

const PRE_SETUP_ALLOWED_V1_ENDPOINTS = new Set<string>([
  ...PRE_MFA_ALLOWED_V1_ENDPOINTS,
  'PUT /auth/install/localization',
  'POST /auth/install/complete-company',
])

function normalizeEndpointRoute(req: Request): string {
  const full = `${req.baseUrl || ''}${req.path || ''}`.replace(/\/+$/, '') || '/'
  const stripped =
    full.replace(/^\/(?:api\/)?v1(?=\/|$)/, '').replace(/^\/api(?=\/|$)/, '') || '/'
  return `${req.method.toUpperCase()} ${stripped}`
}

const authRepo = new AuthRepository()
const apiKeyRateWindows = new Map<string, number[]>()

function checkAndRecordRateLimit(apiKeyId: string, limitPerMin: number): boolean {
  const now = Date.now()
  const cutoff = now - 60_000
  const recent = (apiKeyRateWindows.get(apiKeyId) || []).filter((ts) => ts > cutoff)
  if (recent.length >= limitPerMin) {
    apiKeyRateWindows.set(apiKeyId, recent)
    return false
  }
  recent.push(now)
  apiKeyRateWindows.set(apiKeyId, recent)
  return true
}

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value)
}

export function signJwtSessionToken(
  userId: string,
  organizationIds: string[] = [],
  ttlSeconds: number = env.jwtExpiresInSeconds
): string {
  return jwt.sign(
    {
      actorType: 'user',
      tokenType: 'access',
      orgIds: organizationIds,
    },
    env.jwtSecret,
    {
      algorithm: 'HS256',
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
      subject: userId,
      jwtid: crypto.randomUUID(),
      expiresIn: ttlSeconds,
    }
  )
}

export function signJwtRefreshToken(
  userId: string,
  organizationIds: string[] = [],
  familyId: string = crypto.randomUUID(),
  ttlSeconds: number = env.jwtRefreshExpiresInSeconds
): { token: string; tokenId: string; familyId: string; expiresAtIso: string } {
  const tokenId = crypto.randomUUID()
  const expiresAtIso = new Date(Date.now() + ttlSeconds * 1000).toISOString()
  const token = jwt.sign(
    {
      actorType: 'user',
      tokenType: 'refresh',
      familyId,
      orgIds: organizationIds,
    },
    env.jwtSecret,
    {
      algorithm: 'HS256',
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
      subject: userId,
      jwtid: tokenId,
      expiresIn: ttlSeconds,
    }
  )
  return { token, tokenId, familyId, expiresAtIso }
}

export function verifyJwtSessionToken(token: string): JwtSessionPayload {
  try {
    const decoded = jwt.verify(token, env.jwtSecret, {
      algorithms: ['HS256'],
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
    })

    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      typeof decoded.sub !== 'string' ||
      !decoded.sub.trim() ||
      decoded.actorType !== 'user' ||
      decoded.tokenType === 'refresh' ||
      decoded.tokenType === 'mfa_challenge'
    ) {
      throw new AppError(401, 'UNAUTHORIZED', 'El token JWT no contiene una identidad de usuario válida.')
    }

    return decoded as JwtSessionPayload
  } catch (err) {
    if (err instanceof AppError) throw err

    if (err instanceof jwt.TokenExpiredError) {
      throw new AppError(401, 'UNAUTHORIZED', 'El token JWT ha expirado.')
    }

    if (err instanceof jwt.NotBeforeError) {
      throw new AppError(401, 'UNAUTHORIZED', 'El token JWT aún no es válido.')
    }

    throw new AppError(401, 'UNAUTHORIZED', 'Token JWT inválido o firma incorrecta.')
  }
}

export function signMfaChallengeToken(userId: string, organizationIds: string[] = []): string {
  return jwt.sign(
    {
      actorType: 'mfa_challenge',
      tokenType: 'mfa_challenge',
      orgIds: organizationIds,
    },
    env.jwtSecret,
    {
      algorithm: 'HS256',
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
      subject: userId,
      jwtid: crypto.randomUUID(),
      expiresIn: 300,
    }
  )
}

export function verifyMfaChallengeToken(token: string): { sub: string; orgIds: string[] } {
  try {
    const decoded = jwt.verify(token, env.jwtSecret, {
      algorithms: ['HS256'],
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
    })

    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      typeof decoded.sub !== 'string' ||
      !decoded.sub.trim() ||
      decoded.actorType !== 'mfa_challenge' ||
      decoded.tokenType !== 'mfa_challenge'
    ) {
      throw new AppError(401, 'UNAUTHORIZED', 'El desafío de verificación 2FA es inválido.')
    }

    const orgIds = Array.isArray(decoded.orgIds)
      ? decoded.orgIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : []

    return { sub: decoded.sub, orgIds }
  } catch (err) {
    if (err instanceof AppError) throw err
    if (err instanceof jwt.TokenExpiredError) {
      throw new AppError(401, 'UNAUTHORIZED', 'El código de desafío 2FA expiró. Vuelve a iniciar sesión.')
    }
    throw new AppError(401, 'UNAUTHORIZED', 'Desafío 2FA inválido o expirado.')
  }
}

export function signPasswordChangeToken(userId: string, organizationIds: string[] = []): string {
  return jwt.sign(
    {
      actorType: 'password_change_required',
      tokenType: 'password_change',
      orgIds: organizationIds,
    },
    env.jwtSecret,
    {
      algorithm: 'HS256',
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
      subject: userId,
      jwtid: crypto.randomUUID(),
      expiresIn: 600,
    }
  )
}

export function verifyPasswordChangeToken(token: string): { sub: string; orgIds: string[] } {
  try {
    const decoded = jwt.verify(token, env.jwtSecret, {
      algorithms: ['HS256'],
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
    })

    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      typeof decoded.sub !== 'string' ||
      !decoded.sub.trim() ||
      decoded.actorType !== 'password_change_required' ||
      decoded.tokenType !== 'password_change'
    ) {
      throw new AppError(401, 'UNAUTHORIZED', 'El token para cambio de contraseña obligatorio es inválido.')
    }

    const orgIds = Array.isArray(decoded.orgIds)
      ? decoded.orgIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : []

    return { sub: decoded.sub, orgIds }
  } catch (err) {
    if (err instanceof AppError) throw err
    if (err instanceof jwt.TokenExpiredError) {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'La sesión temporal para actualizar tu contraseña expiró. Inicia sesión nuevamente.'
      )
    }
    throw new AppError(401, 'UNAUTHORIZED', 'Token de cambio de contraseña inválido o expirado.')
  }
}

export function verifyJwtRefreshToken(token: string): JwtRefreshPayload {
  try {
    const decoded = jwt.verify(token, env.jwtSecret, {
      algorithms: ['HS256'],
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
    })

    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      typeof decoded.sub !== 'string' ||
      !decoded.sub.trim() ||
      decoded.actorType !== 'user' ||
      decoded.tokenType !== 'refresh' ||
      typeof decoded.jti !== 'string' ||
      !decoded.jti.trim() ||
      typeof decoded.familyId !== 'string' ||
      !decoded.familyId.trim()
    ) {
      throw new AppError(401, 'UNAUTHORIZED', 'El refresh token es inválido.')
    }

    return decoded as JwtRefreshPayload
  } catch (err) {
    if (err instanceof AppError) throw err

    if (err instanceof jwt.TokenExpiredError) {
      throw new AppError(401, 'UNAUTHORIZED', 'La sesión ha expirado. Inicia sesión nuevamente.')
    }

    if (err instanceof jwt.NotBeforeError) {
      throw new AppError(401, 'UNAUTHORIZED', 'El refresh token aún no es válido.')
    }

    throw new AppError(401, 'UNAUTHORIZED', 'Refresh token inválido o firma incorrecta.')
  }
}

export function extractBearerToken(req: Request): string {
  const authHeader = req.header('Authorization')?.trim() || ''
  const match = authHeader.match(/^Bearer\s+(.+)$/i)
  if (!match) {
    throw new AppError(
      401,
      'UNAUTHORIZED',
      'Se requiere encabezado Authorization: Bearer <jwt>.'
    )
  }

  const token = match[1].trim()
  if (!token) {
    throw new AppError(401, 'UNAUTHORIZED', 'Token de autorización vacío.')
  }

  return token
}

export function extractValidatedOrganizationId(req: Request): string {
  const orgId = req.header('X-Organization-Id')?.trim() || ''
  if (!orgId) {
    throw new AppError(
      403,
      'TENANT_MISMATCH',
      'Se requiere encabezado X-Organization-Id válido.'
    )
  }

  if (!isValidUuid(orgId)) {
    throw new AppError(
      403,
      'TENANT_MISMATCH',
      'Formato de X-Organization-Id inválido; se requiere UUID válido.'
    )
  }

  return orgId
}

export async function authenticateJwtAndTenantMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (req.tenantContext) {
      next()
      return
    }

    const token = extractBearerToken(req)
    const orgId = extractValidatedOrganizationId(req)
    const externalSystemHeader = req.header('X-External-System')?.trim().toLowerCase() || null

    // 1) External Integration API Keys (nexus_live_ / nexus_sbx_) scoped to X-Organization-Id
    if (token.startsWith('nexus_live_') || token.startsWith('nexus_sbx_')) {
      const keyHash = hashSecretSha256(token)
      const [org, setupMap, keyRec] = await Promise.all([
        authRepo.findActiveOrganization(orgId),
        authRepo.getOrganizationsSetupMap([orgId]),
        authRepo.findActiveApiKeyByHash(orgId, keyHash),
      ])

      if (!org) {
        throw new AppError(
          403,
          'TENANT_MISMATCH',
          'Organización inexistente, inactiva o suspendida en X-Organization-Id.'
        )
      }

      if (setupMap[orgId] !== true) {
        throw new AppError(
          403,
          'INVALID_STATE_TRANSITION',
          'La empresa aún no ha completado su constitución inicial.'
        )
      }

      if (!keyRec) {
        throw new AppError(401, 'UNAUTHORIZED', 'API Key inválida, pausada o revocada.')
      }

      const clientIp = req.ip || req.socket?.remoteAddress || ''
      if (!isIpAllowed(clientIp, keyRec.ipAllowlist)) {
        throw new AppError(
          403,
          'RBAC_FORBIDDEN',
          'La IP de origen no está autorizada en la lista de IPs permitidas de esta integración.'
        )
      }

      if (!checkAndRecordRateLimit(keyRec.id, keyRec.rateLimitPerMin)) {
        throw new AppError(
          429,
          'RATE_LIMIT_EXCEEDED',
          `Límite de ${keyRec.rateLimitPerMin} peticiones por minuto excedido para esta integración.`
        )
      }

      const startedAt = Date.now()
      res.on('finish', () => {
        const latencyMs = Math.max(1, Date.now() - startedAt)
        const method = req.method.toUpperCase()
        const normalizedMethod =
          method === 'POST' || method === 'PUT' || method === 'DELETE' ? method : 'GET'
        const logEntry = {
          id: `extlog_${crypto.randomBytes(6).toString('hex')}`,
          method: normalizedMethod,
          resource: 'clientes',
          endpoint: req.originalUrl || req.path,
          statusCode: res.statusCode,
          latencyMs,
          summary: `${method} ${req.path} → HTTP ${res.statusCode}`,
          timestampIso: new Date().toISOString(),
        }
        void authRepo.recordApiKeyUsage(orgId, keyRec.id, logEntry).catch(() => {})
      })

      req.tenantContext = {
        organizationId: orgId,
        actorType: 'api_key',
        actorId: keyRec.id,
        actorName: keyRec.name,
        actorEmail: null,
        roleIds: [keyRec.roleId],
        isFullAdmin: false,
        externalSystemHeader: externalSystemHeader || keyRec.externalSystem,
        requestId: req.requestId || '',
      }
      next()
      return
    }

    // 2) Standard RFC 7519 HS256 JWT authentication + tenant membership check (single DB round-trip)
    const payload = verifyJwtSessionToken(token)
    req.jwtPayload = payload

    if (Array.isArray(payload.orgIds) && payload.orgIds.length > 0 && !payload.orgIds.includes(orgId)) {
      throw new AppError(
        403,
        'TENANT_MISMATCH',
        'El token JWT no autoriza el acceso a la organización solicitada.'
      )
    }

    const authSnapshot = await authRepo.getJwtTenantAuthContext(payload.sub, orgId)
    if (!authSnapshot.organizationActive) {
      throw new AppError(
        403,
        'TENANT_MISMATCH',
        'Organización inexistente, inactiva o suspendida en X-Organization-Id.'
      )
    }

    const user = authSnapshot.user
    if (!user || user.status !== 'active') {
      throw new AppError(401, 'UNAUTHORIZED', 'Usuario no encontrado o suspendido.')
    }

    if (!user.hasOrgMembership) {
      throw new AppError(
        403,
        'TENANT_MISMATCH',
        'El usuario autenticado no tiene membresía activa para el X-Organization-Id solicitado.'
      )
    }

    const normalizedRoute = normalizeEndpointRoute(req)
    if (!user.mfaEnrolled && !PRE_MFA_ALLOWED_V1_ENDPOINTS.has(normalizedRoute)) {
      throw new AppError(
        403,
        'INVALID_STATE_TRANSITION',
        'Debes vincular y verificar tu autenticación en dos pasos (2FA) antes de acceder a este recurso.'
      )
    }

    if (!authSnapshot.setupCompleted && !PRE_SETUP_ALLOWED_V1_ENDPOINTS.has(normalizedRoute)) {
      throw new AppError(
        403,
        'INVALID_STATE_TRANSITION',
        'Debes completar la constitución inicial de la empresa antes de acceder a este módulo.'
      )
    }

    const roleIds = user.roleIds
    req.tenantContext = {
      organizationId: orgId,
      actorType: 'user',
      actorId: user.id,
      actorName: user.fullName,
      actorEmail: user.email,
      roleIds,
      isFullAdmin: roleIds.includes('Administrador'),
      externalSystemHeader,
      requestId: req.requestId || '',
    }
    next()
  } catch (err) {
    next(err)
  }
}

export function isPublicV1Route(req: Request): boolean {
  if (req.method.toUpperCase() === 'OPTIONS') return true
  const rawPath = req.path || '/'
  const normalizedPath = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath
  return PUBLIC_V1_ENDPOINTS.has(`${req.method.toUpperCase()} ${normalizedPath}`)
}

/**
 * Router-level guard for all /v1 endpoints.
 * Public endpoints (/v1/health, /v1/auth/bootstrap-status, /v1/auth/bootstrap-admin, /v1/auth/login)
 * bypass authentication; every other route under /v1 enforces JWT + valid X-Organization-Id validation.
 */
export async function v1ProtectedRoutesGuard(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (isPublicV1Route(req)) {
    next()
    return
  }
  await authenticateJwtAndTenantMiddleware(req, res, next)
}
