import { CHAT_FRAME_TYPE } from '../websocket/chatEvents.js'
import { publishRealtimeMessage } from '../websocket/realtimeBridge.js'
import { matchRoom } from '../websocket/protocol.js'
import { KAFKA_TOPICS, kafkaConsumerGroup } from '../config/kafkaTopics.js'
import { env } from '../config/env.js'
import { redis as defaultRedis } from '../lib/redis.js'
import { prisma as defaultPrisma } from '../lib/prisma.js'
import { logger } from '../lib/logger.js'
import { createKafkaConsumer } from './kafkaConsumer.js'
import { isEventProcessed, markEventProcessed } from '../services/kafka-idempotency.service.js'

export function createRealtimeConsumer({
  redis = defaultRedis,
  db = defaultPrisma,
  consumerOptions = {},
  log = logger,
} = {}) {
  const groupId = kafkaConsumerGroup('realtime', env.kafka.groupPrefix)
  return createKafkaConsumer({
    ...consumerOptions,
    groupId,
    topics: [KAFKA_TOPICS.BALL, KAFKA_TOPICS.CHAT_MESSAGE, KAFKA_TOPICS.COMMENTARY],
    log,
    onEvent: async (event) => {
      if (await isEventProcessed(db, groupId, event.eventId)) return
      const data = event.data
      const matchId = data.matchId ?? event.aggregateId
      if (typeof matchId !== 'string') throw new Error('Realtime event has no matchId.')

      let frame
      if (event.type === 'match.ball.recorded' || event.type === 'match.wicket.recorded') {
        frame = { type: 'match.event', data: { ...data, matchId } }
      } else if (event.type === 'match.reset') {
        frame = { type: 'match.event', data: { ...data, matchId } }
      } else if (event.type === 'chat.message.created') {
        frame = { type: CHAT_FRAME_TYPE, data: data.message }
      } else if (event.type === 'match.commentary.ready') {
        frame = { type: 'match.commentary', data }
      } else if (event.type === 'match.innings-summary.ready') {
        frame = { type: 'match.innings_summary', data }
      } else {
        log.warn('ignored unsupported realtime Kafka event', { eventType: event.type })
        await markEventProcessed(db, groupId, event.eventId)
        return
      }

      await publishRealtimeMessage(redis, {
        room: matchRoom(matchId),
        frame,
        source: 'kafka',
        eventId: event.eventId,
      })
      await markEventProcessed(db, groupId, event.eventId)
    },
  })
}
