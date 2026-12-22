import { randomUUID } from 'node:crypto'
import { logger as defaultLogger } from '../lib/logger.js'

const RENEW_SCRIPT = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('pexpire', KEYS[1], ARGV[2])
end
return 0
`

const RELEASE_SCRIPT = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
end
return 0
`

export function createRedisLeaseLock({
  redis,
  key,
  ttlMs = 10000,
  renewalIntervalMs = Math.max(250, Math.floor(ttlMs / 3)),
  token = randomUUID(),
  log = defaultLogger,
  onLockLost = () => {},
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
}) {
  if (!redis) throw new TypeError('createRedisLeaseLock requires a Redis client.')
  if (typeof key !== 'string' || key.length === 0) {
    throw new TypeError('createRedisLeaseLock requires a lock key.')
  }
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new RangeError('createRedisLeaseLock requires a positive ttlMs.')
  }
  if (!Number.isFinite(renewalIntervalMs) || renewalIntervalMs <= 0) {
    throw new RangeError('createRedisLeaseLock requires a positive renewalIntervalMs.')
  }

  let held = false
  let released = false
  let renewalTimer = null

  function stopRenewal() {
    if (renewalTimer) {
      clearIntervalFn(renewalTimer)
      renewalTimer = null
    }
  }

  function markLost(reason) {
    if (!held) return
    held = false
    stopRenewal()
    try {
      onLockLost(reason)
    } catch (error) {
      log.warn('simulator lock lost handler failed', { key, reason, error })
    }
  }

  async function renew() {
    if (!held) return false
    try {
      const renewed = await redis.eval(RENEW_SCRIPT, 1, key, token, String(ttlMs))
      if (renewed !== 1 && renewed !== true) {
        markLost('lease-not-owned')
        return false
      }
      return true
    } catch (error) {
      log.error('simulator lease renewal failed', { key, error })
      markLost('renewal-error')
      return false
    }
  }

  async function acquire() {
    if (held) return true
    if (released) return false

    const result = await redis.set(key, token, 'PX', ttlMs, 'NX')
    if (result !== 'OK') return false

    held = true
    renewalTimer = setIntervalFn(() => {
      void renew()
    }, renewalIntervalMs)
    renewalTimer.unref?.()
    return true
  }

  async function verify() {
    if (!held) return false
    const current = await redis.get(key)
    if (current !== token) {
      markLost('ownership-lost')
      return false
    }
    return true
  }

  async function release() {
    if (released) return false
    released = true
    stopRenewal()
    const wasHeld = held
    held = false
    if (!wasHeld) return false

    try {
      const removed = await redis.eval(RELEASE_SCRIPT, 1, key, token)
      return removed === 1 || removed === true
    } catch (error) {
      log.warn('simulator lock release failed', { key, error })
      return false
    }
  }

  return {
    key,
    token,
    ttlMs,
    renewalIntervalMs,
    acquire,
    renew,
    verify,
    release,
    stopRenewal,
    isHeld: () => held,
    isReleased: () => released,
  }
}
