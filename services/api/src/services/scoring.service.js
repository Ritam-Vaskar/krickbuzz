import { prisma } from '../lib/prisma.js'
import { aiQueue } from './ai-queue.service.js'
import { pushQueue } from './push-queue.service.js'
import { logger } from '../lib/logger.js'
import { lockPredictionsForOver, scoreOverInTransaction } from './prediction.service.js'
import {
  buildResultSummary,
  formatOvers,
  isInningsComplete,
  resolveMatchResult,
} from '../simulator/rules.js'

const EXTRA_TYPES = new Set(['WIDE', 'NO_BALL', 'BYE', 'LEG_BYE', 'PENALTY'])
const NON_LEGAL_EXTRAS = new Set(['WIDE', 'NO_BALL'])
const LIVE_SOURCES = new Set(['SIMULATOR', 'SCORER', 'EXTERNAL_PROVIDER'])
const WICKET_TYPES = new Set([
  'BOWLED',
  'CAUGHT',
  'LBW',
  'RUN_OUT',
  'STUMPED',
  'HIT_WICKET',
  'CAUGHT_AND_BOWLED',
  'RETIRED_HURT',
  'OBSTRUCTING_THE_FIELD',
  'TIMED_OUT',
  'OTHER',
])
const COMMENTARY_SOURCES = new Set(['HUMAN', 'AI', 'EXTERNAL_PROVIDER', 'SIMULATOR'])
const AI_STATUSES = new Set(['NOT_REQUESTED', 'PENDING', 'COMPLETED', 'FAILED'])

export class ScoringError extends Error {
  constructor(message, { code = 'SCORING_ERROR', status = 400 } = {}) {
    super(message)
    this.name = 'ScoringError'
    this.code = code
    this.status = status
  }
}

function requireString(value, field, { max = 80, optional = false } = {}) {
  if (optional && (value === undefined || value === null || value === '')) return null
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ScoringError(`${field} is required.`, { code: 'VALIDATION_ERROR' })
  }
  const trimmed = value.trim()
  if (trimmed.length > max) {
    throw new ScoringError(`${field} must be at most ${max} characters.`, { code: 'VALIDATION_ERROR' })
  }
  return trimmed
}

function optionalNumber(value, field, { max } = {}) {
  if (value === undefined || value === null) return null
  if (!Number.isInteger(value) || value < 0 || (max !== undefined && value > max)) {
    throw new ScoringError(`${field} must be a non-negative integer.`, { code: 'VALIDATION_ERROR' })
  }
  return value
}

function validateBallInput(input) {
  if (!input || typeof input !== 'object') {
    throw new ScoringError('A ball payload is required.', { code: 'VALIDATION_ERROR' })
  }

  const matchId = requireString(input.matchId, 'matchId', { max: 64 })
  const inningsId = requireString(input.inningsId, 'inningsId', { max: 64 })
  const batterName = requireString(input.batterName, 'batterName', { max: 80 })
  const bowlerName = requireString(input.bowlerName, 'bowlerName', { max: 80 })
  const nonStrikerName = requireString(input.nonStrikerName, 'nonStrikerName', { max: 80, optional: true })

  const runsOffBat = input.runsOffBat ?? 0
  const extras = input.extras ?? 0
  if (!Number.isInteger(runsOffBat) || runsOffBat < 0 || runsOffBat > 36) {
    throw new ScoringError('runsOffBat must be an integer between 0 and 36.', { code: 'VALIDATION_ERROR' })
  }
  if (!Number.isInteger(extras) || extras < 0 || extras > 50) {
    throw new ScoringError('extras must be an integer between 0 and 50.', { code: 'VALIDATION_ERROR' })
  }

  const extraType = input.extraType ?? null
  if (extraType !== null && !EXTRA_TYPES.has(extraType)) {
    throw new ScoringError('extraType is not a supported extra.', { code: 'VALIDATION_ERROR' })
  }
  if ((extras > 0) !== (extraType !== null)) {
    throw new ScoringError('extras and extraType must be provided together.', { code: 'VALIDATION_ERROR' })
  }
  if (extraType === 'WIDE' && runsOffBat > 0) {
    throw new ScoringError('Runs scored off a wide are extras, not runs off bat.', { code: 'VALIDATION_ERROR' })
  }

  const source = input.source ?? 'SCORER'
  if (!LIVE_SOURCES.has(source)) {
    throw new ScoringError('source must be SIMULATOR, SCORER or EXTERNAL_PROVIDER.', { code: 'VALIDATION_ERROR' })
  }

  const isWicket = input.isWicket === true
  let wicket = null
  if (isWicket) {
    if (!input.wicket || typeof input.wicket !== 'object') {
      throw new ScoringError('wicket details are required when isWicket is true.', { code: 'VALIDATION_ERROR' })
    }
    if (!WICKET_TYPES.has(input.wicket.dismissalType)) {
      throw new ScoringError('wicket.dismissalType is not a supported dismissal.', { code: 'VALIDATION_ERROR' })
    }
    wicket = {
      batterName: requireString(input.wicket.batterName ?? batterName, 'wicket.batterName', { max: 80 }),
      bowlerName: requireString(input.wicket.bowlerName ?? bowlerName, 'wicket.bowlerName', { max: 80 }),
      dismissalType: input.wicket.dismissalType,
      fielderName: requireString(input.wicket.fielderName, 'wicket.fielderName', { max: 80, optional: true }),
      dismissedBatterRuns: optionalNumber(input.wicket.dismissedBatterRuns, 'wicket.dismissedBatterRuns'),
      dismissedBatterBalls: optionalNumber(input.wicket.dismissedBatterBalls, 'wicket.dismissedBatterBalls'),
      description: requireString(input.wicket.description, 'wicket.description', { max: 240, optional: true }),
    }
  } else if (input.wicket) {
    throw new ScoringError('wicket details were provided but isWicket is false.', { code: 'VALIDATION_ERROR' })
  }

  const eventId = requireString(input.eventId, 'eventId', { max: 128, optional: true })
  const actorUserId = requireString(input.actorUserId, 'actorUserId', { max: 64, optional: true })

  let deliveredAt = new Date()
  if (input.deliveredAt !== undefined && input.deliveredAt !== null) {
    deliveredAt = input.deliveredAt instanceof Date ? input.deliveredAt : new Date(input.deliveredAt)
    if (Number.isNaN(deliveredAt.getTime())) {
      throw new ScoringError('deliveredAt must be a valid timestamp.', { code: 'VALIDATION_ERROR' })
    }
  }

  let commentary = null
  if (input.commentaryText !== undefined && input.commentaryText !== null) {
    const text = requireString(input.commentaryText, 'commentaryText', { max: 1000 })
    const commentarySource =
      input.commentarySource ??
      (source === 'SCORER' ? 'HUMAN' : source === 'EXTERNAL_PROVIDER' ? 'EXTERNAL_PROVIDER' : 'SIMULATOR')
    if (!COMMENTARY_SOURCES.has(commentarySource)) {
      throw new ScoringError('commentarySource is not supported.', { code: 'VALIDATION_ERROR' })
    }
    const aiStatus = input.aiStatus ?? 'NOT_REQUESTED'
    if (!AI_STATUSES.has(aiStatus)) {
      throw new ScoringError('aiStatus is not supported.', { code: 'VALIDATION_ERROR' })
    }
    if (commentarySource === 'AI' && aiStatus === 'NOT_REQUESTED') {
      throw new ScoringError('AI commentary must have a generation status.', { code: 'VALIDATION_ERROR' })
    }
    commentary = {
      text,
      source: commentarySource,
      aiStatus,
      aiModel: requireString(input.aiModel, 'aiModel', { max: 80, optional: true }),
    }
  }
  if (!commentary) {
    commentary = {
      text: 'AI commentary pending.',
      source: 'AI',
      aiStatus: 'PENDING',
      aiModel: null,
    }
  }

  return {
    matchId,
    inningsId,
    batterName,
    bowlerName,
    nonStrikerName,
    runsOffBat,
    extras,
    extraType,
    isWicket,
    wicket,
    source,
    eventId,
    actorUserId,
    deliveredAt,
    commentary,
    autoProgress: input.autoProgress === true,
  }
}

// Records a delivery and every derived score/event row in one database
// transaction. The match row is locked FOR UPDATE so seq and the innings
// aggregate stay strictly ordered even with concurrent writers.
export async function recordBall(rawInput) {
  const input = validateBallInput(rawInput)

  const result = await prisma.$transaction(
    async (tx) => {
      const lockedMatches = await tx.$queryRaw`
        SELECT
          "id",
          "status",
          "source",
          "revision",
          "overs_per_innings" AS "oversPerInnings",
          "last_ball_seq" AS "lastBallSeq"
        FROM "matches"
        WHERE "id" = ${input.matchId}
        FOR UPDATE
      `
      const matchRow = lockedMatches[0]
      if (!matchRow) {
        throw new ScoringError('Match not found.', { code: 'MATCH_NOT_FOUND', status: 404 })
      }
      if (matchRow.source === 'HISTORICAL') {
        throw new ScoringError('Historical match records are read-only.', {
          code: 'HISTORICAL_MATCH_READ_ONLY',
          status: 409,
        })
      }
      if (matchRow.status !== 'LIVE') {
        throw new ScoringError('Only live matches accept new deliveries.', { code: 'MATCH_NOT_LIVE', status: 409 })
      }

      if (input.eventId) {
        const existingBall = await tx.ball.findUnique({
          where: { eventId: input.eventId },
          include: {
            wicket: true,
            snapshots: { orderBy: { revision: 'desc' }, take: 1 },
          },
        })
        if (existingBall) {
          return {
            idempotent: true,
            ball: existingBall,
            wicket: existingBall.wicket,
            snapshot: existingBall.snapshots[0] ?? null,
            innings: await tx.innings.findUnique({ where: { id: existingBall.inningsId } }),
            match: await tx.match.findUnique({ where: { id: existingBall.matchId } }),
            matchEvent: null,
            outboxEvent: null,
            commentary: null,
            completion: null,
            lockedPredictions: 0,
            predictionScore: null,
          }
        }
      }

      const innings = await tx.innings.findUnique({ where: { id: input.inningsId } })
      if (!innings || innings.matchId !== input.matchId) {
        throw new ScoringError('Innings not found for this match.', { code: 'INNINGS_NOT_FOUND', status: 404 })
      }
      if (innings.status !== 'IN_PROGRESS') {
        throw new ScoringError('Innings is already completed.', { code: 'INNINGS_COMPLETED', status: 409 })
      }

      const seq = matchRow.lastBallSeq + 1
      const overNumber = Math.floor(innings.legalBalls / 6)
      const ballNumber = (innings.legalBalls % 6) + 1
      const legalDelivery = !NON_LEGAL_EXTRAS.has(input.extraType)
      const totalRuns = input.runsOffBat + input.extras

      const ball = await tx.ball.create({
        data: {
          matchId: input.matchId,
          inningsId: input.inningsId,
          seq,
          overNumber,
          ballNumber,
          batterName: input.batterName,
          bowlerName: input.bowlerName,
          nonStrikerName: input.nonStrikerName,
          runsOffBat: input.runsOffBat,
          extras: input.extras,
          extraType: input.extraType,
          totalRuns,
          isWicket: input.isWicket,
          legalDelivery,
          source: input.source,
          eventId: input.eventId,
          deliveredAt: input.deliveredAt,
        },
      })

      const wicket = input.isWicket
        ? await tx.wicket.create({
            data: {
              ballId: ball.id,
              matchId: input.matchId,
              inningsId: input.inningsId,
              batterName: input.wicket.batterName,
              bowlerName: input.wicket.bowlerName,
              dismissalType: input.wicket.dismissalType,
              fielderName: input.wicket.fielderName,
              dismissedBatterRuns: input.wicket.dismissedBatterRuns,
              dismissedBatterBalls: input.wicket.dismissedBatterBalls,
              description: input.wicket.description,
            },
          })
        : null

      const updatedInnings = await tx.innings.update({
        where: { id: input.inningsId },
        data: {
          runs: { increment: totalRuns },
          wickets: { increment: input.isWicket ? 1 : 0 },
          legalBalls: { increment: legalDelivery ? 1 : 0 },
          extrasTotal: { increment: input.extras },
          extrasByes: { increment: input.extraType === 'BYE' ? input.extras : 0 },
          extrasLegByes: { increment: input.extraType === 'LEG_BYE' ? input.extras : 0 },
          extrasWides: { increment: input.extraType === 'WIDE' ? input.extras : 0 },
          extrasNoBalls: { increment: input.extraType === 'NO_BALL' ? input.extras : 0 },
          extrasPenalty: { increment: input.extraType === 'PENALTY' ? input.extras : 0 },
          revision: { increment: 1 },
          lastBallSeq: seq,
        },
      })

      // First delivery of an over locks every prediction for that over.
      const ballsInOver = await tx.ball.count({
        where: { inningsId: input.inningsId, overNumber },
      })
      let lockedPredictions = 0
      if (ballsInOver === 1) {
        lockedPredictions = await lockPredictionsForOver(tx, {
          matchId: input.matchId,
          inningsId: input.inningsId,
          overNumber,
        })
      }

      // The sixth legal delivery completes the over; score it from the stored
      // delivery rows in the same transaction.
      let predictionScore = null
      if (legalDelivery && updatedInnings.legalBalls % 6 === 0) {
        predictionScore = await scoreOverInTransaction(tx, {
          matchId: input.matchId,
          inningsId: input.inningsId,
          inningsNumber: updatedInnings.inningsNumber,
          overNumber,
        })
      }

      const updatedMatch = await tx.match.update({
        where: { id: input.matchId },
        data: {
          lastBallSeq: seq,
          currentInningsNumber: updatedInnings.inningsNumber,
          revision: { increment: 1 },
        },
      })

      const remainingBalls = matchRow.oversPerInnings * 6 - updatedInnings.legalBalls
      const runRate = updatedInnings.legalBalls > 0 ? ((updatedInnings.runs * 6) / updatedInnings.legalBalls).toFixed(2) : '0.00'
      const requiredRunRate =
        updatedInnings.target != null && remainingBalls > 0
          ? Math.max(0, ((updatedInnings.target - updatedInnings.runs) * 6) / remainingBalls).toFixed(2)
          : null

      const snapshot = await tx.scoreSnapshot.create({
        data: {
          matchId: input.matchId,
          inningsId: input.inningsId,
          revision: updatedInnings.revision,
          lastBallSeq: seq,
          lastBallId: ball.id,
          runs: updatedInnings.runs,
          wickets: updatedInnings.wickets,
          legalBalls: updatedInnings.legalBalls,
          extrasTotal: updatedInnings.extrasTotal,
          extrasByes: updatedInnings.extrasByes,
          extrasLegByes: updatedInnings.extrasLegByes,
          extrasWides: updatedInnings.extrasWides,
          extrasNoBalls: updatedInnings.extrasNoBalls,
          extrasPenalty: updatedInnings.extrasPenalty,
          runRate,
          target: updatedInnings.target,
          requiredRunRate,
        },
      })

      const lastEvent = await tx.matchEvent.findFirst({
        where: { matchId: input.matchId },
        orderBy: { seq: 'desc' },
        select: { seq: true },
      })
      const eventSeq = (lastEvent?.seq ?? 0) + 1
      const eventType = input.isWicket ? 'WICKET_RECORDED' : 'BALL_RECORDED'
      const eventPayload = {
        matchId: input.matchId,
        inningsId: input.inningsId,
        ballId: ball.id,
        seq,
        over: `${overNumber}.${ballNumber}`,
        totalRuns,
        isWicket: input.isWicket,
        score: {
          runs: updatedInnings.runs,
          wickets: updatedInnings.wickets,
          overs: `${Math.floor(updatedInnings.legalBalls / 6)}.${updatedInnings.legalBalls % 6}`,
        },
      }

      const matchEvent = await tx.matchEvent.create({
        data: {
          matchId: input.matchId,
          inningsId: input.inningsId,
          ballId: ball.id,
          actorUserId: input.actorUserId,
          seq: eventSeq,
          type: eventType,
          source: input.source,
          payload: eventPayload,
        },
      })

      const outboxEvent = await tx.outboxEvent.create({
        data: {
          topic: 'match-events',
          type: input.isWicket ? 'match.wicket.recorded' : 'match.ball.recorded',
          aggregateType: 'match',
          aggregateId: input.matchId,
          payload: eventPayload,
        },
      })

      let completion = null
      let finalInnings = updatedInnings
      let finalMatch = updatedMatch

      if (
        input.autoProgress &&
        isInningsComplete({
          runs: updatedInnings.runs,
          wickets: updatedInnings.wickets,
          legalBalls: updatedInnings.legalBalls,
          target: updatedInnings.target,
          oversPerInnings: matchRow.oversPerInnings,
        })
      ) {
        const completedAt = new Date()
        let nextEventSeq = eventSeq + 1
        const completedInnings = await tx.innings.update({
          where: { id: input.inningsId },
          data: { status: 'COMPLETED', completedAt },
        })
        finalInnings = completedInnings

        const inningsCompletedPayload = {
          matchId: input.matchId,
          inningsId: input.inningsId,
          inningsNumber: completedInnings.inningsNumber,
          runs: completedInnings.runs,
          wickets: completedInnings.wickets,
          legalBalls: completedInnings.legalBalls,
          overs: formatOvers(completedInnings.legalBalls),
          target: completedInnings.target,
        }
        await tx.matchEvent.create({
          data: {
            matchId: input.matchId,
            inningsId: input.inningsId,
            ballId: ball.id,
            actorUserId: input.actorUserId,
            seq: nextEventSeq++,
            type: 'INNINGS_COMPLETED',
            source: input.source,
            payload: inningsCompletedPayload,
          },
        })
        await tx.outboxEvent.create({
          data: {
            topic: 'match-events',
            type: 'match.innings.completed',
            aggregateType: 'match',
            aggregateId: input.matchId,
            payload: inningsCompletedPayload,
          },
        })

        if (completedInnings.inningsNumber === 1) {
          const nextInnings = await tx.innings.create({
            data: {
              matchId: input.matchId,
              battingTeamId: completedInnings.bowlingTeamId,
              bowlingTeamId: completedInnings.battingTeamId,
              inningsNumber: 2,
              label: '2nd innings',
              status: 'IN_PROGRESS',
              target: completedInnings.runs + 1,
              startedAt: completedAt,
              revision: 0,
              lastBallSeq: 0,
            },
          })
          finalMatch = await tx.match.update({
            where: { id: input.matchId },
            data: {
              currentInningsNumber: 2,
              revision: { increment: 1 },
            },
          })

          const inningsStartedPayload = {
            matchId: input.matchId,
            inningsId: nextInnings.id,
            inningsNumber: 2,
            target: nextInnings.target,
          }
          await tx.matchEvent.create({
            data: {
              matchId: input.matchId,
              inningsId: nextInnings.id,
              actorUserId: input.actorUserId,
              seq: nextEventSeq++,
              type: 'INNINGS_STARTED',
              source: input.source,
              payload: inningsStartedPayload,
            },
          })
          await tx.outboxEvent.create({
            data: {
              topic: 'match-events',
              type: 'match.innings.started',
              aggregateType: 'match',
              aggregateId: input.matchId,
              payload: inningsStartedPayload,
            },
          })

          completion = {
            inningsCompleted: true,
            matchCompleted: false,
            inningsNumber: 1,
            completedInningsId: completedInnings.id,
            nextInningsId: nextInnings.id,
            nextInningsNumber: 2,
            target: nextInnings.target,
          }
        } else {
          const firstInningsRuns = (completedInnings.target ?? completedInnings.runs + 1) - 1
          const result = resolveMatchResult({
            firstInningsRuns,
            secondInningsRuns: completedInnings.runs,
            secondInningsWickets: completedInnings.wickets,
            secondBattingTeamId: completedInnings.battingTeamId,
            secondBowlingTeamId: completedInnings.bowlingTeamId,
          })
          const winnerTeam = result.winnerTeamId
            ? await tx.team.findUnique({
                where: { id: result.winnerTeamId },
                select: { name: true },
              })
            : null
          const resultSummary = buildResultSummary({
            result,
            winnerTeamName: winnerTeam?.name ?? null,
            marginType: result.marginType,
            margin: result.margin,
          })

          finalMatch = await tx.match.update({
            where: { id: input.matchId },
            data: {
              status: 'COMPLETED',
              endedAt: completedAt,
              winnerTeamId: result.winnerTeamId,
              resultSummary,
              currentInningsNumber: 2,
              revision: { increment: 1 },
            },
          })

          const matchCompletedPayload = {
            matchId: input.matchId,
            inningsId: input.inningsId,
            winnerTeamId: result.winnerTeamId,
            resultSummary,
            score: {
              runs: completedInnings.runs,
              wickets: completedInnings.wickets,
              overs: formatOvers(completedInnings.legalBalls),
            },
          }
          await tx.matchEvent.create({
            data: {
              matchId: input.matchId,
              inningsId: input.inningsId,
              ballId: ball.id,
              actorUserId: input.actorUserId,
              seq: nextEventSeq++,
              type: 'MATCH_COMPLETED',
              source: input.source,
              payload: matchCompletedPayload,
            },
          })
          await tx.outboxEvent.create({
            data: {
              topic: 'match-events',
              type: 'match.completed',
              aggregateType: 'match',
              aggregateId: input.matchId,
              payload: matchCompletedPayload,
            },
          })

          completion = {
            inningsCompleted: true,
            matchCompleted: true,
            inningsNumber: 2,
            completedInningsId: completedInnings.id,
            winnerTeamId: result.winnerTeamId,
            resultSummary,
          }
        }
      }

      // An innings can end mid-over (all out or target reached). Score that
      // final over too; the unique OverScore row makes this a no-op if the
      // sixth legal ball already scored it.
      let finalPredictionScore = predictionScore
      if (completion?.inningsCompleted) {
        const completionScore = await scoreOverInTransaction(tx, {
          matchId: input.matchId,
          inningsId: input.inningsId,
          inningsNumber: finalInnings.inningsNumber,
          overNumber,
        })
        if (!completionScore.idempotent) finalPredictionScore = completionScore
      }

      let commentary = null
      if (input.commentary) {
        const lastCommentary = await tx.commentary.findFirst({
          where: { matchId: input.matchId },
          orderBy: { seq: 'desc' },
          select: { seq: true },
        })
        commentary = await tx.commentary.create({
          data: {
            matchId: input.matchId,
            inningsId: input.inningsId,
            sourceBallId: ball.id,
            seq: (lastCommentary?.seq ?? 0) + 1,
            overNumber,
            ballNumber,
            text: input.commentary.text,
            source: input.commentary.source,
            aiStatus: input.commentary.aiStatus,
            aiModel: input.commentary.aiModel,
            generatedAt: input.commentary.aiStatus === 'COMPLETED' ? new Date() : null,
            publishedAt: input.commentary.aiStatus === 'PENDING' ? null : new Date(),
          },
        })
      }

      return {
        idempotent: false,
        ball,
        wicket,
        innings: finalInnings,
        match: finalMatch,
        snapshot,
        matchEvent,
        outboxEvent,
        commentary,
        completion,
        lockedPredictions,
        predictionScore: finalPredictionScore,
      }
    },
    { maxWait: 5000, timeout: 15000 },
  )

  if (!result.idempotent) {
    void aiQueue.enqueueCommentary({
      matchId: result.ball.matchId,
      inningsId: result.ball.inningsId,
      ballId: result.ball.id,
      seq: result.ball.seq,
    }).catch((error) => {
      // Ball persistence and live delivery are already complete. Queue failure
      // leaves the PENDING row retryable and never delays scoring.
      logger.warn('ai commentary queue enqueue failed', {
        matchId: result.ball.matchId,
        ballId: result.ball.id,
        seq: result.ball.seq,
        errorName: error?.name ?? 'Error',
      })
    })

    if (result.completion?.inningsCompleted) {
      void aiQueue.enqueueInningsSummary({
        matchId: result.match.id,
        inningsId: result.completion.completedInningsId,
        inningsNumber: result.completion.inningsNumber,
      }).catch((error) => {
        logger.warn('ai innings summary queue enqueue failed', {
          matchId: result.match.id,
          inningsId: result.completion.completedInningsId,
          errorName: error?.name ?? 'Error',
        })
      })
    }

    if (result.ball.isWicket) {
      void pushQueue.enqueueEvent({
        matchId: result.ball.matchId,
        eventType: 'wicket',
        seq: result.ball.seq,
        batterName: result.wicket?.batterName ?? result.ball.batterName,
      }).catch((error) => {
        logger.warn('push notification queue enqueue failed', {
          matchId: result.ball.matchId,
          eventType: 'wicket',
          errorName: error?.name ?? 'Error',
        })
      })
    }

    if (result.completion?.inningsCompleted) {
      const eventType = result.completion.matchCompleted ? 'match_result' : 'innings_completed'
      void pushQueue.enqueueEvent({
        matchId: result.match.id,
        eventType,
        seq: result.ball.seq,
      }).catch((error) => {
        logger.warn('push notification queue enqueue failed', {
          matchId: result.match.id,
          eventType,
          errorName: error?.name ?? 'Error',
        })
      })
    }
  }

  return result
}
