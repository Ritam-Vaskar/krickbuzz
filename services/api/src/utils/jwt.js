import jwt from 'jsonwebtoken'
import { ApiError } from './ApiError.js'

const ALGORITHM = 'HS256'

export function signJwt(payload, { secret, ttlSeconds, issuer, audience }) {
  return jwt.sign(payload, secret, {
    algorithm: ALGORITHM,
    expiresIn: ttlSeconds,
    issuer,
    audience,
  })
}

export function verifyJwt(token, { secret, issuer, audience }) {
  try {
    return jwt.verify(token, secret, {
      algorithms: [ALGORITHM],
      issuer,
      audience,
    })
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new ApiError('Access token has expired.', { status: 401, code: 'TOKEN_EXPIRED' })
    }
    throw new ApiError('Access token is invalid.', { status: 401, code: 'TOKEN_INVALID' })
  }
}
