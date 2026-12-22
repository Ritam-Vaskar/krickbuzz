import { env } from './env.js'
import { signJwt, verifyJwt } from '../utils/jwt.js'
import { ApiError } from '../utils/ApiError.js'

const accessTokenOptions = Object.freeze({
  secret: env.jwt.secret,
  ttlSeconds: env.jwt.accessTtlSeconds,
  issuer: env.jwt.issuer,
  audience: env.jwt.audience,
})

export const accessTokenService = Object.freeze({
  sign({ userId, role, sessionId = null }) {
    return signJwt(
      {
        sub: userId,
        role,
        ...(sessionId ? { sid: sessionId } : {}),
      },
      accessTokenOptions,
    )
  },

  verify(token) {
    const payload = verifyJwt(token, accessTokenOptions)
    if (typeof payload.sub !== 'string' || typeof payload.role !== 'string') {
      throw new ApiError('Access token is invalid.', { status: 401, code: 'TOKEN_INVALID' })
    }
    return {
      userId: payload.sub,
      role: payload.role,
      sessionId: typeof payload.sid === 'string' ? payload.sid : null,
      issuedAt: payload.iat,
      expiresAt: payload.exp,
    }
  },
})

export const refreshTokenTtlSeconds = env.refreshTokenTtlSeconds
