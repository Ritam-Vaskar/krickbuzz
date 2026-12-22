import { Redis } from 'ioredis'
import { env } from '../config/env.js'
import { logger } from './logger.js'

const CONNECT_TIMEOUT_MS = 5000
const MAX_RECONNECT_DELAY_MS = 2000

export function createRedisClient({ name = 'krikbuzz-redis', maxRetriesPerRequest = 3 } = {}) {
  const client = new Redis(env.redisUrl, {
    lazyConnect: true,
    enableReadyCheck: true,
    connectTimeout: CONNECT_TIMEOUT_MS,
    maxRetriesPerRequest,
    connectionName: name,
    retryStrategy: (attempt) => Math.min(200 * attempt, MAX_RECONNECT_DELAY_MS),
  })

  client.on('error', (error) => {
    logger.error('redis client error', { client: name, error })
  })
  client.on('reconnecting', () => {
    logger.warn('redis client reconnecting', { client: name })
  })

  return client
}

export const redis = createRedisClient({ name: 'krikbuzz-main' })

export async function connectRedis(client = redis) {
  if (client.status === 'ready') return
  await client.connect()
  await client.ping()
}

export async function closeRedisClient(client) {
  if (!client) return

  try {
    const connectedStatuses = ['connecting', 'connect', 'ready', 'reconnecting']
    if (connectedStatuses.includes(client.status)) {
      await client.quit()
    } else {
      client.disconnect()
    }
  } catch {
    client.disconnect()
  }
}

export function disconnectRedis() {
  return closeRedisClient(redis)
}
