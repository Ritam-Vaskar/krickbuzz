import { logger as defaultLogger } from '../lib/logger.js'
import { prisma as defaultPrisma } from '../lib/prisma.js'
import { cricketProviderClient as defaultProviderClient } from './cricket-provider.service.js'
import { recordBall as defaultRecordBall } from './scoring.service.js'

async function upsertTeam(tx, team) {
  const existing = await tx.team.findFirst({
    where: { OR: [{ code: team.code }, { name: team.name }] },
  })
  if (existing) return existing
  return tx.team.create({
    data: {
      name: team.name,
      shortName: team.shortName,
      code: team.code,
    },
  })
}

/**
 * Syncs real-world fixtures and live ball-by-ball deliveries from an external
 * cricket provider into PostgreSQL + the Kafka transactional outbox.
 */
export function createExternalSyncService({
  db = defaultPrisma,
  providerClient = defaultProviderClient,
  recordBall = defaultRecordBall,
  log = defaultLogger,
} = {}) {
  async function syncFixtures() {
    if (!providerClient.isConfigured()) {
      return { skipped: true, synced: 0, reason: 'provider_disabled' }
    }

    const fixtures = await providerClient.fetchMatches()
    let synced = 0

    for (const fixture of fixtures) {
      try {
        await db.$transaction(async (tx) => {
          const homeTeam = await upsertTeam(tx, fixture.homeTeam)
          const awayTeam = await upsertTeam(tx, fixture.awayTeam)
          if (homeTeam.id === awayTeam.id) return
          const slug = `ext-${fixture.externalId}`.slice(0, 120)

        const existing = await tx.match.findFirst({
          where: { OR: [{ externalId: fixture.externalId }, { slug }] },
          select: { id: true, source: true, status: true },
        })

        // Never overwrite simulator or historical archive records.
        if (existing && existing.source !== 'EXTERNAL_PROVIDER') return

        let match
        if (existing) {
          match = await tx.match.update({
            where: { id: existing.id },
            data: {
              title: fixture.title,
              league: fixture.league,
              venue: fixture.venue,
              status: existing.status === 'COMPLETED' ? 'COMPLETED' : fixture.status,
              resultSummary: fixture.resultSummary ?? undefined,
              startAt: fixture.startAt,
            },
          })
        } else {
          match = await tx.match.create({
            data: {
              slug,
              externalId: fixture.externalId,
              title: fixture.title,
              league: fixture.league,
              format: fixture.format,
              status: fixture.status,
              resultSummary: fixture.resultSummary ?? null,
              source: 'EXTERNAL_PROVIDER',
              venue: fixture.venue,
              startAt: fixture.startAt,
              oversPerInnings: fixture.oversPerInnings,
              homeTeamId: homeTeam.id,
              awayTeamId: awayTeam.id,
              currentInningsNumber: Math.max(1, fixture.scores?.length ?? 1),
            },
          })
        }

        if (Array.isArray(fixture.scores) && fixture.scores.length > 0) {
          for (const score of fixture.scores) {
            const battingTeamId = score.battingSide === 'away' ? awayTeam.id : homeTeam.id
            const bowlingTeamId = score.battingSide === 'away' ? homeTeam.id : awayTeam.id
            const isFinal =
              match.status === 'COMPLETED' || score.inningsNumber < fixture.scores.length
            await tx.innings.upsert({
              where: {
                matchId_inningsNumber: {
                  matchId: match.id,
                  inningsNumber: score.inningsNumber,
                },
              },
              update: {
                runs: score.runs,
                wickets: score.wickets,
                legalBalls: score.legalBalls,
                status: isFinal ? 'COMPLETED' : 'IN_PROGRESS',
              },
              create: {
                matchId: match.id,
                battingTeamId,
                bowlingTeamId,
                inningsNumber: score.inningsNumber,
                label: score.label,
                runs: score.runs,
                wickets: score.wickets,
                legalBalls: score.legalBalls,
                status: isFinal ? 'COMPLETED' : 'IN_PROGRESS',
                startedAt: fixture.startAt,
                ...(isFinal ? { completedAt: new Date() } : {}),
              },
            })
          }
        } else if (match.status === 'LIVE') {
          const inningsCount = await tx.innings.count({ where: { matchId: match.id } })
          if (inningsCount === 0) {
            await tx.innings.create({
              data: {
                matchId: match.id,
                battingTeamId: homeTeam.id,
                bowlingTeamId: awayTeam.id,
                inningsNumber: 1,
                label: '1st innings',
                status: 'IN_PROGRESS',
                startedAt: new Date(),
              },
            })
          }
        }
        synced += 1
        })
      } catch (error) {
        log.warn('skipped external fixture sync due to database constraint', {
          externalId: fixture.externalId,
          title: fixture.title,
          message: error?.message,
        })
      }
    }

    log.info('external cricket fixtures synced', { synced, totalFetched: fixtures.length })
    return { skipped: false, synced, totalFetched: fixtures.length }
  }

  async function pollLiveMatches() {
    if (!providerClient.isConfigured()) {
      return { skipped: true, matchesPolled: 0, recordedBalls: 0, reason: 'provider_disabled' }
    }

    const liveMatches = await db.match.findMany({
      where: { source: 'EXTERNAL_PROVIDER', status: 'LIVE' },
      select: {
        id: true,
        externalId: true,
        innings: {
          where: { status: 'IN_PROGRESS' },
          orderBy: { inningsNumber: 'desc' },
          take: 1,
          select: { id: true, inningsNumber: true },
        },
      },
    })

    let recordedBalls = 0
    for (const match of liveMatches) {
      if (!match.externalId) continue
      const activeInnings = match.innings[0]
      if (!activeInnings) continue

      try {
        const deliveries = await providerClient.fetchMatchDeliveries(match.externalId)
        for (const delivery of deliveries) {
          const eventId = `provider:${match.externalId}:${delivery.externalBallId}`
          const result = await recordBall({
            matchId: match.id,
            inningsId: activeInnings.id,
            batterName: delivery.batterName,
            bowlerName: delivery.bowlerName,
            nonStrikerName: delivery.nonStrikerName,
            runsOffBat: delivery.runsOffBat,
            extras: delivery.extras,
            extraType: delivery.extraType,
            isWicket: delivery.isWicket,
            wicket: delivery.wicket,
            deliveredAt: delivery.deliveredAt,
            source: 'EXTERNAL_PROVIDER',
            eventId,
            autoProgress: true,
          })
          if (!result?.idempotent) recordedBalls += 1
        }
      } catch (error) {
        log.warn('external live match poll failed', {
          matchId: match.id,
          externalId: match.externalId,
          errorName: error?.name ?? 'Error',
          message: error?.message,
        })
      }
    }

    return { skipped: false, matchesPolled: liveMatches.length, recordedBalls }
  }

  return { syncFixtures, pollLiveMatches }
}

export const externalSyncService = createExternalSyncService()
