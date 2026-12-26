import { randomBytes } from 'node:crypto'
import { env } from '../config/env.js'
import { logger as defaultLogger } from '../lib/logger.js'
import { prisma as defaultPrisma } from '../lib/prisma.js'
import { redis as defaultRedis } from '../lib/redis.js'
import { ApiError } from '../utils/ApiError.js'
import { matchRoom, realtimeEnvelopeSchema } from '../websocket/protocol.js'
import { createChatRateLimiter } from './chatRateLimit.service.js'

export const FRIEND_ROOM_FRAME_TYPE = 'friend_room.message'

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CODE_LENGTH = 6
const DEFAULT_HISTORY_LIMIT = 50
const AUTHOR_TONES = Object.freeze(['lime', 'ice'])

function generateRoomCode() {
  const bytes = randomBytes(CODE_LENGTH)
  let suffix = ''
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
  }
  return `KB-${suffix}`
}

function initialsFromName(name) {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '??'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

function toneForUserId(userId) {
  let hash = 0
  const text = String(userId ?? '')
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0
  }
  return AUTHOR_TONES[hash % AUTHOR_TONES.length]
}

function serializeRoom(room) {
  const memberList = Array.isArray(room.members)
    ? room.members
        .map((member) => ({
          id: member.user?.id ?? member.userId,
          name: member.user?.name?.trim() || 'Friend',
        }))
        .filter((member) => Boolean(member.id))
    : undefined
  return {
    id: room.id,
    matchId: room.matchId,
    name: room.name,
    code: room.code,
    creatorId: room.creatorId,
    memberCount: room._count?.members ?? memberList?.length ?? 1,
    ...(memberList ? { members: memberList } : {}),
    createdAt: room.createdAt.toISOString(),
  }
}

function serializeMessage(message, { viewerUserId = null, matchId = null } = {}) {
  const author = message.user?.name?.trim() || 'Friend'
  const createdAt = message.createdAt.toISOString()
  return {
    id: message.id,
    roomId: message.roomId,
    matchId: matchId ?? message.room?.matchId ?? null,
    ciphertext: message.ciphertext,
    iv: message.iv,
    version: message.version ?? 1,
    author,
    authorId: message.userId,
    initials: initialsFromName(author),
    tone: toneForUserId(message.userId),
    at: createdAt,
    createdAt,
    ...(viewerUserId ? { mine: message.userId === viewerUserId } : {}),
  }
}

export function createFriendRoomService({
  db = defaultPrisma,
  redis = defaultRedis,
  rateLimiter = null,
  log = defaultLogger,
  realtimeChannel = env.ws.realtimeChannel,
} = {}) {
  const activeRateLimiter = rateLimiter ?? createChatRateLimiter({ redis })

  async function requireMatch(matchId) {
    const match = await db.match.findUnique({
      where: { id: matchId },
      select: { id: true, status: true },
    })
    if (!match) {
      throw new ApiError('Match not found.', { status: 404, code: 'MATCH_NOT_FOUND' })
    }
    return match
  }

  async function requireMembership(roomId, userId) {
    const room = await db.friendRoom.findUnique({
      where: { id: roomId },
      include: {
        members: {
          where: { userId },
          select: { id: true },
        },
      },
    })
    if (!room) {
      throw new ApiError('Friend room not found.', { status: 404, code: 'ROOM_NOT_FOUND' })
    }
    if (!room.members || room.members.length === 0) {
      throw new ApiError('Join this friend room with an invite link or code first.', {
        status: 403,
        code: 'ROOM_ACCESS_DENIED',
      })
    }
    return room
  }

  async function createRoom({ userId, matchId, name }) {
    if (!userId) {
      throw new ApiError('Authentication is required.', { status: 401, code: 'UNAUTHENTICATED' })
    }
    await requireMatch(matchId)

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = generateRoomCode()
      try {
        const room = await db.$transaction(async (tx) => {
          const created = await tx.friendRoom.create({
            data: {
              matchId,
              creatorId: userId,
              name: name.trim(),
              code,
            },
          })
          await tx.friendRoomMember.create({
            data: {
              roomId: created.id,
              userId,
            },
          })
          return tx.friendRoom.findUnique({
            where: { id: created.id },
            include: { _count: { select: { members: true } } },
          })
        })
        log.info('friend room created', { roomId: room.id, matchId, userId })
        return { room: serializeRoom(room) }
      } catch (error) {
        if (error?.code === 'P2002') continue
        throw error
      }
    }
    throw new ApiError('Could not allocate a unique room code. Please try again.', {
      status: 500,
      code: 'ROOM_CODE_CONFLICT',
    })
  }

  async function joinRoom({ userId, code }) {
    if (!userId) {
      throw new ApiError('Authentication is required.', { status: 401, code: 'UNAUTHENTICATED' })
    }
    const normalizedCode = String(code ?? '').trim().toUpperCase()
    const room = await db.friendRoom.findUnique({
      where: { code: normalizedCode },
      include: { _count: { select: { members: true } } },
    })
    if (!room) {
      throw new ApiError('No friend room found for that invite code.', {
        status: 404,
        code: 'ROOM_NOT_FOUND',
      })
    }

    await db.friendRoomMember.upsert({
      where: { roomId_userId: { roomId: room.id, userId } },
      update: {},
      create: { roomId: room.id, userId },
    })

    const updated = await db.friendRoom.findUnique({
      where: { id: room.id },
      include: {
        _count: { select: { members: true } },
        members: { include: { user: { select: { id: true, name: true } } } },
      },
    })
    log.info('user joined friend room', { roomId: room.id, matchId: room.matchId, userId })
    return { room: serializeRoom(updated) }
  }

  async function listUserRooms({ userId, matchId }) {
    if (!userId) {
      throw new ApiError('Authentication is required.', { status: 401, code: 'UNAUTHENTICATED' })
    }
    await requireMatch(matchId)

    const rooms = await db.friendRoom.findMany({
      where: {
        matchId,
        members: { some: { userId } },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { members: true } },
        members: { include: { user: { select: { id: true, name: true } } } },
      },
    })
    return { rooms: rooms.map(serializeRoom) }
  }

  async function listRoomMessages({ userId, roomId, limit = DEFAULT_HISTORY_LIMIT }) {
    if (!userId) {
      throw new ApiError('Authentication is required.', { status: 401, code: 'UNAUTHENTICATED' })
    }
    const room = await requireMembership(roomId, userId)
    const rows = await db.friendMessage.findMany({
      where: { roomId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: { user: { select: { id: true, name: true } } },
    })

    return {
      room: serializeRoom(room),
      messages: rows.reverse().map((row) =>
        serializeMessage(row, { viewerUserId: userId, matchId: room.matchId }),
      ),
    }
  }

  async function postRoomMessage({ userId, roomId, ciphertext, iv, version = 1 }) {
    if (!userId) {
      throw new ApiError('Authentication is required.', { status: 401, code: 'UNAUTHENTICATED' })
    }
    const room = await requireMembership(roomId, userId)

    const rate = await activeRateLimiter.consume(userId)
    if (!rate.allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil((rate.retryAfterMs || rate.windowMs) / 1000))
      throw new ApiError('Too many messages. Please wait a moment before sending again.', {
        status: 429,
        code: 'CHAT_RATE_LIMITED',
        details: { retryAfterSeconds },
        headers: { 'Retry-After': String(retryAfterSeconds) },
      })
    }

    const created = await db.friendMessage.create({
      data: {
        roomId,
        userId,
        ciphertext,
        iv,
        version,
      },
      include: { user: { select: { id: true, name: true } } },
    })

    const broadcastPayload = serializeMessage(created, { matchId: room.matchId })
    if (redis) {
      const envelope = realtimeEnvelopeSchema.parse({
        room: matchRoom(room.matchId),
        frame: {
          type: FRIEND_ROOM_FRAME_TYPE,
          data: broadcastPayload,
        },
        publishedAt: Date.now(),
        source: 'friend_room',
        eventId: created.id,
      })
      await redis.publish(realtimeChannel, JSON.stringify(envelope))
    }

    return {
      message: serializeMessage(created, { viewerUserId: userId, matchId: room.matchId }),
    }
  }

  return {
    createRoom,
    joinRoom,
    listUserRooms,
    listRoomMessages,
    postRoomMessage,
  }
}

export const friendRoomService = createFriendRoomService()
