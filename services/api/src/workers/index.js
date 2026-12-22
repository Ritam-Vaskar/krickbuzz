import { env } from '../config/env.js'
import { ensureKafkaTopics, disconnectKafkaProducer, connectKafkaProducer } from '../lib/kafka.js'
import { logger } from '../lib/logger.js'
import { connectDatabase, disconnectDatabase } from '../lib/prisma.js'
import { connectRedis, disconnectRedis, redis } from '../lib/redis.js'
import { createShutdownManager } from '../lib/shutdown.js'
import { createOutboxPublisher } from '../services/outbox.service.js'
import { createAiConsumer } from './aiConsumer.js'
import { createAnalyticsConsumer } from './analyticsConsumer.js'
import { createNotificationDeliveryConsumer, createNotificationRouter } from './notificationConsumers.js'
import { createRealtimeConsumer } from './realtimeConsumer.js'

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForKafka(shutdown) {
  let delayMs = env.kafka.retryInitialMs
  while (!shutdown.isShuttingDown) {
    try {
      await ensureKafkaTopics()
      await connectKafkaProducer()
      logger.info('Kafka connected and topics are ready')
      return true
    } catch (error) {
      logger.warn('Kafka unavailable; worker startup will retry', {
        errorName: error?.name ?? 'Error',
        retryInMs: delayMs,
      })
      await sleep(delayMs)
      delayMs = Math.min(delayMs * 2, 30000)
    }
  }
  return false
}

async function main() {
  const outboxPublisher = createOutboxPublisher()
  const consumers = [
    ['Kafka realtime consumer', createRealtimeConsumer({ redis })],
    ['Kafka AI consumer', createAiConsumer()],
    ['Kafka analytics consumer', createAnalyticsConsumer()],
    ['Kafka notification router', createNotificationRouter()],
    ['Kafka notification delivery consumer', createNotificationDeliveryConsumer()],
  ]

  const shutdown = createShutdownManager({
    logger,
    timeoutMs: env.shutdownTimeoutMs,
    handlers: [
      ...consumers.map(([name, consumer]) => ({ name, run: () => consumer.stop() })),
      { name: 'Kafka outbox publisher', run: () => outboxPublisher.stop() },
      { name: 'Kafka producer', run: () => disconnectKafkaProducer() },
      { name: 'redis', run: () => disconnectRedis() },
      { name: 'database', run: () => disconnectDatabase() },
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

  try {
    await connectDatabase()
    await connectRedis()
    if (!(await waitForKafka(shutdown))) return

    for (const [, consumer] of consumers) await consumer.start()
    await outboxPublisher.start()
    logger.info('krikbuzz Kafka workers started', {
      consumers: consumers.map(([name]) => name),
      outboxPollMs: env.kafka.outboxPollMs,
    })
  } catch (error) {
    logger.error('worker failed to start', { error })
    await shutdown.shutdown({ reason: 'startup failure', exitCode: 1 })
  }
}

main()
