import { env } from '../config/env.js'
import { matchRoom, realtimeEnvelopeSchema } from './protocol.js'

export const CHAT_FRAME_TYPE = 'chat.message'

const MATCH_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
const MAX_CHAT_TEXT_LENGTH = 240

function safeString(value, maxLength) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  return trimmed.slice(0, maxLength)
}

// Whitelists the public chat fields. Anything else on the input object
// (moderation status, reasons, moderator ids, emails) can never reach a client.
export function toChatFrame(message) {
  if (!message || typeof message !== 'object') return null

  const matchId = typeof message.matchId === 'string' ? message.matchId : ''
  if (!MATCH_ID_PATTERN.test(matchId)) return null

  const id = safeString(message.id, 64)
  if (!id) return null

  const text = typeof message.text === 'string' ? message.text : ''
  if (text.trim().length === 0 || text.length > MAX_CHAT_TEXT_LENGTH) return null

  const author = safeString(message.author, 80) ?? 'Fan'
  const authorId = safeString(message.authorId, 64)
  const at = safeString(message.at, 40) ?? safeString(message.createdAt, 40)
  const createdAt = safeString(message.createdAt, 40) ?? at
  if (!at || !createdAt) return null

  return {
    type: CHAT_FRAME_TYPE,
    data: {
      id,
      matchId,
      text,
      author,
      ...(authorId ? { authorId } : {}),
      initials: safeString(message.initials, 4) ?? '??',
      tone: safeString(message.tone, 16) ?? 'ice',
      at,
      createdAt,
    },
  }
}

export function createChatEventPublisher({
  redis,
  channel = env.ws.realtimeChannel,
  now = () => Date.now(),
} = {}) {
  if (!redis) throw new TypeError('createChatEventPublisher requires a Redis client.')

  async function publishMessage({ matchId, message } = {}) {
    const frame = toChatFrame({
      ...(message && typeof message === 'object' ? message : {}),
      matchId: message?.matchId ?? matchId,
    })
    if (!frame) throw new TypeError('publishChatMessage requires a valid chat message.')

    const envelope = realtimeEnvelopeSchema.parse({
      room: matchRoom(frame.data.matchId),
      frame,
      publishedAt: now(),
      source: 'chat',
      eventId: frame.data.id,
    })

    const receivers = await redis.publish(channel, JSON.stringify(envelope))
    return { frame, envelope, receivers }
  }

  return { publishMessage, channel }
}

export function publishChatMessage(redis, params = {}) {
  return createChatEventPublisher({ redis }).publishMessage(params)
}
