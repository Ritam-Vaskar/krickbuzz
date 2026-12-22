import { rateLimit } from 'express-rate-limit'
import { RedisStore } from 'rate-limit-redis'
import { env } from '../config/env.js'
import { redis } from '../lib/redis.js'
import { ApiError } from '../utils/ApiError.js'

function createRedisStore(prefix) {
  return new RedisStore({
    prefix,
    sendCommand: (...args) => redis.call(...args),
  })
}

function createRateLimiter({ windowMs, limit, prefix, message }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    store: createRedisStore(prefix),
    handler(req, res, next) {
      next(new ApiError(message, { status: 429, code: 'RATE_LIMITED' }))
    },
  })
}

export const apiRateLimiter = createRateLimiter({
  windowMs: env.rateLimit.windowMs,
  limit: env.rateLimit.max,
  prefix: 'rl:api:',
  message: 'Too many requests. Please slow down and try again shortly.',
})

// Reusable limiter for authentication routes. Each route gets its own prefix so
// signup, login and refresh attempts do not consume one shared counter.
export function createAuthRateLimiter({
  prefix = 'rl:auth:',
  windowMs = env.rateLimit.authWindowMs,
  limit = env.rateLimit.authMax,
} = {}) {
  return createRateLimiter({
    windowMs,
    limit,
    prefix,
    message: 'Too many authentication attempts. Please try again later.',
  })
}
