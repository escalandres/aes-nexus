import net from 'node:net'
import { AppError } from '../errors/AppError.ts'

export function normalizeClientIp(rawIp: string | undefined | null): string {
  if (!rawIp) return ''
  let ip = rawIp.trim()
  if (ip.includes(',')) {
    ip = ip.split(',')[0].trim()
  }
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7)
  }
  return ip
}

function ipv4ToInt(ip: string): number | null {
  if (net.isIPv4(ip) === false) return null
  const parts = ip.split('.').map((p) => Number(p))
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null
  }
  return ((parts[0] << 24) >>> 0) + ((parts[1] << 16) >>> 0) + ((parts[2] << 8) >>> 0) + (parts[3] >>> 0)
}

function parseAllowlistEntries(raw: string): string[] {
  return raw
    .split(/[\n,;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
}

export function validateIpAllowlist(raw: string | undefined): string {
  const cleaned = raw?.trim() || ''
  if (!cleaned) return ''

  const entries = parseAllowlistEntries(cleaned)
  for (const entry of entries) {
    if (entry.includes('/')) {
      const [baseIp, prefixRaw] = entry.split('/')
      const prefix = Number(prefixRaw)
      if (!net.isIPv4(baseIp) || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
        throw new AppError(
          422,
          'VALIDATION_ERROR',
          `Entrada CIDR inválida en ipAllowlist: '${entry}'. Usa formato IPv4/prefijo (ej. 190.10.20.0/24).`
        )
      }
    } else if (net.isIP(entry) === 0) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        `Dirección IP inválida en ipAllowlist: '${entry}'.`
      )
    }
  }

  return entries.join(', ')
}

export function isIpAllowed(rawClientIp: string | undefined | null, allowlist: string | undefined): boolean {
  const cleanedAllowlist = allowlist?.trim() || ''
  if (!cleanedAllowlist) return true

  const clientIp = normalizeClientIp(rawClientIp)
  if (!clientIp) return false

  const clientInt = ipv4ToInt(clientIp)
  const entries = parseAllowlistEntries(cleanedAllowlist)

  for (const entry of entries) {
    if (entry.includes('/')) {
      const [baseIp, prefixRaw] = entry.split('/')
      const prefix = Number(prefixRaw)
      const baseInt = ipv4ToInt(baseIp)
      if (baseInt !== null && clientInt !== null && Number.isInteger(prefix) && prefix >= 0 && prefix <= 32) {
        const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
        if ((clientInt & mask) === (baseInt & mask)) {
          return true
        }
      }
    } else {
      const normalizedEntry = normalizeClientIp(entry)
      if (normalizedEntry === clientIp) {
        return true
      }
    }
  }

  return false
}
