import { env } from '../config/env.js'
import { logger as defaultLogger } from '../lib/logger.js'
import { closeRedisClient, createRedisClient } from '../lib/redis.js'
import { toBallFrame } from './ballEvents.js'
import { CHAT_FRAME_TYPE, toChatFrame } from './chatEvents.js'
import { matchIdFromRoom, matchRoom, realtimeEnvelopeSchema } from './protocol.js'

// Fan-out path: producer -> Redis Pub/Sub channel -> every API instance's
// bridge -> that instance's hub -> match rooms -> sockets.
//
// Redis Pub/Sub is transport only; PostgreSQL is the historical source of truth
// and is queried during every catch-up. If Kafka is added later, its consumer
// normalizes ball events and publishes them here, so there is still one path.
export function publishRealtimeMessage(
  redis,
  { room, frame, publishedAt, source, eventId, channel = env.ws.realtimeChannel },
) {
  const envelope = realtimeEnvelopeSchema.parse({
    room,
    frame,
    ...(typeof publishedAt === 'number' ? { publishedAt } : { publishedAt: Date.now() }),
    ...(source ? { source } : {}),
    ...(eventId ? { eventId } : {}),
  })
  return redis.publish(channel, JSON.stringify(envelope))
}

function normalizeEnvelope(envelope) {
  const { room, frame } = envelope
  const matchId = matchIdFromRoom(room)

  if (frame.type === 'ball') {
    const candidate =
      frame.data && typeof frame.data === 'object' && !Array.isArray(frame.data) && frame.seq === undefined
        ? frame.data
        : frame
    const ball = toBallFrame(candidate, { matchId }) ?? toBallFrame(frame, { matchId })
    if (!ball || ball.matchId !== matchId) return null
    return {
      room,
      frame: ball,
      meta: {
        publishedAt: envelope.publishedAt,
        source: envelope.source,
        eventId: envelope.eventId,
      },
    }
  }

  if (
    frame.type === 'match.event' &&
    frame.data &&
    typeof frame.data === 'object' &&
    frame.data.kind === 'ball'
  ) {
    const ball = toBallFrame(frame.data, { matchId })
    if (!ball || ball.matchId !== matchId) return null
    const publishedAt =
      typeof envelope.publishedAt === 'number'
        ? envelope.publishedAt
        : typeof frame.data.publishedAt === 'number'
          ? frame.data.publishedAt
          : undefined
    return {
      room,
      frame: ball,
      meta: { publishedAt, source: envelope.source, eventId: envelope.eventId },
    }
  }

  if (frame.type === CHAT_FRAME_TYPE) {
    const chat = toChatFrame(frame.data)
    if (!chat || chat.data.matchId !== matchId) return null
    return {
      room,
      frame: chat,
      meta: {
        publishedAt: envelope.publishedAt,
        source: envelope.source,
        eventId: envelope.eventId,
      },
    }
  }

  return {
    room,
    frame,
    meta: {
      publishedAt: envelope.publishedAt,
      source: envelope.source,
      eventId: envelope.eventId,
    },
  }
}

export function createRealtimeBridge({
  hub,
  channel = env.ws.realtimeChannel,
  log = defaultLogger,
  subscriber = null,
} = {}) {
  if (!hub) throw new TypeError('createRealtimeBridge requires a hub.')

  const ownsSubscriber = !subscriber
  const client = subscriber ?? createRedisClient({ name: 'krikbuzz-realtime-subscriber' })

  let started = false
  let startPromise = null
  let messageHandler = null
  let resolveReady = null
  let rejectReady = null

  const ready = new Promise((resolve, reject) => {
    resolveReady = resolve
    rejectReady = reject
  })
  // Consumers may only read `ready` later (gateway upgrades); keep a rejection
  // handled here so a failed start never becomes an unhandled rejection.
  ready.catch(() => {})

  function handleMessage(receivedChannel, raw) {
    if (receivedChannel !== channel) return

    let envelope
    try {
      const parsed = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'))
      if (parsed && parsed.type === 'ball' && !parsed.room && typeof parsed.matchId === 'string') {
        envelope = realtimeEnvelopeSchema.parse({
          room: matchRoom(parsed.matchId),
          frame: parsed,
          ...(typeof parsed.publishedAt === 'number' ? { publishedAt: parsed.publishedAt } : {}),
        })
      } else {
        envelope = realtimeEnvelopeSchema.parse(parsed)
      }
    } catch (error) {
      log.warn('ignored malformed realtime message', { error: error?.message ?? String(error) })
      return
    }

    const normalized = normalizeEnvelope(envelope)
    if (!normalized) {
      log.warn('ignored malformed realtime ball frame', { room: envelope.room })
      return
    }

    const delivered = hub.broadcast(normalized.room, normalized.frame, normalized.meta)
    log.debug('realtime message broadcast', {
      room: normalized.room,
      type: normalized.frame.type,
      delivered,
    })
  }

  function start() {
    if (started) return Promise.resolve(ready)
    if (startPromise) return startPromise

    startPromise = (async () => {
      messageHandler = handleMessage
      client.on('message', messageHandler)

      if (client.status === 'wait' || client.status === 'end') {
        await client.connect()
      }
      await client.subscribe(channel)
      started = true
      log.info('realtime bridge subscribed', { channel })
      resolveReady()
    })()

    return startPromise.catch((error) => {
      startPromise = null
      if (messageHandler) client.off?.('message', messageHandler)
      messageHandler = null
      rejectReady(error)
      throw error
    })
  }

  async function stop() {
    if (startPromise) {
      try {
        await startPromise
      } catch {
        // Startup failure already surfaced to the caller of start().
      }
    }

    if (messageHandler) client.off?.('message', messageHandler)
    messageHandler = null

    if (started) {
      try {
        await client.unsubscribe(channel)
      } catch (error) {
        log.warn('realtime bridge unsubscribe failed', { error: error?.message ?? String(error) })
      }
    }
    started = false
    startPromise = null

    if (ownsSubscriber) await closeRedisClient(client)
  }

  return {
    start,
    stop,
    ready,
    channel,
    subscriber: client,
    get started() {
      return started
    },
  }
}
