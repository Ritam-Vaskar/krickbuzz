import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { env } from '../config/env.js'
import { KAFKA_TOPICS } from '../config/kafkaTopics.js'
import { logger as defaultLogger } from '../lib/logger.js'
import { prisma as defaultPrisma } from '../lib/prisma.js'
import { kafkaProducer as defaultProducer } from '../lib/kafka.js'
import { serializeBallRowForRealtime } from '../websocket/ballEvents.js'

const LEGACY_TOPIC_MAP = Object.freeze({
  'match.ball.recorded': KAFKA_TOPICS.BALL,
  'match.wicket.recorded': KAFKA_TOPICS.BALL,
  'match.innings.completed': KAFKA_TOPICS.INNINGS_ENDED,
  'match.innings.started': KAFKA_TOPICS.NOTIFICATION,
  'match.completed': KAFKA_TOPICS.NOTIFICATION,
})

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getKafkaTopic(event) {
  if (event.topic !== 'match-events') return event.topic
  return LEGACY_TOPIC_MAP[event.type] ?? KAFKA_TOPICS.NOTIFICATION
}

async function normalizeLegacyBall(event, db) {
  if (
    event.topic !== 'match-events' ||
    (!event.type.startsWith('match.ball') && !event.type.startsWith('match.wicket'))
  ) {
    return event.payload
  }

  const ballId = event.payload?.ballId
  if (!ballId) return event.payload
  const ball = await db.ball.findUnique({
    where: { id: ballId },
    include: {
      innings: { select: { inningsNumber: true } },
      wicket: true,
    },
  })
  if (!ball) return event.payload

  return {
    kind: 'ball',
    matchId: ball.matchId,
    inningsId: ball.inningsId,
    inningsNumber: ball.innings.inningsNumber,
    seq: ball.seq,
    ball: serializeBallRowForRealtime(ball),
    source: ball.source,
  }
}

export function createPrismaOutboxStore({
  db = defaultPrisma,
  leaseMs = env.kafka.outboxLeaseMs,
} = {}) {
  async function claimBatch({ workerId, batchSize }) {
    return db.$transaction(async (tx) => tx.$queryRaw`
      WITH candidates AS (
        SELECT event.id
        FROM outbox_events AS event
        WHERE (
            event.retry_count < event.max_retries
            OR event.status::text = 'FAILED'
          )
          AND event.available_at <= NOW()
          AND (
            event.status::text IN ('PENDING', 'FAILED')
            OR (
              event.status::text = 'PROCESSING'
              AND event.locked_at < NOW() - (${leaseMs} * INTERVAL '1 millisecond')
            )
          )
          AND NOT EXISTS (
            SELECT 1
            FROM outbox_events AS earlier
            WHERE earlier.aggregate_type = event.aggregate_type
              AND earlier.aggregate_id = event.aggregate_id
              AND (
                (
                  earlier.aggregate_sequence IS NOT NULL
                  AND event.aggregate_sequence IS NOT NULL
                  AND earlier.aggregate_sequence < event.aggregate_sequence
                )
                OR (
                  (earlier.aggregate_sequence IS NULL OR event.aggregate_sequence IS NULL)
                  AND (earlier.created_at, earlier.id) < (event.created_at, event.id)
                )
              )
              AND earlier.status::text NOT IN ('PUBLISHED', 'DEAD')
          )
        ORDER BY event.created_at, event.id
        FOR UPDATE SKIP LOCKED
        LIMIT ${batchSize}
      )
      UPDATE outbox_events AS claimed
      SET status = 'PROCESSING',
          locked_at = NOW(),
          locked_by = ${workerId},
          updated_at = NOW()
      FROM candidates
      WHERE claimed.id = candidates.id
      RETURNING claimed.id,
                claimed.event_id AS "eventId",
                claimed.topic,
                claimed.type,
                claimed.aggregate_type AS "aggregateType",
                claimed.aggregate_id AS "aggregateId",
                claimed.aggregate_sequence AS "aggregateSequence",
                claimed.payload,
                claimed.headers,
                claimed.retry_count AS "retryCount",
                claimed.max_retries AS "maxRetries",
                claimed.created_at AS "createdAt"
    `)
  }

  async function markPublished(id, workerId, publishedAt = new Date()) {
    const result = await db.outboxEvent.updateMany({
      where: { id, status: 'PROCESSING', lockedBy: workerId },
      data: {
        status: 'PUBLISHED',
        publishedAt,
        lockedAt: null,
        lockedBy: null,
        lastError: null,
      },
    })
    if (result.count !== 1) throw new Error(`Outbox event ${id} was not locked by this publisher.`)
  }

  async function markFailed(id, workerId, { retryCount, error, availableAt, dead = false }) {
    const result = await db.outboxEvent.updateMany({
      where: { id, status: 'PROCESSING', lockedBy: workerId },
      data: {
        status: dead ? 'DEAD' : 'FAILED',
        retryCount,
        lastError: String(error?.message ?? error).slice(0, 2000),
        availableAt,
        lockedAt: null,
        lockedBy: null,
      },
    })
    if (result.count !== 1) throw new Error(`Outbox event ${id} was not locked by this publisher.`)
  }

  return { claimBatch, markPublished, markFailed, db }
}

export function createOutboxPublisher({
  store = createPrismaOutboxStore(),
  producer = defaultProducer,
  log = defaultLogger,
  workerId = `${os.hostname()}-${process.pid}-${randomUUID()}`,
  pollMs = env.kafka.outboxPollMs,
  batchSize = env.kafka.outboxBatchSize,
  maxBackoffMs = 60000,
} = {}) {
  let running = false
  let loopPromise = null

  async function publishEvent(event) {
    const topic = getKafkaTopic(event)
    const data = await normalizeLegacyBall(event, store.db)
    const envelope = {
      id: event.eventId,
      eventId: event.eventId,
      type: event.type,
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
      matchId: event.aggregateType === 'match' ? event.aggregateId : undefined,
      data,
      occurredAt: event.createdAt instanceof Date ? event.createdAt.toISOString() : event.createdAt,
    }

    await producer.send({
      topic,
      acks: -1,
      messages: [{
        key: event.aggregateId,
        value: JSON.stringify(envelope),
        headers: {
          eventId: event.eventId,
          eventType: event.type,
          aggregateType: event.aggregateType,
        },
      }],
    })
  }

  async function sendToDeadLetter(event, error) {
    await producer.send({
      topic: KAFKA_TOPICS.DEAD_LETTER,
      acks: -1,
      messages: [{
        key: event.aggregateId,
        value: JSON.stringify({
          id: event.eventId,
          originalTopic: getKafkaTopic(event),
          originalType: event.type,
          aggregateId: event.aggregateId,
          payload: event.payload,
          error: String(error?.message ?? error).slice(0, 2000),
          failedAt: new Date().toISOString(),
        }),
        headers: { eventId: event.eventId, originalTopic: getKafkaTopic(event) },
      }],
    })
  }

  async function publishBatch() {
    const events = await store.claimBatch({ workerId, batchSize })
    for (const event of events) {
      try {
        await publishEvent(event)
        await store.markPublished(event.id, workerId)
      } catch (error) {
        const retryCount = event.retryCount + 1
        const retryLimitReached = retryCount >= event.maxRetries
        if (retryLimitReached) {
          try {
            await sendToDeadLetter(event, error)
            await store.markFailed(event.id, workerId, {
              retryCount,
              error,
              availableAt: new Date(),
              dead: true,
            })
            log.error('outbox event moved to Kafka dead-letter topic', {
              eventId: event.eventId,
              topic: getKafkaTopic(event),
              type: event.type,
            })
            continue
          } catch (deadLetterError) {
            error = deadLetterError
          }
        }

        const delay = Math.min(maxBackoffMs, env.kafka.retryInitialMs * 2 ** Math.min(retryCount, 10))
        await store.markFailed(event.id, workerId, {
          retryCount,
          error,
          availableAt: new Date(Date.now() + delay),
        })
        log.warn('Kafka outbox publish failed; event retained for retry', {
          eventId: event.eventId,
          topic: getKafkaTopic(event),
          retryCount,
          errorName: error?.name ?? 'Error',
        })
      }
    }
    return events.length
  }

  async function run() {
    while (running) {
      try {
        const count = await publishBatch()
        if (count === 0) await wait(pollMs)
      } catch (error) {
        log.error('outbox publisher poll failed', { errorName: error?.name ?? 'Error' })
        await wait(pollMs)
      }
    }
  }

  async function start() {
    if (running) return
    running = true
    loopPromise = run()
    log.info('Kafka outbox publisher started', { workerId, pollMs, batchSize })
  }

  async function stop() {
    running = false
    await loopPromise
    loopPromise = null
  }

  return { start, stop, publishBatch, workerId }
}
