import { randomUUID } from 'node:crypto'
import { env } from '../config/env.js'
import { redis } from '../lib/redis.js'

// Atomic sliding-window limiter: trims entries older than the window, counts
// the rest, and only records the attempt when it is within the limit. Because
// the state lives in Redis, every API instance enforces the same per-user cap.
const SLIDING_WINDOW_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
local windowStart = now - window

redis.call('ZREMRANGEBYSCORE', key, '-inf', windowStart)
local count = redis.call('ZCARD', key)

if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retryAfterMs = window
  if oldest[2] then
    retryAfterMs = tonumber(oldest[2]) + window - now
    if retryAfterMs < 1 then retryAfterMs = 1 end
  end
  redis.call('PEXPIRE', key, window)
  return {0, count, retryAfterMs}
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, count + 1, 0}
`

export const CHAT_RATE_LIMIT_KEY_PREFIX = 'rl:chat:user:'

export function createChatRateLimiter({
  redisClient = redis,
  windowMs = env.chat.rateLimitWindowMs,
  limit = env.chat.rateLimitMax,
  keyPrefix = CHAT_RATE_LIMIT_KEY_PREFIX,
  now = () => Date.now(),
} = {}) {
  if (!redisClient) throw new TypeError('createChatRateLimiter requires a Redis client.')
  if (!Number.isInteger(limit) || limit < 1) throw new TypeError('Chat rate limit must be a positive integer.')
  if (!Number.isFinite(windowMs) || windowMs < 1) throw new TypeError('Chat rate limit window must be positive.')

  function keyFor(userId) {
    return `${keyPrefix}${userId}`
  }

  async function consume(userId) {
    if (typeof userId !== 'string' || userId.length === 0) {
      throw new TypeError('Chat rate limiting requires a user id.')
    }

    const currentTime = now()
    const result = await redisClient.eval(
      SLIDING_WINDOW_SCRIPT,
      1,
      keyFor(userId),
      String(currentTime),
      String(windowMs),
      String(limit),
      randomUUID(),
    )

    const allowed = Number(result?.[0]) === 1
    const count = Number(result?.[1] ?? 0)
    const retryAfterMs = Number(result?.[2] ?? 0)

    return {
      allowed,
      count,
      limit,
      windowMs,
      remaining: Math.max(0, limit - count),
      retryAfterMs: allowed ? 0 : Math.max(1, retryAfterMs),
    }
  }

  return { consume, keyFor, limit, windowMs }
}
