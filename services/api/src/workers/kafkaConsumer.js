import { env } from '../config/env.js'
import { KAFKA_TOPICS } from '../config/kafkaTopics.js'
import { kafka as defaultKafka, kafkaProducer as defaultProducer } from '../lib/kafka.js'
import { logger as defaultLogger } from '../lib/logger.js'

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function parseEvent(message, topic, partition) {
  const raw = message.value?.toString('utf8')
  if (!raw) throw new Error(`Kafka message on ${topic}[${partition}] has no value.`)
  const event = JSON.parse(raw)
  if (
    !event ||
    typeof event !== 'object' ||
    typeof event.eventId !== 'string' ||
    typeof event.type !== 'string' ||
    !event.data ||
    typeof event.data !== 'object'
  ) {
    throw new Error(`Kafka message on ${topic}[${partition}] has an invalid event envelope.`)
  }
  return event
}

export function createKafkaConsumer({
  kafka = defaultKafka,
  producer = defaultProducer,
  groupId,
  topics,
  onEvent,
  log = defaultLogger,
  retries = env.kafka.consumerRetries,
  retryInitialMs = env.kafka.retryInitialMs,
} = {}) {
  if (!groupId || !Array.isArray(topics) || topics.length === 0 || typeof onEvent !== 'function') {
    throw new TypeError('createKafkaConsumer requires groupId, topics, and an event handler.')
  }

  const consumer = kafka.consumer({
    groupId,
    allowAutoTopicCreation: false,
    maxInFlightRequests: 1,
    retry: {
      retries: env.kafka.retries,
      initialRetryTime: retryInitialMs,
      maxRetryTime: 30000,
    },
  })
  let started = false
  let stopping = false
  let runPromise = null

  async function sendToDeadLetter({ topic, partition, message, error }) {
    await producer.send({
      topic: KAFKA_TOPICS.DEAD_LETTER,
      acks: -1,
      messages: [{
        key: message.key?.toString('utf8') ?? '',
        value: JSON.stringify({
          sourceTopic: topic,
          sourcePartition: partition,
          sourceOffset: message.offset,
          sourceKey: message.key?.toString('utf8') ?? null,
          sourceValue: message.value?.toString('utf8') ?? null,
          error: String(error?.message ?? error).slice(0, 2000),
          failedAt: new Date().toISOString(),
        }),
      }],
    })
  }

  async function handleMessage({ topic, partition, message }) {
    let event
    let lastError
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        event = parseEvent(message, topic, partition)
        await onEvent(event, { topic, partition, offset: message.offset })
        lastError = null
        break
      } catch (error) {
        lastError = error
        if (attempt < retries) {
          const backoff = Math.min(30000, retryInitialMs * 2 ** attempt)
          log.warn('Kafka event processing failed; retrying', {
            groupId,
            topic,
            partition,
            offset: message.offset,
            attempt: attempt + 1,
            errorName: error?.name ?? 'Error',
          })
          await sleep(backoff)
        }
      }
    }

    if (lastError) {
      await sendToDeadLetter({ topic, partition, message, error: lastError })
      log.error('Kafka event moved to dead-letter topic', {
        groupId,
        topic,
        partition,
        offset: message.offset,
        errorName: lastError?.name ?? 'Error',
      })
    }

    await consumer.commitOffsets([{
      topic,
      partition,
      offset: (BigInt(message.offset) + 1n).toString(),
    }])
  }

  async function start() {
    if (started) return
    stopping = false
    await consumer.connect()
    for (const topic of topics) {
      await consumer.subscribe({ topic, fromBeginning: false })
    }
    started = true
    runPromise = consumer.run({
      autoCommit: false,
      partitionsConsumedConcurrently: 1,
      eachMessage: handleMessage,
    })
    runPromise.catch((error) => {
      if (!stopping) {
        log.error('Kafka consumer stopped unexpectedly', {
          groupId,
          errorName: error?.name ?? 'Error',
        })
      }
    })
    log.info('Kafka consumer started', { groupId, topics })
  }

  async function stop() {
    if (!started) return
    stopping = true
    await consumer.stop()
    await runPromise?.catch(() => {})
    await consumer.disconnect()
    started = false
    runPromise = null
    log.info('Kafka consumer stopped', { groupId })
  }

  return { start, stop, groupId, topics }
}
