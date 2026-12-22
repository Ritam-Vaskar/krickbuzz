import { env } from '../config/env.js'
import { KAFKA_TOPICS, kafkaConsumerGroup } from '../config/kafkaTopics.js'
import { prisma } from '../lib/prisma.js'
import { logger } from '../lib/logger.js'
import { isPrismaUniqueError } from '../services/kafka-idempotency.service.js'
import { createKafkaConsumer } from './kafkaConsumer.js'

const NON_BOWLER_EXTRAS = new Set(['BYE', 'LEG_BYE', 'PENALTY'])

function calculateMatchAnalytics(balls) {
  const inningsById = new Map()
  const batters = new Map()
  const bowlers = new Map()

  for (const ball of balls) {
    let innings = inningsById.get(ball.inningsId)
    if (!innings) {
      innings = {
        inningsId: ball.inningsId,
        inningsNumber: ball.innings?.inningsNumber ?? null,
        overs: new Map(),
      }
      inningsById.set(ball.inningsId, innings)
    }

    const over = innings.overs.get(ball.overNumber) ?? {
      overNumber: ball.overNumber,
      runs: 0,
      wickets: 0,
      deliveries: 0,
    }
    over.runs += ball.totalRuns
    over.wickets += ball.isWicket ? 1 : 0
    over.deliveries += 1
    innings.overs.set(ball.overNumber, over)

    const batter = batters.get(ball.batterName) ?? {
      player: ball.batterName,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      dismissals: 0,
    }
    batter.runs += ball.runsOffBat
    batter.balls += ball.extraType === 'WIDE' ? 0 : 1
    batter.fours += ball.runsOffBat === 4 ? 1 : 0
    batter.sixes += ball.runsOffBat === 6 ? 1 : 0
    batter.dismissals += ball.isWicket && ball.wicket?.batterName === ball.batterName ? 1 : 0
    batters.set(ball.batterName, batter)

    const bowler = bowlers.get(ball.bowlerName) ?? {
      player: ball.bowlerName,
      runsConceded: 0,
      wickets: 0,
      legalBalls: 0,
    }
    bowler.runsConceded += ball.totalRuns - (NON_BOWLER_EXTRAS.has(ball.extraType) ? ball.extras : 0)
    bowler.wickets += ball.isWicket && !['RUN_OUT', 'RETIRED_HURT', 'OBSTRUCTING_THE_FIELD', 'TIMED_OUT'].includes(ball.wicket?.dismissalType) ? 1 : 0
    bowler.legalBalls += ball.legalDelivery ? 1 : 0
    bowlers.set(ball.bowlerName, bowler)
  }

  return {
    innings: [...inningsById.values()]
      .sort((left, right) => (left.inningsNumber ?? 0) - (right.inningsNumber ?? 0))
      .map((innings) => ({
        inningsId: innings.inningsId,
        inningsNumber: innings.inningsNumber,
        overs: [...innings.overs.values()].sort((left, right) => left.overNumber - right.overNumber),
      })),
    batters: [...batters.values()].sort((left, right) => right.runs - left.runs),
    bowlers: [...bowlers.values()].sort((left, right) => right.wickets - left.wickets),
  }
}

export function createAnalyticsConsumer({ db = prisma, consumerOptions = {}, log = logger } = {}) {
  const consumerName = kafkaConsumerGroup('analytics', env.kafka.groupPrefix)
  return createKafkaConsumer({
    ...consumerOptions,
    groupId: consumerName,
    topics: [KAFKA_TOPICS.BALL],
    log,
    onEvent: async (event) => {
      const matchId = event.data.matchId ?? event.aggregateId
      if (typeof matchId !== 'string') throw new Error('Analytics ball event has no matchId.')

      try {
        await db.$transaction(async (tx) => {
          await tx.processedKafkaEvent.create({
            data: { consumerName, eventId: event.eventId },
          })
          const balls = await tx.ball.findMany({
            where: { matchId },
            orderBy: { seq: 'asc' },
            select: {
              matchId: true,
              inningsId: true,
              seq: true,
              overNumber: true,
              batterName: true,
              bowlerName: true,
              runsOffBat: true,
              extras: true,
              extraType: true,
              totalRuns: true,
              isWicket: true,
              legalDelivery: true,
              wicket: { select: { batterName: true, dismissalType: true } },
              innings: { select: { inningsNumber: true } },
            },
          })
          const data = calculateMatchAnalytics(balls)
          await tx.matchAnalytics.upsert({
            where: { matchId },
            create: { matchId, lastBallSeq: Number(event.data.seq) || 0, data },
            update: { lastBallSeq: Number(event.data.seq) || 0, data },
          })
        })
      } catch (error) {
        if (isPrismaUniqueError(error)) return
        throw error
      }
    },
  })
}

export { calculateMatchAnalytics }
