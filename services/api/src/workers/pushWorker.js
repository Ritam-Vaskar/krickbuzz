import os from 'node:os'
import { env } from '../config/env.js'
import { redis } from '../lib/redis.js'
import { logger } from '../lib/logger.js'
import { createEventConsumer } from '../lib/eventBus.js'
import { PUSH_QUEUE_TOPIC } from '../services/push-queue.service.js'
import { pushService } from '../services/push.service.js'

export function createPushWorker({
  push = pushService,
  redisClient = redis,
  log = logger,
} = {}) {
  const consumer = createEventConsumer({
    topic: PUSH_QUEUE_TOPIC,
    consumer: `${os.hostname()}-${process.pid}-${PUSH_QUEUE_TOPIC}`,
    group: env.events.consumerGroup,
    streamPrefix: env.events.streamPrefix,
    client: redisClient,
    log,
    onEvent: (event) => push.dispatchEvent(event),
  })

  return {
    start: () => consumer.start(),
    stop: () => consumer.stop(),
  }
}
