import { Kafka, logLevel } from 'kafkajs'
import { env } from '../config/env.js'
import { KAFKA_TOPIC_DEFINITIONS } from '../config/kafkaTopics.js'
import { logger } from './logger.js'

export const kafka = new Kafka({
  clientId: env.kafka.clientId,
  brokers: env.kafka.brokers,
  logLevel: env.isTest ? logLevel.NOTHING : logLevel.ERROR,
  retry: {
    retries: env.kafka.retries,
    initialRetryTime: env.kafka.retryInitialMs,
    maxRetryTime: 30000,
  },
})

export const kafkaProducer = kafka.producer({
  allowAutoTopicCreation: false,
  idempotent: true,
  maxInFlightRequests: 1,
})

export async function connectKafkaProducer(producer = kafkaProducer) {
  await producer.connect()
}

export async function disconnectKafkaProducer(producer = kafkaProducer) {
  try {
    await producer.disconnect()
  } catch (error) {
    logger.warn('Kafka producer disconnect failed', { errorName: error?.name ?? 'Error' })
  }
}

export async function ensureKafkaTopics({
  client = kafka,
  partitions = env.kafka.topicPartitions,
  replicationFactor = env.kafka.replicationFactor,
} = {}) {
  const admin = client.admin()
  await admin.connect()
  try {
    await admin.createTopics({
      waitForLeaders: true,
      topics: KAFKA_TOPIC_DEFINITIONS.map(({ topic, partitions: defaultPartitions }) => ({
        topic,
        numPartitions: topic.endsWith('.ball.v1') ? partitions : defaultPartitions,
        replicationFactor,
        configEntries: [{ name: 'cleanup.policy', value: 'delete' }],
      })),
    })
  } finally {
    await admin.disconnect()
  }
}
