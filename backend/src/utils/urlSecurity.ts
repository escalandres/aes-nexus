import net from 'node:net'
import { AppError } from '../errors/AppError.ts'

export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true
  }

  const ipVersion = net.isIP(lower)
  if (ipVersion === 4) {
    const parts = lower.split('.').map((n) => Number(n))
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true
    const [a, b] = parts
    if (a === 10) return true
    if (a === 127) return true
    if (a === 0) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    return false
  }

  if (ipVersion === 6) {
    if (lower === '::1' || lower === '::') return true
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) return true
    if (lower.startsWith('::ffff:')) {
      return isPrivateOrLoopbackHost(lower.slice(7))
    }
    return false
  }

  return false
}

export function assertSafeExternalUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new AppError(422, 'VALIDATION_ERROR', 'La URL del endpoint externo no tiene un formato válido.')
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AppError(422, 'VALIDATION_ERROR', 'El endpoint externo debe utilizar protocolo http:// o https://.')
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Por seguridad, no se permiten direcciones locales o redes privadas en conectores externos.'
    )
  }
  return parsed.toString()
}
