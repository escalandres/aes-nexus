import crypto from 'node:crypto'
import QRCode from 'qrcode'
import { env } from '../config/env.ts'

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const TOTP_STEP_SECONDS = 30
const TOTP_DIGITS = 6
const AES_ALGO = 'aes-256-gcm'

function getMfaEncryptionKey(): Buffer {
  return crypto.createHash('sha256').update(`aes-nexus-mfa:${env.jwtSecret}`).digest()
}

export function encodeBase32(buffer: Buffer): string {
  let bits = 0
  let value = 0
  let output = ''

  for (const byte of buffer) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  }
  return output
}

export function decodeBase32(input: string): Buffer {
  const clean = input.trim().toUpperCase().replace(/=+$/g, '').replace(/[\s-]+/g, '')
  let bits = 0
  let value = 0
  const bytes: number[] = []

  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch)
    if (idx === -1) {
      throw new Error('Invalid Base32 character in TOTP secret')
    }
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }

  return Buffer.from(bytes)
}

export function generateTotpSecret(byteLength = 20): string {
  return encodeBase32(crypto.randomBytes(byteLength))
}

export function buildOtpAuthUri(params: {
  secret: string
  email: string
  issuer?: string
}): string {
  const issuer = params.issuer?.trim() || 'AES Nexus'
  const account = params.email.trim()
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`
  const query = [
    `secret=${encodeURIComponent(params.secret)}`,
    `issuer=${encodeURIComponent(issuer)}`,
    'algorithm=SHA1',
    `digits=${TOTP_DIGITS}`,
    `period=${TOTP_STEP_SECONDS}`,
  ].join('&')
  return `otpauth://totp/${label}?${query}`
}

export async function generateQrDataUrl(otpAuthUri: string): Promise<string> {
  return QRCode.toDataURL(otpAuthUri, {
    width: 224,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#1d2b26',
      light: '#ffffff',
    },
  })
}

export function computeTotpAtCounter(secretBase32: string, counter: number): string {
  const key = decodeBase32(secretBase32)
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(counter), 0)

  const hmac = crypto.createHmac('sha1', key).update(msg).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff)

  const otp = binCode % 10 ** TOTP_DIGITS
  return String(otp).padStart(TOTP_DIGITS, '0')
}

export function verifyTotpCode(
  secretBase32: string,
  submittedCode: string,
  windowSteps = 2,
  nowMs = Date.now()
): boolean {
  const clean = submittedCode.trim().replace(/\s+/g, '')
  if (!/^\d{6}$/.test(clean)) {
    return false
  }

  const currentCounter = Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS)
  const targetBuf = Buffer.from(clean, 'utf8')

  for (let delta = -windowSteps; delta <= windowSteps; delta += 1) {
    const candidate = computeTotpAtCounter(secretBase32, currentCounter + delta)
    const candidateBuf = Buffer.from(candidate, 'utf8')
    if (
      candidateBuf.length === targetBuf.length &&
      crypto.timingSafeEqual(candidateBuf, targetBuf)
    ) {
      return true
    }
  }
  return false
}

export function encryptMfaSecret(plainSecret: string): string {
  const key = getMfaEncryptionKey()
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv(AES_ALGO, key, iv)
  const encrypted = Buffer.concat([cipher.update(plainSecret, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  return `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`
}

export function decryptMfaSecret(payload: string): string {
  const parts = String(payload || '').split(':')
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Formato de secreto MFA inválido.')
  }
  const [, ivB64, tagB64, dataB64] = parts
  const key = getMfaEncryptionKey()
  const decipher = crypto.createDecipheriv(AES_ALGO, key, Buffer.from(ivB64, 'base64'))
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'))
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ])
  return decrypted.toString('utf8')
}

export function hashRecoveryCode(code: string): string {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  return crypto.createHash('sha256').update(normalized).digest('hex')
}

export function generateRecoveryCodes(count = 6): {
  plainCodes: string[]
  hashedCodes: string[]
} {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const plainCodes: string[] = []
  const hashedCodes: string[] = []

  for (let i = 0; i < count; i += 1) {
    const bytes = crypto.randomBytes(8)
    let raw = ''
    for (let j = 0; j < 8; j += 1) {
      raw += alphabet[bytes[j] % alphabet.length]
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`
    plainCodes.push(formatted)
    hashedCodes.push(hashRecoveryCode(formatted))
  }

  return { plainCodes, hashedCodes }
}
