import { prisma as defaultPrisma } from '../lib/prisma.js'
import { recordBall as defaultRecordBall } from '../services/scoring.service.js'
import { ApiError } from '../utils/ApiError.js'
import { DEMO_TEAMS, SIMULATOR_MATCH_ID } from './constants.js'

function pickBattingTeam(match) {
  const homeTeamId = match.homeTeamId
  const awayTeamId = match.awayTeamId
  const battingTeamId = match.tossDecision === 'BOWL' ? awayTeamId : homeTeamId
  return {
    battingTeamId,
    bowlingTeamId: battingTeamId === homeTeamId ? awayTeamId : homeTeamId,
  }
}

export function createPrismaSimulatorStore({
  prisma = defaultPrisma,
  recordBall = defaultRecordBall,
} = {}) {
  async function ensureDemoMatch(matchId) {
    return prisma.$transaction(async (tx) => {
      for (const team of [DEMO_TEAMS.home, DEMO_TEAMS.away]) {
        await tx.team.upsert({
          where: { id: team.id },
          update: {
            name: team.name,
            shortName: team.shortName,
            code: team.code,
            homeVenue: team.homeVenue,
          },
          create: { ...team },
        })
      }

      let match = await tx.match.findUnique({ where: { id: matchId } })
      if (!match) {
        match = await tx.match.create({
          data: {
            id: matchId,
            slug: matchId,
            externalId: `simulator-${matchId}`,
            title: `${DEMO_TEAMS.home.name} vs ${DEMO_TEAMS.away.name}`,
            league: 'Krikbuzz Live',
            stage: 'Live Simulator',
            format: 'T20',
            status: 'LIVE',
            source: 'SIMULATOR',
            venue: DEMO_TEAMS.home.homeVenue,
            startAt: new Date(),
            oversPerInnings: 20,
            homeTeamId: DEMO_TEAMS.home.id,
            awayTeamId: DEMO_TEAMS.away.id,
            tossWinnerTeamId: DEMO_TEAMS.home.id,
            tossDecision: 'BAT',
            tossText: `${DEMO_TEAMS.home.name} won the toss and elected to bat.`,
            currentInningsNumber: 1,
            revision: 0,
            lastBallSeq: 0,
          },
        })
      } else if (match.source === 'HISTORICAL') {
        throw new ApiError('Historical match records are read-only.', {
          status: 409,
          code: 'HISTORICAL_MATCH_READ_ONLY',
        })
      } else if (match.status === 'SCHEDULED') {
        match = await tx.match.update({
          where: { id: matchId },
          data: { status: 'LIVE' },
        })
      }

      const inningsCount = await tx.innings.count({ where: { matchId } })
      if (inningsCount === 0) {
        const { battingTeamId, bowlingTeamId } = pickBattingTeam(match)
        await tx.innings.create({
          data: {
            matchId,
            battingTeamId,
            bowlingTeamId,
            inningsNumber: 1,
            label: '1st innings',
            status: 'IN_PROGRESS',
            startedAt: new Date(),
          },
        })
      }

      return tx.match.findUnique({ where: { id: matchId } })
    })
  }

  async function ensureMatch(matchId) {
    if (matchId === SIMULATOR_MATCH_ID) {
      return ensureDemoMatch(matchId)
    }

    const match = await prisma.match.findUnique({ where: { id: matchId } })
    if (!match) {
      throw new ApiError('Match not found.', { status: 404, code: 'MATCH_NOT_FOUND' })
    }
    if (match.source === 'HISTORICAL') {
      throw new ApiError('Historical match records are read-only.', {
        status: 409,
        code: 'HISTORICAL_MATCH_READ_ONLY',
      })
    }
    return match
  }

  async function loadMatch(matchId) {
    return prisma.match.findUnique({
      where: { id: matchId },
      include: {
        homeTeam: true,
        awayTeam: true,
        innings: {
          orderBy: { inningsNumber: 'asc' },
          include: {
            battingTeam: true,
            bowlingTeam: true,
            balls: {
              orderBy: { seq: 'asc' },
              include: {
                wicket: {
                  select: { batterName: true, dismissalType: true },
                },
              },
            },
          },
        },
      },
    })
  }

  async function resetMatch(matchId) {
    return prisma.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw`
          SELECT "id" FROM "matches" WHERE "id" = ${matchId} FOR UPDATE
        `
        if (locked.length === 0) {
          throw new ApiError('Match not found.', { status: 404, code: 'MATCH_NOT_FOUND' })
        }

        const match = await tx.match.findUnique({ where: { id: matchId } })
        if (match.source === 'HISTORICAL') {
          throw new ApiError('Historical match records are read-only.', {
            status: 409,
            code: 'HISTORICAL_MATCH_READ_ONLY',
          })
        }

        const commentary = await tx.commentary.deleteMany({ where: { matchId } })
        const wickets = await tx.wicket.deleteMany({ where: { matchId } })
        const snapshots = await tx.scoreSnapshot.deleteMany({ where: { matchId } })
        const events = await tx.matchEvent.deleteMany({ where: { matchId } })
        const predictions = await tx.prediction.deleteMany({ where: { matchId } })
        const balls = await tx.ball.deleteMany({ where: { matchId } })
        const inningsDeleted = await tx.innings.deleteMany({ where: { matchId } })
        const outbox = await tx.outboxEvent.deleteMany({
          where: { aggregateType: 'match', aggregateId: matchId },
        })

        const { battingTeamId, bowlingTeamId } = pickBattingTeam(match)
        const now = new Date()
        await tx.innings.create({
          data: {
            matchId,
            battingTeamId,
            bowlingTeamId,
            inningsNumber: 1,
            label: '1st innings',
            status: 'IN_PROGRESS',
            startedAt: now,
          },
        })

        await tx.match.update({
          where: { id: matchId },
          data: {
            status: 'LIVE',
            currentInningsNumber: 1,
            revision: 0,
            lastBallSeq: 0,
            winnerTeamId: null,
            resultSummary: null,
            endedAt: null,
          },
        })

        return {
          balls: balls.count,
          wickets: wickets.count,
          snapshots: snapshots.count,
          commentary: commentary.count,
          events: events.count,
          predictions: predictions.count,
          innings: inningsDeleted.count,
          outbox: outbox.count,
        }
      },
      { maxWait: 5000, timeout: 15000 },
    )
  }

  async function recordDelivery(input) {
    return recordBall(input)
  }

  return {
    ensureMatch,
    loadMatch,
    recordDelivery,
    resetMatch,
  }
}
