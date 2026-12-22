import { EVENT_TOPICS } from '../config/constants.js'
import { createEventConsumer } from '../lib/eventBus.js'
import { logger as defaultLogger } from '../lib/logger.js'
import { publishRealtimeMessage } from '../websocket/realtimeBridge.js'

const MATCH_KEY_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

function toRealtimeMessage(event) {
  const data =
    event.data && typeof event.data === 'object' && !Array.isArray(event.data)
      ? { ...event.data, matchId: event.data.matchId ?? event.key }
      : { matchId: event.key, value: event.data }

  return {
    room: `match:${event.key}`,
    frame: { type: event.type, data },
  }
}

// Consumes durable `match-events` stream events and republishes them on the
// ephemeral realtime channel. Publish with:
//   eventBus.publish('match-events', { key: matchId, type: 'match.event', data })
export function createMatchEventRelay({ redis, consumerName, group, streamPrefix, log = defaultLogger }) {
  if (!redis) throw new TypeError('createMatchEventRelay requires a Redis client for publishing.')
  if (typeof consumerName !== 'string' || consumerName.trim().length === 0) {
    throw new TypeError('createMatchEventRelay requires a consumerName.')
  }

  const consumer = createEventConsumer({
    topic: EVENT_TOPICS.MATCH_EVENTS,
    consumer: consumerName,
    group,
    streamPrefix,
    log,
    onEvent: async (event) => {
      if (!MATCH_KEY_PATTERN.test(event.key)) {
        log.warn('dropping match event with an invalid key', {
          streamId: event.streamId,
          type: event.type,
        })
        return
      }
      await publishRealtimeMessage(redis, toRealtimeMessage(event))
    },
  })

  return {
    start: () => consumer.start(),
    stop: () => consumer.stop(),
  }
}
