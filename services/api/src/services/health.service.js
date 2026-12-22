import { logger } from '../lib/logger.js'
import { prisma } from '../lib/prisma.js'
import { redis } from '../lib/redis.js'

const PROBE_TIMEOUT_MS = 2000

async function withTimeout(promise, timeoutMs) {
  let timer
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timed out after ${timeoutMs}ms`)), timeoutMs)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function probeDatabase() {
  try {
    await withTimeout(prisma.$queryRaw`SELECT 1`, PROBE_TIMEOUT_MS)
    return 'up'
  } catch (error) {
    logger.warn('database readiness probe failed', { error })
    return 'down'
  }
}

async function probeRedis() {
  try {
    const reply = await withTimeout(redis.ping(), PROBE_TIMEOUT_MS)
    return reply === 'PONG' ? 'up' : 'down'
  } catch (error) {
    logger.warn('redis readiness probe failed', { error })
    return 'down'
  }
}

export async function checkReadiness() {
  const [database, cache] = await Promise.all([probeDatabase(), probeRedis()])
  const ready = database === 'up' && cache === 'up'

  return {
    ready,
    status: ready ? 'ok' : 'unavailable',
    checks: { database, redis: cache },
    checkedAt: new Date().toISOString(),
  }
}
