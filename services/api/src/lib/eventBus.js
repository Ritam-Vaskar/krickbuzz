import { randomUUID } from 'node:crypto'
import { env } from '../config/env.js'
import { delay } from '../utils/time.js'
import { logger } from './logger.js'
import { closeRedisClient, createRedisClient } from './redis.js'

// Transport-agnostic event contract:
//   topic   - logical stream name (maps 1:1 to a Kafka topic later)
//   key     - partition/ordering key (maps to a Kafka message key)
//   type    - event name, e.g. "match.event"
//   data    - JSON-serialisable payload
//   group   - competing-consumer group (maps to a Kafka consumer group)
// Swapping Redis Streams for Kafka means replacing this module only.

const TOPIC_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/
const CONSUMER_READ_ERROR_BACKOFF_MS = 500

export const DEFAULT_STREAM_MAX_LENGTH = 10000

function assertTopic(topic) {
  if (typeof topic !== 'string' || !TOPIC_PATTERN.test(topic)) {
    throw new TypeError('Event topic must match /^[a-z0-9][a-z0-9_-]{0,63}$/.')
  }
}

function entryToEvent(streamId, fields) {
  const values = {}
  for (let index = 0; index < fields.length; index += 2) {
    values[fields[index]] = fields[index + 1]
  }

  let data = null
  if (typeof values.data === 'string' && values.data.length > 0) {
    try {
      data = JSON.parse(values.data)
    } catch {
      data = null
    }
  }

  return {
    streamId,
    id: values.id ?? streamId,
    type: values.type ?? 'event',
    key: values.key ?? '',
    data,
    publishedAt: values.publishedAt ?? null,
  }
}

export function createEventBus({
  redis,
  streamPrefix = env.events.streamPrefix,
  maxStreamLength = DEFAULT_STREAM_MAX_LENGTH,
} = {}) {
  if (!redis) throw new TypeError('createEventBus requires a Redis client.')

  function streamKey(topic) {
    assertTopic(topic)
    return `${streamPrefix}:${topic}`
  }

  async function publish(topic, { key = '', type = 'event', data = null } = {}) {
    if (typeof key !== 'string' || key.length > 128) {
      throw new TypeError('Event key must be a string of at most 128 characters.')
    }
    if (typeof type !== 'string' || type.trim().length === 0 || type.length > 64) {
      throw new TypeError('Event type must be a non-empty string of at most 64 characters.')
    }

    const eventId = randomUUID()
    const publishedAt = new Date().toISOString()
    const streamId = await redis.xadd(
      streamKey(topic),
      'MAXLEN',
      '~',
      maxStreamLength,
      '*',
      'id',
      eventId,
      'type',
      type,
      'key',
      key,
      'data',
      JSON.stringify(data ?? null),
      'publishedAt',
      publishedAt,
    )

    return { streamId, id: eventId, topic, type, key, data, publishedAt }
  }

  return { publish, streamKey }
}

export function createEventConsumer({
  topic,
  group = env.events.consumerGroup,
  consumer,
  streamPrefix = env.events.streamPrefix,
  batchSize = 25,
  blockMs = 2000,
  onEvent,
  client,
  log = logger,
} = {}) {
  assertTopic(topic)
  if (typeof consumer !== 'string' || consumer.trim().length === 0) {
    throw new TypeError('createEventConsumer requires a consumer name.')
  }
  if (typeof onEvent !== 'function') {
    throw new TypeError('createEventConsumer requires an onEvent handler.')
  }

  const streamKey = `${streamPrefix}:${topic}`
  const ownsClient = !client
  const redisClient = client ?? createRedisClient({ name: `krikbuzz-consumer-${topic}`, maxRetriesPerRequest: null })

  let running = false
  let loopPromise = null

  async function ensureGroup() {
    try {
      await redisClient.xgroup('CREATE', streamKey, group, '$', 'MKSTREAM')
    } catch (error) {
      if (!String(error?.message ?? '').includes('BUSYGROUP')) throw error
    }
  }

  async function processBatch() {
    const reply = await redisClient.xreadgroup(
      'GROUP',
      group,
      consumer,
      'COUNT',
      batchSize,
      'BLOCK',
      blockMs,
      'STREAMS',
      streamKey,
      '>',
    )
    if (!reply || reply.length === 0) return

    for (const [, entries] of reply) {
      for (const [streamId, fields] of entries) {
        const event = entryToEvent(streamId, fields)
        try {
          await onEvent(event)
          await redisClient.xack(streamKey, group, streamId)
        } catch (error) {
          // Left pending on purpose so it can be reclaimed after a fix; never acked on failure.
          log.error('event handler failed; event left pending', { topic, group, consumer, streamId, error })
        }
      }
    }
  }

  function start() {
    if (running) return

    running = true
    loopPromise = (async () => {
      try {
        await ensureGroup()
        log.info('event consumer started', { topic, group, consumer })
      } catch (error) {
        log.error('event consumer failed to start', { topic, group, consumer, error })
        running = false
        return
      }

      while (running) {
        try {
          await processBatch()
        } catch (error) {
          if (!running) break
          log.error('event consumer read failed', { topic, group, consumer, error })
          await delay(CONSUMER_READ_ERROR_BACKOFF_MS)
        }
      }
    })()
  }

  async function stop() {
    running = false
    try {
      await loopPromise
    } catch {
      // Loop errors are logged inside the loop; stop must remain best-effort.
    }
    loopPromise = null
    if (ownsClient) await closeRedisClient(redisClient)
  }

  return { start, stop, streamKey, topic, group, consumer }
}
