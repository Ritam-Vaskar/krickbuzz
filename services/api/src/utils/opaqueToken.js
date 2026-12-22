import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

const DEFAULT_TOKEN_BYTES = 48

export function generateOpaqueToken({ byteLength = DEFAULT_TOKEN_BYTES } = {}) {
  if (!Number.isInteger(byteLength) || byteLength < 32 || byteLength > 128) {
    throw new RangeError('Opaque token byte length must be an integer between 32 and 128.')
  }
  return randomBytes(byteLength).toString('base64url')
}

export function hashOpaqueToken(token) {
  if (typeof token !== 'string') throw new TypeError('Token must be a string.')
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function timingSafeEqualStrings(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false
  const leftBytes = Buffer.from(left, 'utf8')
  const rightBytes = Buffer.from(right, 'utf8')
  if (leftBytes.length !== rightBytes.length) return false
  return timingSafeEqual(leftBytes, rightBytes)
}
