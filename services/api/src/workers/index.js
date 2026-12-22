import os from 'node:os'
import { env } from '../config/env.js'
import { logger } from '../lib/logger.js'
import { connectRedis, disconnectRedis, redis } from '../lib/redis.js'
import { createShutdownManager } from '../lib/shutdown.js'
import { createMatchEventRelay } from './matchEventRelay.js'
import { createAiWorker } from './aiWorker.js'
import { createPushWorker } from './pushWorker.js'

const consumerName = `${os.hostname()}-${process.pid}`

async function main() {
  const relay = createMatchEventRelay({
    redis,
    consumerName,
    group: env.events.consumerGroup,
    streamPrefix: env.events.streamPrefix,
  })
  const aiWorker = createAiWorker({ redisClient: redis })
  const pushWorker = createPushWorker({ redisClient: redis })

  const shutdown = createShutdownManager({
    logger,
    timeoutMs: env.shutdownTimeoutMs,
    handlers: [
      { name: 'worker match-event relay', run: () => relay.stop() },
      { name: 'worker ai queue', run: () => aiWorker.stop() },
      { name: 'worker push queue', run: () => pushWorker.stop() },
      { name: 'redis', run: () => disconnectRedis() },
    ],
  })
  shutdown.registerSignals()

  process.on('uncaughtException', (error) => {
    logger.error('uncaught exception', { error })
    void shutdown.shutdown({ reason: 'uncaughtException', exitCode: 1 })
  })
  process.on('unhandledRejection', (reason) => {
    logger.error('unhandled rejection', { error: reason })
    void shutdown.shutdown({ reason: 'unhandledRejection', exitCode: 1 })
  })

  await connectRedis()
  relay.start()
  aiWorker.start()
  pushWorker.start()
  logger.info('krikbuzz worker started', {
    worker: 'match-event-relay',
    consumer: consumerName,
    group: env.events.consumerGroup,
    topic: 'match-events',
  })
}

main().catch(async (error) => {
  logger.error('worker failed to start', { error })
  await disconnectRedis().catch(() => {})
  process.exit(1)
})
