import { env } from '../config/env.js'
import { accessTokenService } from '../config/tokens.js'
import { prisma } from '../lib/prisma.js'
import { ApiError } from '../utils/ApiError.js'

const BEARER_HEADER_PATTERN = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/

function readBearerToken(req) {
  const header = req.get('authorization')
  if (typeof header !== 'string' || header.trim() === '') {
    return { token: null, malformed: false }
  }
  const match = BEARER_HEADER_PATTERN.exec(header.trim())
  if (!match) return { token: null, malformed: true }
  return { token: match[1], malformed: false }
}

async function resolveAuth(token) {
  const claims = accessTokenService.verify(token)
  if (!claims.sessionId) {
    throw new ApiError('Access token is invalid.', { status: 401, code: 'TOKEN_INVALID' })
  }

  const session = await prisma.authSession.findUnique({
    where: { id: claims.sessionId },
    select: {
      id: true,
      userId: true,
      familyId: true,
      expiresAt: true,
      revokedAt: true,
      lastUsedAt: true,
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      },
    },
  })

  if (!session || session.userId !== claims.userId) {
    throw new ApiError('Session is no longer valid.', { status: 401, code: 'SESSION_INVALID' })
  }
  if (session.revokedAt) {
    throw new ApiError('Session has been revoked.', { status: 401, code: 'SESSION_REVOKED' })
  }
  const now = Date.now()
  if (session.expiresAt.getTime() <= now) {
    throw new ApiError('Session has expired.', { status: 401, code: 'SESSION_EXPIRED' })
  }
  const inactivityCutoff = now - env.session.inactivityTtlSeconds * 1000
  if (session.lastUsedAt.getTime() <= inactivityCutoff) {
    throw new ApiError('Session has expired.', { status: 401, code: 'SESSION_EXPIRED' })
  }
  if (!session.user || session.user.status !== 'ACTIVE') {
    throw new ApiError('Account is not active.', { status: 403, code: 'ACCOUNT_INACTIVE' })
  }

  // Role is resolved from the database, never from client input or a stale
  // token claim, so privilege changes take effect immediately.
  const user = session.user
  return {
    userId: user.id,
    role: user.role,
    sessionId: session.id,
    familyId: session.familyId,
    issuedAt: claims.issuedAt,
    expiresAt: claims.expiresAt,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
  }
}

async function authenticateRequest(req, res, next) {
  const { token, malformed } = readBearerToken(req)
  if (malformed) {
    next(new ApiError('Authorization header is malformed.', { status: 401, code: 'TOKEN_MALFORMED' }))
    return
  }
  if (!token) {
    next(new ApiError('Authentication is required.', { status: 401, code: 'UNAUTHENTICATED' }))
    return
  }

  try {
    req.auth = await resolveAuth(token)
    next()
  } catch (error) {
    next(error)
  }
}

// Verifies the short-lived access token from `Authorization: Bearer <token>`,
// checks the backing AuthSession and user, and attaches req.auth.
export function authenticate(req, res, next) {
  void authenticateRequest(req, res, next)
}

export async function optionalAuthenticate(req, res, next) {
  const { token, malformed } = readBearerToken(req)
  if (!token || malformed) {
    req.auth = null
    next()
    return
  }

  try {
    req.auth = await resolveAuth(token)
  } catch {
    req.auth = null
  }
  next()
}
