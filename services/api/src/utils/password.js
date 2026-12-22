import argon2 from 'argon2'

// OWASP Password Storage Cheat Sheet baseline for Argon2id (19 MiB, t=2, p=1).
export const ARGON2_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  hashLength: 32,
})

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new TypeError('Password must be a non-empty string.')
  }
  return argon2.hash(password, ARGON2_OPTIONS)
}

export async function verifyPassword(passwordHash, password) {
  if (typeof passwordHash !== 'string' || passwordHash.length === 0) return false
  if (typeof password !== 'string') return false

  try {
    return await argon2.verify(passwordHash, password)
  } catch {
    return false
  }
}

export function passwordNeedsRehash(passwordHash) {
  if (typeof passwordHash !== 'string' || passwordHash.length === 0) return true
  try {
    return argon2.needsRehash(passwordHash, ARGON2_OPTIONS)
  } catch {
    return true
  }
}
