import { randomBytes } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { env } from '../config/env.js'
import { accessTokenService } from '../config/tokens.js'
import { prisma } from '../lib/prisma.js'
import { toPublicUser, userRepository } from '../repositories/user.repository.js'
import { ApiError } from '../utils/ApiError.js'
import { hashOpaqueToken, generateOpaqueToken } from '../utils/opaqueToken.js'
import { hashPassword, passwordNeedsRehash, verifyPassword } from '../utils/password.js'
import { logSecurityEvent } from './securityEvent.service.js'

// A valid Argon2id hash used to equalize work when an email does not exist.
const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$fSjMTwUWfvV5gfXncC/zgg$e5p1A/Yps43dCzSSQXrUtN8dLsc1o+a5BIemIG0nZTI'

const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password.'
const MAX_USER_AGENT_LENGTH = 512
const MAX_IP_LENGTH = 45

function newFamilyId() {
  return randomBytes(32).toString('hex')
}

function sessionExpiryFrom(now) {
  return new Date(now.getTime() + env.refreshTokenTtlSeconds * 1000)
}

function normalizeMeta(meta = {}) {
  const userAgent = typeof meta.userAgent === 'string' ? meta.userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null
  const ipAddress = typeof meta.ipAddress === 'string' ? meta.ipAddress.slice(0, MAX_IP_LENGTH) : null
  return { userAgent, ipAddress }
}

function invalidCredentials() {
  return new ApiError(INVALID_CREDENTIALS_MESSAGE, { status: 401, code: 'INVALID_CREDENTIALS' })
}

function refreshFailure(message, code) {
  return new ApiError(message, { status: 401, code })
}

function buildSessionData({ userId, refreshTokenHash, familyId, now, meta }) {
  const { userAgent, ipAddress } = normalizeMeta(meta)
  return {
    userId,
    refreshTokenHash,
    familyId,
    expiresAt: sessionExpiryFrom(now),
    lastUsedAt: now,
    userAgent,
    ipAddress,
  }
}

function issueRefreshToken() {
  return generateOpaqueToken({ byteLength: 48 })
}

async function createSessionForUser(user, meta, { db = prisma, familyId = newFamilyId(), now = new Date() } = {}) {
  const refreshToken = issueRefreshToken()
  const refreshTokenHash = hashOpaqueToken(refreshToken)
  const session = await db.authSession.create({
    data: buildSessionData({ userId: user.id, refreshTokenHash, familyId, now, meta }),
  })
  const token = accessTokenService.sign({ userId: user.id, role: user.role, sessionId: session.id })
  return { session, refreshToken, token }
}

export const authService = {
  async signup({ name, email, password, meta = {} }) {
    const passwordHash = await hashPassword(password)

    let user
    try {
      user = await userRepository.create({ name, email, passwordHash, role: 'FAN' })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ApiError('Unable to create an account with those details.', {
          status: 409,
          code: 'EMAIL_UNAVAILABLE',
        })
      }
      throw error
    }

    const { token, refreshToken } = await createSessionForUser(user, meta)
    return { token, refreshToken, user, accessTokenExpiresIn: env.jwt.accessTtlSeconds }
  },

  async login({ email, password, meta = {} }) {
    const user = await userRepository.findForAuthentication(email)

    if (!user || user.status !== 'ACTIVE') {
      await verifyPassword(DUMMY_PASSWORD_HASH, password)
      throw invalidCredentials()
    }

    const passwordValid = await verifyPassword(user.passwordHash, password)
    if (!passwordValid) {
      throw invalidCredentials()
    }

    let passwordHash = user.passwordHash
    if (passwordNeedsRehash(user.passwordHash)) {
      passwordHash = await hashPassword(password)
      await userRepository.updatePasswordHash(user.id, passwordHash)
    }

    await userRepository.touchLastLogin(user.id)
    const { token, refreshToken } = await createSessionForUser(user, meta)
    return { token, refreshToken, user: toPublicUser(user), accessTokenExpiresIn: env.jwt.accessTtlSeconds }
  },

  async refresh({ refreshToken, meta = {} }) {
    if (typeof refreshToken !== 'string' || refreshToken.length < 32 || refreshToken.length > 256) {
      return { status: 'missing' }
    }

    const tokenHash = hashOpaqueToken(refreshToken)
    const now = new Date()
    const inactivityCutoff = new Date(now.getTime() - env.session.inactivityTtlSeconds * 1000)

    // The row lock serializes rotations for the same token across processes.
    // Any later request for an already-rotated or revoked row is handled as
    // reuse and revokes the whole family inside the same transaction.
    const result = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM auth_sessions WHERE refresh_token_hash = ${tokenHash} FOR UPDATE`

        const session = await tx.authSession.findUnique({
          where: { refreshTokenHash: tokenHash },
          include: {
            user: {
              select: { id: true, email: true, name: true, role: true, status: true, createdAt: true, updatedAt: true },
            },
          },
        })

        if (!session) return { status: 'invalid' }

        if (session.revokedAt) {
          await tx.authSession.updateMany({
            where: { familyId: session.familyId, revokedAt: null },
            data: { revokedAt: now, revokedReason: 'reuse_detected' },
          })
          return {
            status: 'reuse',
            userId: session.userId,
            sessionId: session.id,
            familyId: session.familyId,
          }
        }

        if (session.expiresAt <= now) {
          await tx.authSession.updateMany({
            where: { id: session.id, revokedAt: null },
            data: { revokedAt: now, revokedReason: 'expired' },
          })
          return { status: 'expired', userId: session.userId, sessionId: session.id }
        }

        if (session.lastUsedAt <= inactivityCutoff) {
          await tx.authSession.updateMany({
            where: { id: session.id, revokedAt: null },
            data: { revokedAt: now, revokedReason: 'inactive' },
          })
          return { status: 'inactive', userId: session.userId, sessionId: session.id }
        }

        if (!session.user || session.user.status !== 'ACTIVE') {
          await tx.authSession.updateMany({
            where: { userId: session.userId, revokedAt: null },
            data: { revokedAt: now, revokedReason: 'account_inactive' },
          })
          return { status: 'account_inactive', userId: session.userId, sessionId: session.id }
        }

        const newRefreshToken = issueRefreshToken()
        const newTokenHash = hashOpaqueToken(newRefreshToken)
        const { userAgent, ipAddress } = normalizeMeta(meta)

        // Claim the old row with a conditional update; only one concurrent
        // request can move it from active -> rotated.
        const claimed = await tx.authSession.updateMany({
          where: { id: session.id, revokedAt: null, refreshTokenHash: tokenHash },
          data: { revokedAt: now, revokedReason: 'rotated', lastUsedAt: now },
        })
        if (claimed.count !== 1) {
          await tx.authSession.updateMany({
            where: { familyId: session.familyId, revokedAt: null },
            data: { revokedAt: now, revokedReason: 'reuse_detected' },
          })
          return {
            status: 'reuse',
            userId: session.userId,
            sessionId: session.id,
            familyId: session.familyId,
          }
        }

        const replacement = await tx.authSession.create({
          data: {
            userId: session.userId,
            refreshTokenHash: newTokenHash,
            familyId: session.familyId,
            expiresAt: sessionExpiryFrom(now),
            lastUsedAt: now,
            userAgent,
            ipAddress,
          },
        })
        await tx.authSession.update({
          where: { id: session.id },
          data: { replacedBySessionId: replacement.id },
        })

        return {
          status: 'rotated',
          user: toPublicUser(session.user),
          session: replacement,
          refreshToken: newRefreshToken,
        }
      },
      { maxWait: 5000, timeout: 15000 },
    )

    if (result.status === 'rotated') {
      const token = accessTokenService.sign({
        userId: result.user.id,
        role: result.user.role,
        sessionId: result.session.id,
      })
      return {
        status: 'rotated',
        token,
        user: result.user,
        refreshToken: result.refreshToken,
        accessTokenExpiresIn: env.jwt.accessTtlSeconds,
      }
    }

    if (result.status === 'reuse') {
      logSecurityEvent('refresh_token_reuse_detected', {
        userId: result.userId,
        sessionId: result.sessionId,
        familyId: result.familyId,
      })
      return { status: 'reuse' }
    }

    return { status: result.status }
  },

  async logout({ refreshToken }) {
    if (typeof refreshToken !== 'string' || refreshToken.length < 32 || refreshToken.length > 256) {
      return { revoked: false }
    }

    const tokenHash = hashOpaqueToken(refreshToken)
    const now = new Date()

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM auth_sessions WHERE refresh_token_hash = ${tokenHash} FOR UPDATE`
      const session = await tx.authSession.findUnique({ where: { refreshTokenHash: tokenHash } })
      if (!session || session.revokedAt) return { revoked: false }

      await tx.authSession.update({
        where: { id: session.id },
        data: { revokedAt: now, revokedReason: 'logout' },
      })
      return { revoked: true, userId: session.userId, sessionId: session.id }
    })
  },

  async logoutAll(userId) {
    const now = new Date()
    const result = await prisma.authSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now, revokedReason: 'logout_all' },
    })
    return { revokedSessions: result.count }
  },

  async listSessions(userId, currentSessionId = null) {
    const now = new Date()
    const sessions = await prisma.authSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { lastUsedAt: 'desc' },
      select: {
        id: true,
        familyId: true,
        createdAt: true,
        lastUsedAt: true,
        expiresAt: true,
        userAgent: true,
        ipAddress: true,
      },
    })
    return sessions.map((session) => ({
      id: session.id,
      familyId: session.familyId,
      createdAt: session.createdAt,
      lastUsedAt: session.lastUsedAt,
      expiresAt: session.expiresAt,
      userAgent: session.userAgent,
      ipAddress: session.ipAddress,
      current: session.id === currentSessionId,
    }))
  },

  async revokeSession(userId, sessionId) {
    const now = new Date()
    const result = await prisma.authSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: now, revokedReason: 'revoked_by_user' },
    })
    if (result.count === 0) {
      throw new ApiError('Session not found.', { status: 404, code: 'SESSION_NOT_FOUND' })
    }
    return { revoked: true }
  },

  async changePassword({ userId, currentPassword, newPassword }) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, passwordHash: true, status: true },
    })
    if (!user || user.status !== 'ACTIVE') {
      throw new ApiError('Account is not available.', { status: 403, code: 'ACCOUNT_INACTIVE' })
    }

    const valid = await verifyPassword(user.passwordHash, currentPassword)
    if (!valid) {
      throw new ApiError('Current password is incorrect.', { status: 400, code: 'INVALID_CURRENT_PASSWORD' })
    }

    const passwordHash = await hashPassword(newPassword)
    const now = new Date()
    const [, revoked] = await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      prisma.authSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'password_changed' },
      }),
    ])
    return { revokedSessions: revoked.count }
  },

  async cleanupExpiredSessions({ now = new Date() } = {}) {
    const inactivityCutoff = new Date(now.getTime() - env.session.inactivityTtlSeconds * 1000)

    // Keep revoked rows until expiry so replayed tokens can still be mapped to
    // their family; expired and inactive sessions are deleted outright.
    const result = await prisma.authSession.deleteMany({
      where: {
        OR: [
          { expiresAt: { lte: now } },
          { revokedAt: null, lastUsedAt: { lte: inactivityCutoff } },
        ],
      },
    })
    return { deleted: result.count }
  },
}
