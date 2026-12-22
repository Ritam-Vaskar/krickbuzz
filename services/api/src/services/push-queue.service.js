import { redis } from '../lib/redis.js'
import { createEventBus } from '../lib/eventBus.js'

export const PUSH_QUEUE_TOPIC = 'push-events'

export function createPushQueue({ redisClient = redis } = {}) {
  if (!redisClient) throw new TypeError('createPushQueue requires Redis.')
  const eventBus = createEventBus({ redis: redisClient })

  function enqueueEvent({ matchId, eventType, seq, batterName = null }) {
    return eventBus.publish(PUSH_QUEUE_TOPIC, {
      key: String(matchId),
      type: 'push.event.requested',
      data: { matchId, eventType, seq, batterName },
    })
  }

  return { enqueueEvent }
}

export const pushQueue = createPushQueue()
