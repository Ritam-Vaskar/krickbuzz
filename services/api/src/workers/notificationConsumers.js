import { env } from '../config/env.js'
import { KAFKA_TOPICS, kafkaConsumerGroup } from '../config/kafkaTopics.js'
import { kafkaProducer } from '../lib/kafka.js'
import { prisma } from '../lib/prisma.js'
import { logger } from '../lib/logger.js'
import { pushService } from '../services/push.service.js'
import { isEventProcessed, markEventProcessed } from '../services/kafka-idempotency.service.js'
import { createKafkaConsumer } from './kafkaConsumer.js'

const ROUTER_GROUP = kafkaConsumerGroup('notification-router', env.kafka.groupPrefix)
const DELIVERY_GROUP = kafkaConsumerGroup('notification-delivery', env.kafka.groupPrefix)

function notificationRequest(event) {
  if (event.type === 'match.ball.recorded' || event.type === 'match.wicket.recorded') {
    if (!event.data.ball?.isWicket) return null
    return {
      eventType: 'wicket',
      matchId: event.data.matchId ?? event.aggregateId,
      seq: event.data.seq,
      batterName: event.data.ball.wicketDetails?.batterName ?? event.data.ball.batter,
    }
  }

  if (event.type === 'match.innings.completed') {
    if (event.data.inningsNumber >= 2) return null
    return {
      eventType: 'innings_completed',
      matchId: event.data.matchId ?? event.aggregateId,
      seq: event.data.seq ?? null,
    }
  }
  return null
}

export function createNotificationRouter({
  db = prisma,
  producer = kafkaProducer,
  consumerOptions = {},
  log = logger,
} = {}) {
  return createKafkaConsumer({
    ...consumerOptions,
    producer,
    groupId: ROUTER_GROUP,
    topics: [KAFKA_TOPICS.BALL, KAFKA_TOPICS.INNINGS_ENDED],
    log,
    onEvent: async (event) => {
      if (await isEventProcessed(db, ROUTER_GROUP, event.eventId)) return
      const data = notificationRequest(event)
      if (data) {
        await producer.send({
          topic: KAFKA_TOPICS.NOTIFICATION,
          acks: -1,
          messages: [{
            key: data.matchId,
            value: JSON.stringify({
              eventId: `${event.eventId}:notification`,
              type: 'notification.push.requested',
              aggregateId: data.matchId,
              matchId: data.matchId,
              data,
            }),
          }],
        })
      }
      await markEventProcessed(db, ROUTER_GROUP, event.eventId)
    },
  })
}

function deliveryEvent(event) {
  if (event.type === 'notification.push.requested') return event.data
  if (event.type === 'match.innings.started') {
    return {
      matchId: event.data.matchId ?? event.aggregateId,
      eventType: 'innings_started',
      seq: event.data.seq ?? null,
    }
  }
  if (event.type === 'match.completed') {
    return {
      matchId: event.data.matchId ?? event.aggregateId,
      eventType: 'match_result',
      seq: event.data.seq ?? null,
    }
  }
  return null
}

export function createNotificationDeliveryConsumer({
  db = prisma,
  push = pushService,
  consumerOptions = {},
  log = logger,
} = {}) {
  return createKafkaConsumer({
    ...consumerOptions,
    groupId: DELIVERY_GROUP,
    topics: [KAFKA_TOPICS.NOTIFICATION],
    log,
    onEvent: async (event) => {
      if (await isEventProcessed(db, DELIVERY_GROUP, event.eventId)) return
      const data = deliveryEvent(event)
      if (data) await push.dispatchEvent({ ...event, data })
      await markEventProcessed(db, DELIVERY_GROUP, event.eventId)
    },
  })
}
