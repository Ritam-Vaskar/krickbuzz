import { KAFKA_TOPICS } from '../config/kafkaTopics.js'
import { prisma as defaultPrisma } from '../lib/prisma.js'

export function createPushQueue({ db = defaultPrisma } = {}) {
  if (!db?.outboxEvent?.create) throw new TypeError('createPushQueue requires a Prisma client.')

  async function enqueueEvent({ matchId, eventType, seq, batterName = null }) {
    return db.outboxEvent.create({
      data: {
        topic: KAFKA_TOPICS.NOTIFICATION,
        type: 'notification.push.requested',
        aggregateType: 'match',
        aggregateId: String(matchId),
        payload: { matchId, eventType, seq: seq ?? null, batterName },
      },
    })
  }

  return { enqueueEvent }
}

export const pushQueue = createPushQueue()
