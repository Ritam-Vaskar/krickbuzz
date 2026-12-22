import os from 'node:os'
import { env } from '../config/env.js'
import { redis } from '../lib/redis.js'
import { logger } from '../lib/logger.js'
import { createEventConsumer } from '../lib/eventBus.js'
import { AI_QUEUE_TOPICS } from '../services/ai-queue.service.js'
import { aiService } from '../services/ai.service.js'

export function createAiWorker({ ai = aiService, redisClient = redis, log = logger } = {}) {
  const workerId = `${os.hostname()}-${process.pid}-${AI_QUEUE_TOPICS.COMMENTARY}`

  const commentaryConsumer = createEventConsumer({
    topic: AI_QUEUE_TOPICS.COMMENTARY,
    consumer: workerId,
    group: env.events.consumerGroup,
    streamPrefix: env.events.streamPrefix,
    log,
    onEvent: async (event) => {
      const data = event.data ?? {}
      await ai.generateCommentaryForBall(data.ballId)
    },
  })

  const summaryConsumer = createEventConsumer({
    topic: AI_QUEUE_TOPICS.INNINGS_SUMMARY,
    consumer: `${workerId}-summary`,
    group: env.events.consumerGroup,
    streamPrefix: env.events.streamPrefix,
    log,
    onEvent: async (event) => {
      const data = event.data ?? {}
      await ai.generateInningsSummary(data.matchId, data.inningsId)
    },
  })

  return {
    start() {
      commentaryConsumer.start()
      summaryConsumer.start()
    },
    async stop() {
      await Promise.all([commentaryConsumer.stop(), summaryConsumer.stop()])
    },
  }
}
