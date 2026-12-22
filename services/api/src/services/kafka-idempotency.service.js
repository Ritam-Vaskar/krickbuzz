import { Prisma } from '@prisma/client'

export function isPrismaUniqueError(error) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
}

export async function isEventProcessed(db, consumerName, eventId) {
  return Boolean(
    await db.processedKafkaEvent.findUnique({
      where: { consumerName_eventId: { consumerName, eventId } },
      select: { eventId: true },
    }),
  )
}

export async function markEventProcessed(db, consumerName, eventId) {
  try {
    await db.processedKafkaEvent.create({ data: { consumerName, eventId } })
    return true
  } catch (error) {
    if (isPrismaUniqueError(error)) return false
    throw error
  }
}
