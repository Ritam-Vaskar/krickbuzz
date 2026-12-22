import './setup-env.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { errorHandler } from '../src/middleware/errorHandler.js'
import { createChatService } from '../src/services/chat.service.js'
import { createHistoricalReplayService } from '../src/services/historical-replay.service.js'
import { createOutboxPublisher, createPrismaOutboxStore } from '../src/services/outbox.service.js'
import { ScoringError } from '../src/services/scoring.service.js'
import { createKafkaConsumer } from '../src/workers/kafkaConsumer.js'
import { createRealtimeConsumer } from '../src/workers/realtimeConsumer.js'

function createMemoryOutbox(events) {
  const state = events.map((event) => ({ status: 'PENDING', ...event }))

  return {
    state,
    async claimBatch({ batchSize }) {
      return state
        .filter((event) => event.status === 'PENDING' || event.status === 'FAILED')
        .filter((event) =>
          !state.some(
            (earlier) =>
              earlier.aggregateId === event.aggregateId &&
              earlier.aggregateSequence < event.aggregateSequence &&
              !['PUBLISHED', 'DEAD'].includes(earlier.status),
          ),
        )
        .sort((left, right) => left.aggregateSequence - right.aggregateSequence)
        .slice(0, batchSize)
        .map((event) => {
          event.status = 'PROCESSING'
          return event
        })
    },
    async markPublished(id) {
      state.find((event) => event.id === id).status = 'PUBLISHED'
    },
    async markFailed(id, _workerId, failure) {
      Object.assign(state.find((event) => event.id === id), failure, { status: 'FAILED' })
    },
  }
}

function createKafkaHarness() {
  const groups = []
  const consumers = []
  const kafka = {
    consumer({ groupId }) {
      const state = { groupId, eachMessage: null, committed: [] }
      groups.push(groupId)
      consumers.push(state)
      return {
        connect: async () => {},
        subscribe: async () => {},
        run: async ({ eachMessage }) => {
          state.eachMessage = eachMessage
        },
        commitOffsets: async (offsets) => state.committed.push(...offsets),
        stop: async () => {},
        disconnect: async () => {},
      }
    },
  }
  return { kafka, groups, consumers }
}

function createProcessedEventDb() {
  const events = new Set()
  return {
    processedKafkaEvent: {
      findUnique: async ({ where }) =>
        events.has(`${where.consumerName_eventId.consumerName}:${where.consumerName_eventId.eventId}`)
          ? { eventId: where.consumerName_eventId.eventId }
          : null,
      create: async ({ data }) => {
        events.add(`${data.consumerName}:${data.eventId}`)
      },
    },
  }
}

test('outbox publisher retries Kafka failures and publishes after recovery', async () => {
  const store = createMemoryOutbox([{
    id: 'outbox-1',
    eventId: 'event-1',
    topic: 'krikbuzz.match.ball.v1',
    type: 'match.ball.recorded',
    aggregateType: 'match',
    aggregateId: 'match-1',
    aggregateSequence: 1,
    payload: { matchId: 'match-1', seq: 1 },
    retryCount: 0,
    maxRetries: 3,
    createdAt: new Date(),
  }])
  let available = false
  const published = []
  const producer = {
    async send(message) {
      if (!available) throw new Error('Kafka unavailable')
      published.push(message)
    },
  }
  const publisher = createOutboxPublisher({
    store,
    producer,
    workerId: 'test-publisher',
    batchSize: 1,
    maxBackoffMs: 0,
    log: { warn() {}, error() {}, info() {} },
  })

  await publisher.publishBatch()
  assert.equal(store.state[0].status, 'FAILED')
  assert.equal(store.state[0].retryCount, 1)

  available = true
  await publisher.publishBatch()
  assert.equal(store.state[0].status, 'PUBLISHED')
  assert.equal(published.length, 1)
  assert.equal(published[0].messages[0].key, 'match-1')
})

test('outbox keeps same-match events in sequence order', async () => {
  const store = createMemoryOutbox([
    { id: 'second', eventId: 'event-2', aggregateId: 'match-1', aggregateSequence: 2 },
    { id: 'first', eventId: 'event-1', aggregateId: 'match-1', aggregateSequence: 1 },
  ])
  const order = []
  const publisher = createOutboxPublisher({
    store,
    producer: {
      async send({ messages }) {
        order.push(JSON.parse(messages[0].value).eventId)
      },
    },
    workerId: 'ordered-publisher',
    batchSize: 2,
    log: { warn() {}, error() {}, info() {} },
  })

  await publisher.publishBatch()
  await publisher.publishBatch()
  assert.deepEqual(order, ['event-1', 'event-2'])
})

test('outbox SQL claims with row locking and blocks later aggregate sequences', async () => {
  let query = ''
  const db = {
    $transaction: (callback) =>
      callback({
        $queryRaw: async (strings) => {
          query = strings.join('?')
          return []
        },
      }),
  }
  const store = createPrismaOutboxStore({ db })

  await store.claimBatch({ workerId: 'publisher', batchSize: 10 })
  assert.match(query, /FOR UPDATE SKIP LOCKED/)
  assert.match(query, /aggregate_sequence/)
  assert.match(query, /earlier\.status/)
})

test('realtime consumer suppresses duplicate event IDs and uses an independent Kafka group', async () => {
  const harness = createKafkaHarness()
  const db = createProcessedEventDb()
  const messages = []
  const consumer = createRealtimeConsumer({
    redis: {
      async publish(channel, value) {
        messages.push({ channel, envelope: JSON.parse(value) })
        return 1
      },
    },
    db,
    consumerOptions: { kafka: harness.kafka },
    log: { warn() {}, error() {}, info() {}, debug() {} },
  })
  await consumer.start()
  const event = {
    eventId: 'ball-event-1',
    type: 'match.ball.recorded',
    aggregateId: 'match-1',
    data: {
      matchId: 'match-1',
      kind: 'ball',
      seq: 1,
      ball: { ballId: 'ball-1', seq: 1, overNumber: 0, ballNumber: 1, totalRuns: 1 },
    },
  }
  const deliver = () =>
    harness.consumers[0].eachMessage({
      topic: 'krikbuzz.match.ball.v1',
      partition: 0,
      message: { offset: '0', value: Buffer.from(JSON.stringify(event)) },
    })

  await deliver()
  await deliver()
  assert.equal(messages.length, 1)
  assert.equal(harness.groups[0], consumer.groupId)
  assert.equal(harness.consumers[0].committed.length, 2)
  await consumer.stop()
})

test('Kafka consumers use separate groups for independent processing', async () => {
  const harness = createKafkaHarness()
  const realtime = createKafkaConsumer({
    kafka: harness.kafka,
    groupId: 'krikbuzz-realtime-v1',
    topics: ['krikbuzz.match.ball.v1'],
    onEvent: async () => {},
  })
  const analytics = createKafkaConsumer({
    kafka: harness.kafka,
    groupId: 'krikbuzz-analytics-v1',
    topics: ['krikbuzz.match.ball.v1'],
    onEvent: async () => {},
  })

  await realtime.start()
  await analytics.start()
  assert.deepEqual(harness.groups, ['krikbuzz-realtime-v1', 'krikbuzz-analytics-v1'])
  await Promise.all([realtime.stop(), analytics.stop()])
})

test('AI consumer failure is isolated from realtime processing in its own group', async () => {
  const harness = createKafkaHarness()
  const deadLetters = []
  const producer = {
    async send(message) {
      deadLetters.push(message)
    },
  }
  let realtimeHandled = false
  const ai = createKafkaConsumer({
    kafka: harness.kafka,
    producer,
    groupId: 'krikbuzz-ai-v1',
    topics: ['krikbuzz.match.ball.v1'],
    retries: 0,
    onEvent: async () => {
      throw new Error('AI provider unavailable')
    },
    log: { warn() {}, error() {}, info() {} },
  })
  const realtime = createKafkaConsumer({
    kafka: harness.kafka,
    groupId: 'krikbuzz-realtime-v1',
    topics: ['krikbuzz.match.ball.v1'],
    onEvent: async () => {
      realtimeHandled = true
    },
  })
  await Promise.all([ai.start(), realtime.start()])

  const event = JSON.stringify({
    eventId: 'ball-event-2',
    type: 'match.ball.recorded',
    data: { matchId: 'match-1', seq: 2 },
  })
  const message = { offset: '0', value: Buffer.from(event) }
  await harness.consumers[0].eachMessage({ topic: 'krikbuzz.match.ball.v1', partition: 0, message })
  await harness.consumers[1].eachMessage({ topic: 'krikbuzz.match.ball.v1', partition: 0, message })

  assert.equal(deadLetters.length, 1)
  assert.equal(realtimeHandled, true)
  await Promise.all([ai.stop(), realtime.stop()])
})

test('approved chat persistence and Kafka outbox insertion share one transaction', async () => {
  const committed = []
  const message = {
    id: 'chat-1',
    matchId: 'match-1',
    userId: 'user-1',
    body: 'Good shot!',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    user: { id: 'user-1', name: 'Fan One' },
  }
  const tx = {
    chatMessage: {
      create: async () => {
        committed.push('chat')
        return message
      },
    },
    outboxEvent: {
      create: async ({ data }) => {
        committed.push(data)
        return data
      },
    },
  }
  const db = {
    match: { findUnique: async () => ({ id: 'match-1', status: 'LIVE' }) },
    $transaction: async (callback) => callback(tx),
  }
  const service = createChatService({
    db,
    rateLimiter: { consume: async () => ({ allowed: true }) },
    moderation: { moderateText: async () => ({ allowed: true }) },
    log: { warn() {}, error() {}, info() {} },
  })

  const result = await service.postMessage({
    matchId: 'match-1',
    user: { userId: 'user-1' },
    text: 'Good shot!',
  })

  assert.equal(result.message.text, 'Good shot!')
  assert.equal(committed[0], 'chat')
  assert.equal(committed[1].topic, 'krikbuzz.chat.message.v1')
  assert.equal(committed[1].payload.message.id, 'chat-1')
})

test('historical replay invokes the shared scoring service serially with stable event IDs', async () => {
  const calls = []
  const replay = createHistoricalReplayService({
    recordBall: async (delivery) => {
      calls.push(delivery)
      return { idempotent: false }
    },
  })

  const deliveries = [
    { batterName: 'Batter A', bowlerName: 'Bowler A' },
    { batterName: 'Batter B', bowlerName: 'Bowler B' },
  ]
  const result = await replay.replayDeliveries({ matchId: 'match-1', deliveries })

  assert.equal(result.length, 2)
  assert.deepEqual(calls.map((delivery) => delivery.eventId), [
    'historical-replay:match-1:1',
    'historical-replay:match-1:2',
  ])
  assert.deepEqual(calls.map((delivery) => delivery.source), ['EXTERNAL_PROVIDER', 'EXTERNAL_PROVIDER'])
})

test('historical replay validates target match status and source before recording', async () => {
  const makeReplay = (matchRow) =>
    createHistoricalReplayService({
      db: { match: { findUnique: async () => matchRow } },
      recordBall: async () => ({ idempotent: false }),
    })

  await assert.rejects(
    () => makeReplay(null).replayDeliveries({ matchId: 'missing', deliveries: [] }),
    (error) => error instanceof ScoringError && error.code === 'MATCH_NOT_FOUND' && error.status === 404,
  )
  await assert.rejects(
    () => makeReplay({ id: 'h-1', status: 'HISTORICAL', source: 'HISTORICAL' }).replayDeliveries({ matchId: 'h-1', deliveries: [] }),
    (error) => error instanceof ScoringError && error.code === 'HISTORICAL_MATCH_READ_ONLY' && error.status === 409,
  )
  await assert.rejects(
    () => makeReplay({ id: 'c-1', status: 'COMPLETED', source: 'SIMULATOR' }).replayDeliveries({ matchId: 'c-1', deliveries: [] }),
    (error) => error instanceof ScoringError && error.code === 'MATCH_NOT_LIVE' && error.status === 409,
  )
})

test('errorHandler preserves 4xx ScoringError messages and redacts 5xx ScoringError messages', () => {
  function invokeHandler(err) {
    let statusCode = null
    let body = null
    const res = {
      headersSent: false,
      setHeader() {},
      status(code) {
        statusCode = code
        return this
      },
      json(payload) {
        body = payload
      },
    }
    errorHandler(err, { id: 'req-1', log: { error() {} } }, res, () => {})
    return { statusCode, body }
  }

  const clientErr = invokeHandler(new ScoringError('wicket details are required.', { code: 'VALIDATION_ERROR', status: 400 }))
  assert.equal(clientErr.statusCode, 400)
  assert.equal(clientErr.body.code, 'VALIDATION_ERROR')
  assert.equal(clientErr.body.message, 'wicket details are required.')

  const serverErr = invokeHandler(new ScoringError('internal db failure', { code: 'INTERNAL_SCORING', status: 503 }))
  assert.equal(serverErr.statusCode, 503)
  assert.equal(serverErr.body.code, 'INTERNAL_SCORING')
  assert.equal(serverErr.body.message, 'Something went wrong on our side. Please try again.')
})
