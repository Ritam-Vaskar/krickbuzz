import { Prisma } from '@prisma/client'
import { prisma } from '../lib/prisma.js'
import { ApiError } from '../utils/ApiError.js'

export const PREDICTION_BUCKETS = Object.freeze(['0-5', '6-10', '11+'])

export const PREDICTION_POINTS = Object.freeze({
  EXACT: 10,
  ADJACENT: 3,
  INCORRECT: 0,
})

const TRANSACTION_OPTIONS = { maxWait: 5000, timeout: 15000 }

export function bucketForRuns(runs) {
  const total = Number(runs)
  if (!Number.isFinite(total) || total < 0) return null
  if (total <= 5) return '0-5'
  if (total <= 10) return '6-10'
  return '11+'
}

export function pointsForBuckets(predictedBucket, actualBucket) {
  const predictedIndex = PREDICTION_BUCKETS.indexOf(predictedBucket)
  const actualIndex = PREDICTION_BUCKETS.indexOf(actualBucket)
  if (predictedIndex === -1 || actualIndex === -1) return PREDICTION_POINTS.INCORRECT
  if (predictedIndex === actualIndex) return PREDICTION_POINTS.EXACT
  if (Math.abs(predictedIndex - actualIndex) === 1) return PREDICTION_POINTS.ADJACENT
  return PREDICTION_POINTS.INCORRECT
}

export function adjacentBuckets(bucket) {
  const index = PREDICTION_BUCKETS.indexOf(bucket)
  if (index === -1) return []
  return PREDICTION_BUCKETS.filter((_, candidateIndex) => Math.abs(candidateIndex - index) === 1)
}

function serializePrediction(prediction, inningsNumber = null) {
  return {
    id: prediction.id,
    userId: prediction.userId,
    matchId: prediction.matchId,
    inningsId: prediction.inningsId,
    innings: prediction.innings?.inningsNumber ?? inningsNumber,
    inningsNumber: prediction.innings?.inningsNumber ?? inningsNumber,
    over: prediction.overNumber,
    overNumber: prediction.overNumber,
    bucket: prediction.optionId,
    optionId: prediction.optionId,
    optionLabel: prediction.optionLabel ?? null,
    question: prediction.question,
    status: prediction.status,
    pointsAwarded: prediction.pointsAwarded ?? null,
    settledAt: prediction.settledAt ?? null,
    createdAt: prediction.createdAt,
    updatedAt: prediction.updatedAt,
  }
}

function isUniqueConstraintError(error) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
}

async function lockMatchRow(tx, matchId) {
  const rows = await tx.$queryRaw`
    SELECT
      "id",
      "status",
      "source",
      "overs_per_innings" AS "oversPerInnings"
    FROM "matches"
    WHERE "id" = ${matchId}
    FOR UPDATE
  `
  return rows[0] ?? null
}

// Creates a prediction inside a transaction that locks the match row. The ball
// recording transaction takes the same lock, so a first delivery and a
// prediction for the same over can never both commit.
export async function createPrediction({ matchId, userId, innings, over, bucket }) {
  return prisma.$transaction(async (tx) => {
    const match = await lockMatchRow(tx, matchId)
    if (!match) {
      throw new ApiError('Match not found.', { status: 404, code: 'MATCH_NOT_FOUND' })
    }
    if (match.source === 'HISTORICAL') {
      throw new ApiError('Historical match records are read-only.', {
        status: 409,
        code: 'HISTORICAL_MATCH_READ_ONLY',
      })
    }
    if (match.status === 'COMPLETED') {
      throw new ApiError('Predictions are closed for this match.', {
        status: 409,
        code: 'MATCH_COMPLETED',
      })
    }
    if (!Number.isInteger(over) || over < 0 || over >= match.oversPerInnings) {
      throw new ApiError(`over must be between 0 and ${match.oversPerInnings - 1}.`, {
        status: 400,
        code: 'VALIDATION_ERROR',
      })
    }

    const inningsRow = await tx.innings.findUnique({
      where: { matchId_inningsNumber: { matchId, inningsNumber: innings } },
      select: { id: true, inningsNumber: true, status: true, legalBalls: true },
    })
    if (!inningsRow) {
      throw new ApiError('Innings not found for this match.', { status: 404, code: 'INNINGS_NOT_FOUND' })
    }
    if (inningsRow.status !== 'IN_PROGRESS') {
      throw new ApiError('Predictions are closed for this innings.', {
        status: 409,
        code: 'INNINGS_COMPLETED',
      })
    }

    const firstDelivery = await tx.ball.findFirst({
      where: { inningsId: inningsRow.id, overNumber: over },
      select: { id: true },
    })
    if (firstDelivery || inningsRow.legalBalls > over * 6) {
      throw new ApiError('This over has already started. Predictions are locked.', {
        status: 409,
        code: 'OVER_LOCKED',
      })
    }

    const existing = await tx.prediction.findUnique({
      where: {
        userId_inningsId_overNumber: {
          userId,
          inningsId: inningsRow.id,
          overNumber: over,
        },
      },
      select: { id: true },
    })
    if (existing) {
      throw new ApiError('You have already predicted this over.', {
        status: 409,
        code: 'PREDICTION_EXISTS',
      })
    }

    try {
      const prediction = await tx.prediction.create({
        data: {
          userId,
          matchId,
          inningsId: inningsRow.id,
          overNumber: over,
          question: `How many runs will be scored in over ${over}?`,
          optionId: bucket,
          optionLabel: bucket,
          status: 'OPEN',
        },
        include: { innings: { select: { inningsNumber: true } } },
      })
      return { prediction: serializePrediction(prediction, inningsRow.inningsNumber) }
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ApiError('You have already predicted this over.', {
          status: 409,
          code: 'PREDICTION_EXISTS',
        })
      }
      throw error
    }
  }, TRANSACTION_OPTIONS)
}

// Marks open predictions as LOCKED once the first delivery of an over exists.
// Must run inside the ball recording transaction.
export async function lockPredictionsForOver(tx, { matchId, inningsId, overNumber }) {
  const result = await tx.prediction.updateMany({
    where: { matchId, inningsId, overNumber, status: 'OPEN' },
    data: { status: 'LOCKED' },
  })
  return result.count
}

// Scores one over from its stored deliveries. Must run inside a transaction
// that holds the match row lock. The unique OverScore row makes repeated or
// concurrent scoring jobs a no-op.
export async function scoreOverInTransaction(tx, { matchId, inningsId, inningsNumber = null, overNumber }) {
  const aggregate = await tx.ball.aggregate({
    where: { matchId, inningsId, overNumber },
    _sum: { totalRuns: true },
    _count: { _all: true },
  })
  if (aggregate._count._all === 0) {
    throw new ApiError('This over has no deliveries to score.', {
      status: 409,
      code: 'OVER_NOT_STARTED',
    })
  }

  const totalRuns = aggregate._sum.totalRuns ?? 0
  const bucket = bucketForRuns(totalRuns)

  const existingScore = await tx.overScore.findUnique({
    where: { inningsId_overNumber: { inningsId, overNumber } },
  })
  if (existingScore) {
    return {
      idempotent: true,
      score: existingScore,
      predictions: [],
      predictionsScored: 0,
      breakdown: { exact: 0, adjacent: 0, incorrect: 0 },
    }
  }

  const score = await tx.overScore.create({
    data: { matchId, inningsId, overNumber, totalRuns, bucket },
  })

  const settledAt = new Date()
  const adjacent = adjacentBuckets(bucket)
  const exact = await tx.prediction.updateMany({
    where: { matchId, inningsId, overNumber, optionId: bucket },
    data: { status: 'WON', pointsAwarded: PREDICTION_POINTS.EXACT, settledAt },
  })
  const adjacentResult =
    adjacent.length > 0
      ? await tx.prediction.updateMany({
          where: { matchId, inningsId, overNumber, optionId: { in: adjacent } },
          data: { status: 'WON', pointsAwarded: PREDICTION_POINTS.ADJACENT, settledAt },
        })
      : { count: 0 }
  const incorrect = await tx.prediction.updateMany({
    where: {
      matchId,
      inningsId,
      overNumber,
      optionId: { notIn: [bucket, ...adjacent] },
    },
    data: { status: 'LOST', pointsAwarded: PREDICTION_POINTS.INCORRECT, settledAt },
  })

  const predictions = await tx.prediction.findMany({
    where: { matchId, inningsId, overNumber },
    include: { innings: { select: { inningsNumber: true } } },
    orderBy: { createdAt: 'asc' },
  })

  return {
    idempotent: false,
    score,
    predictions: predictions.map((prediction) =>
      serializePrediction(prediction, prediction.innings?.inningsNumber ?? inningsNumber),
    ),
    predictionsScored: exact.count + adjacentResult.count + incorrect.count,
    breakdown: {
      exact: exact.count,
      adjacent: adjacentResult.count,
      incorrect: incorrect.count,
    },
  }
}

async function buildScoreResponse({ matchId, inningsRow, overNumber, result }) {
  return {
    matchId,
    innings: inningsRow.inningsNumber,
    inningsId: inningsRow.id,
    over: overNumber,
    overNumber,
    totalRuns: result.score.totalRuns,
    bucket: result.score.bucket,
    idempotent: result.idempotent,
    scoredAt: result.score.scoredAt,
    predictionsScored: result.predictionsScored,
    breakdown: result.breakdown,
    predictions: result.predictions,
  }
}

async function findExistingScoreResponse({ matchId, innings, over }) {
  const inningsRow = await prisma.innings.findUnique({
    where: { matchId_inningsNumber: { matchId, inningsNumber: innings } },
    select: { id: true, inningsNumber: true },
  })
  if (!inningsRow) return null

  const score = await prisma.overScore.findUnique({
    where: { inningsId_overNumber: { inningsId: inningsRow.id, overNumber: over } },
  })
  if (!score) return null

  return {
    matchId,
    innings: inningsRow.inningsNumber,
    inningsId: inningsRow.id,
    over,
    overNumber: over,
    totalRuns: score.totalRuns,
    bucket: score.bucket,
    idempotent: true,
    scoredAt: score.scoredAt,
    predictionsScored: 0,
    breakdown: { exact: 0, adjacent: 0, incorrect: 0 },
    predictions: [],
  }
}

// Admin / scoring-job entry point. Locks the match row so scoring is serialized
// with deliveries and other scoring jobs for the same match.
export async function scoreOver({ matchId, innings, over }) {
  try {
    return await prisma.$transaction(async (tx) => {
      const match = await lockMatchRow(tx, matchId)
      if (!match) {
        throw new ApiError('Match not found.', { status: 404, code: 'MATCH_NOT_FOUND' })
      }
      if (!Number.isInteger(over) || over < 0 || over >= match.oversPerInnings) {
        throw new ApiError(`over must be between 0 and ${match.oversPerInnings - 1}.`, {
          status: 400,
          code: 'VALIDATION_ERROR',
        })
      }

      const inningsRow = await tx.innings.findUnique({
        where: { matchId_inningsNumber: { matchId, inningsNumber: innings } },
        select: { id: true, inningsNumber: true },
      })
      if (!inningsRow) {
        throw new ApiError('Innings not found for this match.', { status: 404, code: 'INNINGS_NOT_FOUND' })
      }

      const result = await scoreOverInTransaction(tx, {
        matchId,
        inningsId: inningsRow.id,
        inningsNumber: inningsRow.inningsNumber,
        overNumber: over,
      })

      return buildScoreResponse({ matchId, inningsRow, overNumber: over, result })
    }, TRANSACTION_OPTIONS)
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const existing = await findExistingScoreResponse({ matchId, innings, over })
      if (existing) return existing
    }
    throw error
  }
}

// Leaderboard is always derived from persisted Prediction.pointsAwarded rows,
// so it stays consistent even when scoring jobs are retried or run late.
export async function recalculateLeaderboard(matchId) {
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } })
  if (!match) {
    throw new ApiError('Match not found.', { status: 404, code: 'MATCH_NOT_FOUND' })
  }

  const grouped = await prisma.prediction.groupBy({
    by: ['userId'],
    where: { matchId, pointsAwarded: { not: null } },
    _sum: { pointsAwarded: true },
  })

  const userIds = grouped.map((row) => row.userId)
  const users =
    userIds.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true },
        })
      : []
  const nameById = new Map(users.map((user) => [user.id, user.name]))

  const leaderboard = grouped
    .map((row) => ({
      userId: row.userId,
      name: nameById.get(row.userId) ?? 'Fan',
      points: row._sum.pointsAwarded ?? 0,
    }))
    .sort(
      (left, right) =>
        right.points - left.points ||
        left.name.localeCompare(right.name) ||
        left.userId.localeCompare(right.userId),
    )
    .map((row, index) => ({ rank: index + 1, ...row }))

  return { matchId, leaderboard }
}
