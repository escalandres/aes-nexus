import argon2 from 'argon2'
import { verifyPasswordScrypt } from '../db/storage.ts'

// OWASP-recommended Argon2id baseline (19 MiB RAM, 2 iterations, 1 thread)
export const ARGON2ID_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  hashLength: 32,
} as const

export interface PasswordVerificationResult {
  valid: boolean
  needsRehash: boolean
}

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON2ID_OPTIONS)
}

export async function verifyPassword(
  password: string,
  storedHash: string | null | undefined
): Promise<PasswordVerificationResult> {
  const cleanHash = typeof storedHash === 'string' ? storedHash.trim() : ''
  if (!cleanHash || !password) {
    return { valid: false, needsRehash: false }
  }

  if (cleanHash.startsWith('$argon2')) {
    try {
      const valid = await argon2.verify(cleanHash, password)
      if (!valid) {
        return { valid: false, needsRehash: false }
      }
      const needsRehash =
        !cleanHash.startsWith('$argon2id$') || argon2.needsRehash(cleanHash, ARGON2ID_OPTIONS)
      return { valid: true, needsRehash }
    } catch {
      return { valid: false, needsRehash: false }
    }
  }

  // Legacy scrypt (`salt:hex`) backwards-compatibility check with automatic upgrade flag
  try {
    const valid = verifyPasswordScrypt(password, cleanHash)
    return { valid, needsRehash: valid }
  } catch {
    return { valid: false, needsRehash: false }
  }
}
