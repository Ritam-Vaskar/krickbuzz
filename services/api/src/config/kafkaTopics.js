export const KAFKA_TOPICS = Object.freeze({
  BALL: 'krikbuzz.match.ball.v1',
  INNINGS_ENDED: 'krikbuzz.match.innings-ended.v1',
  CHAT_MESSAGE: 'krikbuzz.chat.message.v1',
  NOTIFICATION: 'krikbuzz.notification.v1',
  COMMENTARY: 'krikbuzz.match.commentary-ready.v1',
  DEAD_LETTER: 'krikbuzz.dead-letter.v1',
})

export const KAFKA_TOPIC_DEFINITIONS = Object.freeze([
  { topic: KAFKA_TOPICS.BALL, partitions: 12 },
  { topic: KAFKA_TOPICS.INNINGS_ENDED, partitions: 6 },
  { topic: KAFKA_TOPICS.CHAT_MESSAGE, partitions: 6 },
  { topic: KAFKA_TOPICS.NOTIFICATION, partitions: 6 },
  { topic: KAFKA_TOPICS.COMMENTARY, partitions: 6 },
  { topic: KAFKA_TOPICS.DEAD_LETTER, partitions: 3 },
])

export const KAFKA_CONSUMER_GROUPS = Object.freeze({
  REALTIME: 'krikbuzz-realtime-v1',
  AI: 'krikbuzz-ai-v1',
  ANALYTICS: 'krikbuzz-analytics-v1',
  NOTIFICATION_ROUTER: 'krikbuzz-notification-router-v1',
  NOTIFICATION_DELIVERY: 'krikbuzz-notification-delivery-v1',
})

export function kafkaConsumerGroup(name, prefix = 'krikbuzz') {
  return `${prefix}-${name}-v1`
}
