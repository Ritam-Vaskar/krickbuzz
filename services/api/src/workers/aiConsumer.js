import { env } from '../config/env.js'
import { KAFKA_TOPICS, kafkaConsumerGroup } from '../config/kafkaTopics.js'
import { kafkaProducer } from '../lib/kafka.js'
import { prisma } from '../lib/prisma.js'
import { logger } from '../lib/logger.js'
import { aiService } from '../services/ai.service.js'
import { isEventProcessed, markEventProcessed } from '../services/kafka-idempotency.service.js'
import { createKafkaConsumer } from './kafkaConsumer.js'

export function createAiConsumer({
  ai = aiService,
  db = prisma,
  producer = kafkaProducer,
  consumerOptions = {},
  log = logger,
} = {}) {
  const consumerName = kafkaConsumerGroup('ai', env.kafka.groupPrefix)
  return createKafkaConsumer({
    ...consumerOptions,
    producer,
    groupId: consumerName,
    topics: [KAFKA_TOPICS.BALL, KAFKA_TOPICS.INNINGS_ENDED],
    log,
    onEvent: async (event) => {
      if (await isEventProcessed(db, consumerName, event.eventId)) return

      if (event.type === 'match.ball.recorded' || event.type === 'match.wicket.recorded') {
        const ballId = event.data.ball?.ballId
        if (typeof ballId !== 'string') throw new Error('Ball event has no persisted ball id.')
        const result = await ai.generateCommentaryForBall(ballId)
        const commentary = result?.commentary ?? result
        if (commentary) {
          await producer.send({
            topic: KAFKA_TOPICS.COMMENTARY,
            acks: -1,
            messages: [{
              key: event.aggregateId,
              value: JSON.stringify({
                eventId: `${event.eventId}:commentary`,
                type: 'match.commentary.ready',
                aggregateId: event.aggregateId,
                matchId: commentary.matchId,
                data: {
                  aiGenerated: true,
                  matchId: commentary.matchId,
                  inningsId: commentary.inningsId,
                  seq: commentary.seq,
                  text: commentary.text,
                  source: 'AI',
                  fallbackUsed: result?.fallbackUsed ?? false,
                },
              }),
            }],
          })
        }
      } else if (event.type === 'match.innings.completed') {
        const summary = await ai.generateInningsSummary(event.data.matchId, event.data.inningsId)
        if (summary) {
          await producer.send({
            topic: KAFKA_TOPICS.COMMENTARY,
            acks: -1,
            messages: [{
              key: event.aggregateId,
              value: JSON.stringify({
                eventId: `${event.eventId}:summary`,
                type: 'match.innings-summary.ready',
                aggregateId: event.aggregateId,
                matchId: event.data.matchId,
                data: {
                  aiGenerated: true,
                  matchId: event.data.matchId,
                  inningsId: event.data.inningsId,
                  text: summary.text,
                  highlights: summary.highlights,
                  fallbackUsed: summary.fallbackUsed,
                },
              }),
            }],
          })
        }
      }

      await markEventProcessed(db, consumerName, event.eventId)
    },
  })
}
