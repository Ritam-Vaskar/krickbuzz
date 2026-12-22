import os from 'node:os'
import { redis } from '../lib/redis.js'
import { env } from '../config/env.js'
import { createEventBus, createEventConsumer } from '../lib/eventBus.js'
import { logger as defaultLogger } from '../lib/logger.js'

export const AI_QUEUE_TOPICS = Object.freeze({
  COMMENTARY: 'ai-commentary',
  INNINGS_SUMMARY: 'ai-innings-summary',
})

export function createAiQueue({ redisClient = redis, log = defaultLogger } = {}) {
  if (!redisClient) throw new TypeError('createAiQueue requires Redis.')
  const eventBus = createEventBus({ redis: redisClient })

  async function enqueueCommentary({ matchId, inningsId, ballId, seq }) {
    return eventBus.publish(AI_QUEUE_TOPICS.COMMENTARY, {
      key: String(matchId),
      type: 'ai.commentary.requested',
      data: { matchId, inningsId, ballId, seq },
    })
  }

  async function enqueueInningsSummary({ matchId, inningsId, inningsNumber }) {
    return eventBus.publish(AI_QUEUE_TOPICS.INNINGS_SUMMARY, {
      key: String(matchId),
      type: 'ai.innings-summary.requested',
      data: { matchId, inningsId, inningsNumber },
    })
  }

  return { enqueueCommentary, enqueueInningsSummary }
}

export const aiQueue = createAiQueue()
