import { env } from '../config/env.js'
import { redis as defaultRedis } from '../lib/redis.js'
import { ApiError } from '../utils/ApiError.js'
import { generateOpaqueToken, hashOpaqueToken } from '../utils/opaqueToken.js'

const TICKET_PREFIX = 'ws:ticket:'
const TICKET_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/

// GET + DEL in one Lua script makes consumption atomic across API instances:
// exactly one handshake can redeem a given ticket.
const CONSUME_SCRIPT = `
local value = redis.call('GET', KEYS[1])
if not value then
  return nil
end
redis.call('DEL', KEYS[1])
return value
`

function ticketKey(token) {
  return `${TICKET_PREFIX}${hashOpaqueToken(token)}`
}

export const wsTicketService = {
  async issue({ userId, role, sessionId, redis = defaultRedis, ttlSeconds = env.ws.ticketTtlSeconds }) {
    const ticket = generateOpaqueToken({ byteLength: 32 })
    const payload = JSON.stringify({ userId, role, sessionId })
    await redis.set(ticketKey(ticket), payload, 'PX', ttlSeconds * 1000)
    return {
      ticket,
      expiresInSeconds: ttlSeconds,
      expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
    }
  },

  async consume(ticket, { redis = defaultRedis } = {}) {
    if (typeof ticket !== 'string' || !TICKET_TOKEN_PATTERN.test(ticket)) {
      return { ok: false, reason: 'invalid' }
    }

    let raw
    try {
      raw = await redis.eval(CONSUME_SCRIPT, 1, ticketKey(ticket))
    } catch (error) {
      throw new ApiError('Unable to verify the WebSocket ticket right now.', {
        status: 503,
        code: 'TICKET_STORE_UNAVAILABLE',
        cause: error,
      })
    }

    if (typeof raw !== 'string' || raw.length === 0) {
      return { ok: false, reason: 'invalid_or_expired' }
    }

    try {
      const parsed = JSON.parse(raw)
      if (
        typeof parsed?.userId !== 'string' ||
        typeof parsed?.role !== 'string' ||
        typeof parsed?.sessionId !== 'string'
      ) {
        return { ok: false, reason: 'invalid' }
      }
      return { ok: true, userId: parsed.userId, role: parsed.role, sessionId: parsed.sessionId }
    } catch {
      return { ok: false, reason: 'invalid' }
    }
  },
}
