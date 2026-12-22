import { env } from '../config/env.js'
import { logger as defaultLogger } from '../lib/logger.js'
import { prisma } from '../lib/prisma.js'
import { redis } from '../lib/redis.js'
import { ApiError } from '../utils/ApiError.js'
import { publishChatMessage } from '../websocket/chatEvents.js'
import { createChatRateLimiter } from './chatRateLimit.service.js'
import { ModerationUnavailableError, moderationService } from './moderation.service.js'

const TONES = Object.freeze(['lime', 'ice', 'ember'])
const MAX_HISTORY_LIMIT = 100

const CHAT_MESSAGE_SELECT = Object.freeze({
  id: true,
  matchId: true,
  userId: true,
  body: true,
  createdAt: true,
  user: { select: { id: true, name: true } },
})

function clampHistoryLimit(limit, fallback) {
  if (!Number.isInteger(limit)) return fallback
  return Math.min(Math.max(limit, 1), MAX_HISTORY_LIMIT)
}

export function buildInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return '??'
  const first = Array.from(parts[0])[0] ?? ''
  const last = parts.length > 1 ? (Array.from(parts[parts.length - 1])[0] ?? '') : ''
  return `${first}${last}`.toUpperCase() || '??'
}

export function toneFor(seed) {
  const value = String(seed || '')
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0
  }
  return TONES[hash % TONES.length]
}

// Public projection only. Moderation columns are never selected for reads and
// are never part of this shape.
export function serializeChatMessage(row, { viewerUserId = null, includeMine = true } = {}) {
  const authorName = row.user?.name ?? 'Fan'
  const createdAt = row.createdAt instanceof Date ? row.createdAt.toISOString() : new Date(row.createdAt).toISOString()

  const message = {
    id: row.id,
    matchId: row.matchId,
    text: row.body,
    author: authorName,
    authorId: row.userId,
    initials: buildInitials(authorName),
    tone: toneFor(row.userId),
    at: createdAt,
    createdAt,
  }

  if (includeMine) message.mine = Boolean(viewerUserId) && row.userId === viewerUserId
  return message
}

export function createChatService({
  db = prisma,
  redisClient = redis,
  moderation = moderationService,
  rateLimiter = createChatRateLimiter({ redisClient }),
  publisher = (params) => publishChatMessage(redisClient, params),
  log = defaultLogger,
} = {}) {
  const fallbackHistoryLimit = env.chat.historyLimit

  async function requireMatch(matchId, select = { id: true }) {
    const match = await db.match.findUnique({ where: { id: matchId }, select })
    if (!match) {
      throw new ApiError('Match not found.', { status: 404, code: 'MATCH_NOT_FOUND' })
    }
    return match
  }

  async function consumeRateLimit(userId) {
    try {
      return await rateLimiter.consume(userId)
    } catch (error) {
      log.error('chat rate limiter unavailable', { errorName: error?.name ?? 'Error' })
      throw new ApiError('Chat is temporarily unavailable. Please try again shortly.', {
        status: 503,
        code: 'CHAT_UNAVAILABLE',
        expose: true,
        headers: { 'Retry-After': '5' },
      })
    }
  }

  async function moderate(text, { matchId, userId }) {
    let result
    try {
      result = await moderation.moderateText({ text, matchId, userId })
    } catch (error) {
      if (error instanceof ModerationUnavailableError || error?.code === 'MODERATION_UNAVAILABLE') {
        log.warn('chat moderation unavailable; message rejected', { matchId, userId })
        throw new ApiError('Chat moderation is temporarily unavailable. Please try again in a few seconds.', {
          status: 503,
          code: 'MODERATION_UNAVAILABLE',
          expose: true,
          headers: { 'Retry-After': '5' },
          details: { retryAfterSeconds: 5 },
        })
      }
      throw error
    }

    if (!result || typeof result.allowed !== 'boolean') {
      log.warn('chat moderation returned no decision; message rejected', { matchId, userId })
      throw new ApiError('Chat moderation is temporarily unavailable. Please try again in a few seconds.', {
        status: 503,
        code: 'MODERATION_UNAVAILABLE',
        expose: true,
        headers: { 'Retry-After': '5' },
        details: { retryAfterSeconds: 5 },
      })
    }

    return result
  }

  async function listMessages({ matchId, viewerUserId = null, limit } = {}) {
    await requireMatch(matchId, { id: true })

    const take = clampHistoryLimit(limit, fallbackHistoryLimit)
    const rows = await db.chatMessage.findMany({
      where: { matchId, moderationStatus: 'APPROVED', deletedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      select: CHAT_MESSAGE_SELECT,
    })

    return {
      messages: rows.reverse().map((row) => serializeChatMessage(row, { viewerUserId })),
    }
  }

  async function postMessage({ matchId, user, text }) {
    if (!user?.userId) {
      throw new ApiError('Authentication is required.', { status: 401, code: 'UNAUTHENTICATED' })
    }

    const match = await requireMatch(matchId, { id: true, status: true })
    if (match.status === 'COMPLETED') {
      throw new ApiError('Fan chat is closed for this match.', { status: 409, code: 'CHAT_CLOSED' })
    }

    const messageText = typeof text === 'string' ? text.trim() : ''
    if (messageText.length === 0 || messageText.length > 240) {
      throw new ApiError('Request validation failed.', { status: 400, code: 'VALIDATION_ERROR' })
    }

    const rate = await consumeRateLimit(user.userId)
    if (!rate.allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil((rate.retryAfterMs || rate.windowMs) / 1000))
      throw new ApiError('Too many chat messages. Please wait a moment before posting again.', {
        status: 429,
        code: 'CHAT_RATE_LIMITED',
        details: { retryAfterSeconds },
        headers: { 'Retry-After': String(retryAfterSeconds) },
      })
    }

    const verdict = await moderate(messageText, { matchId, userId: user.userId })
    if (!verdict.allowed) {
      log.info('chat message rejected', {
        matchId,
        userId: user.userId,
        source: verdict.source ?? 'unknown',
        category: verdict.category ?? 'OTHER',
      })
      throw new ApiError('That message breaks the fan chat rules. Please rephrase and try again.', {
        status: 422,
        code: 'MESSAGE_BLOCKED',
      })
    }

    const created = await db.chatMessage.create({
      data: {
        matchId,
        userId: user.userId,
        body: messageText,
        moderationStatus: 'APPROVED',
        moderationReason: null,
        moderatedAt: new Date(),
      },
      select: CHAT_MESSAGE_SELECT,
    })

    const broadcastMessage = serializeChatMessage(created, { includeMine: false })
    const publicMessage = serializeChatMessage(created, { viewerUserId: user.userId })

    try {
      await publisher({ matchId, message: broadcastMessage })
    } catch (error) {
      // The approved message is already durable and available via history, so
      // a transient Pub/Sub failure must not turn the post into a client error
      // that invites duplicate retries.
      log.error('failed to publish chat message', {
        matchId,
        messageId: created.id,
        errorName: error?.name ?? 'Error',
      })
    }

    return { message: publicMessage }
  }

  return { listMessages, postMessage }
}

export const chatService = createChatService()
