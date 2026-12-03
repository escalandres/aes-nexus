import type { Request, Response } from 'express'
import { env } from '../config/env.ts'
import { AppError } from '../errors/AppError.ts'

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null
  const pairs = cookieHeader.split(';')
  for (const rawPair of pairs) {
    const eqIdx = rawPair.indexOf('=')
    if (eqIdx <= 0) continue
    const key = rawPair.slice(0, eqIdx).trim()
    if (key !== name) continue
    const rawVal = rawPair.slice(eqIdx + 1).trim()
    if (!rawVal) return null
    try {
      return decodeURIComponent(rawVal)
    } catch {
      return rawVal
    }
  }
  return null
}

export function getRefreshTokenFromCookie(req: Request): string | null {
  return parseCookieValue(req.header('Cookie'), env.refreshCookieName)
}

function resolveRefreshCookiePath(): string {
  return '/'
}

export function setRefreshTokenCookie(_req: Request, res: Response, refreshToken: string): void {
  const cookiePath = resolveRefreshCookiePath()
  const maxAge = Math.max(60, Math.floor(env.jwtRefreshExpiresInSeconds))
  const parts = [
    `${env.refreshCookieName}=${encodeURIComponent(refreshToken)}`,
    `Max-Age=${maxAge}`,
    `Path=${cookiePath}`,
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
  ]
  res.append('Set-Cookie', parts.join('; '))
}

export function clearRefreshTokenCookie(_req: Request, res: Response): void {
  const cookiePath = resolveRefreshCookiePath()
  const parts = [
    `${env.refreshCookieName}=`,
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    `Path=${cookiePath}`,
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
  ]
  res.append('Set-Cookie', parts.join('; '))
}

function parseExpectedHosts(req: Request): Set<string> {
  const hosts = new Set<string>()
  const forwardedHost = req.header('X-Forwarded-Host')
  if (forwardedHost) {
    for (const part of forwardedHost.split(',')) {
      const trimmed = part.trim().toLowerCase()
      if (trimmed) hosts.add(trimmed)
    }
  }
  const host = req.header('Host')?.trim().toLowerCase()
  if (host) hosts.add(host)
  return hosts
}

function parseAllowedCorsOrigins(): Set<string> {
  if (!env.corsOrigin) return new Set()
  return new Set(
    env.corsOrigin
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  )
}

/**
 * Verifies same-origin / custom-header CSRF protections for cookie-authenticated
 * state-changing routes (/auth/refresh, /auth/logout).
 */
export function assertCookieCsrfProtection(req: Request): void {
  const originHeader = req.header('Origin')?.trim()
  const customHeader = req.header('X-Requested-With')?.trim()
  const expectedHosts = parseExpectedHosts(req)
  const allowedCorsOrigins = parseAllowedCorsOrigins()

  let hasVerifiedOrigin = false
  if (originHeader !== undefined) {
    if (!originHeader || originHeader.toLowerCase() === 'null') {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN',
        'Solicitud bloqueada: origen nulo no autorizado para autenticación por cookie.'
      )
    }
    let parsedOrigin: URL
    try {
      parsedOrigin = new URL(originHeader)
    } catch {
      throw new AppError(403, 'RBAC_FORBIDDEN', 'Encabezado Origin inválido.')
    }

    const originHost = parsedOrigin.host.toLowerCase()
    const matchesHost = expectedHosts.has(originHost)
    const matchesCors = allowedCorsOrigins.has(originHeader)
    if (!matchesHost && !matchesCors) {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN',
        'Solicitud bloqueada: el origen no coincide con el host autorizado.'
      )
    }
    hasVerifiedOrigin = true
  }

  if (!hasVerifiedOrigin && !customHeader) {
    throw new AppError(
      403,
      'RBAC_FORBIDDEN',
      'Se requiere verificación de origen o encabezado X-Requested-With para esta operación.'
    )
  }
}
