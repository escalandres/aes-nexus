import type { Request } from 'express'
import { env } from '../config/env.ts'
import { AppError } from '../errors/AppError.ts'

export interface WebAuthnContext {
  rpName: string
  rpID: string
  expectedOrigin: string
}

export function resolveWebAuthnContext(req: Request): WebAuthnContext {
  const rawHost = (
    req.header('x-forwarded-host')?.split(',')[0] ||
    req.header('host') ||
    'localhost:3000'
  )
    .trim()
    .toLowerCase()

  const hostWithoutPort = rawHost.replace(/:\d+$/, '')
  const rawProto = (req.header('x-forwarded-proto')?.split(',')[0] || req.protocol || 'http')
    .trim()
    .toLowerCase()
  const safeProto = rawProto === 'https' ? 'https' : 'http'

  const allowedCorsOrigins = env.corsOrigin
    ? env.corsOrigin
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean)
    : []

  const originHeader = req.header('origin')?.trim()
  if (originHeader) {
    let parsed: URL
    try {
      parsed = new URL(originHeader)
    } catch {
      throw new AppError(400, 'VALIDATION_ERROR', 'Encabezado Origin inválido para FIDO2.')
    }

    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    const isSecure = parsed.protocol === 'https:' || isLocalHttp
    if (!isSecure) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'FIDO2 / WebAuthn requiere un origen HTTPS seguro o localhost.'
      )
    }

    const originHost = parsed.hostname.toLowerCase()
    if (originHost !== hostWithoutPort && !allowedCorsOrigins.includes(parsed.origin)) {
      throw new AppError(
        403,
        'UNAUTHORIZED',
        'El origen de la solicitud FIDO2 no coincide con el dominio autorizado del servidor.'
      )
    }

    return {
      rpName: 'AES Nexus ERP',
      rpID: originHost,
      expectedOrigin: parsed.origin,
    }
  }

  return {
    rpName: 'AES Nexus ERP',
    rpID: hostWithoutPort,
    expectedOrigin: `${safeProto}://${rawHost}`,
  }
}

export function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url')
}

export function base64UrlToUint8Array(b64u: string): Uint8Array<ArrayBuffer> {
  const buf = Buffer.from(b64u, 'base64url')
  const ab = new ArrayBuffer(buf.length)
  const view = new Uint8Array(ab)
  view.set(buf)
  return view
}
