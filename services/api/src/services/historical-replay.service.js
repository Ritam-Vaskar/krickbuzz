import { prisma as defaultPrisma } from '../lib/prisma.js'
import { ScoringError, recordBall as defaultRecordBall } from './scoring.service.js'

export function createHistoricalReplayService({
  recordBall = defaultRecordBall,
  db = recordBall === defaultRecordBall ? defaultPrisma : null,
} = {}) {
  async function validateTargetMatch(matchId) {
    if (!db) return
    const match = await db.match.findUnique({
      where: { id: matchId },
      select: { id: true, status: true, source: true },
    })
    if (!match) {
      throw new ScoringError('Match not found.', { code: 'MATCH_NOT_FOUND', status: 404 })
    }
    if (match.source === 'HISTORICAL') {
      throw new ScoringError('Historical match records are read-only.', {
        code: 'HISTORICAL_MATCH_READ_ONLY',
        status: 409,
      })
    }
    if (match.status !== 'LIVE') {
      throw new ScoringError('Only live matches accept new deliveries.', {
        code: 'MATCH_NOT_LIVE',
        status: 409,
      })
    }
  }

  async function replayDeliveries({ matchId, deliveries }) {
    if (typeof matchId !== 'string' || matchId.trim().length === 0) {
      throw new ScoringError('Historical replay requires a matchId.', {
        code: 'VALIDATION_ERROR',
        status: 400,
      })
    }
    if (!Array.isArray(deliveries)) {
      throw new ScoringError('Historical replay deliveries must be an array.', {
        code: 'VALIDATION_ERROR',
        status: 400,
      })
    }

    const normalizedMatchId = matchId.trim()
    await validateTargetMatch(normalizedMatchId)

    const results = []
    for (const [index, delivery] of deliveries.entries()) {
      if (!delivery || typeof delivery !== 'object' || Array.isArray(delivery)) {
        throw new ScoringError(`Delivery at index ${index} must be an object.`, {
          code: 'VALIDATION_ERROR',
          status: 400,
        })
      }
      results.push(
        await recordBall({
          ...delivery,
          matchId: normalizedMatchId,
          source: 'EXTERNAL_PROVIDER',
          eventId: delivery.eventId ?? `historical-replay:${normalizedMatchId}:${index + 1}`,
          autoProgress: true,
        }),
      )
    }
    return results
  }

  return { replayDeliveries }
}

export const historicalReplayService = createHistoricalReplayService()
