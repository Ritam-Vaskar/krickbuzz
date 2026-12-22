import { env } from '../config/env.js'
import { matchRoom, realtimeEnvelopeSchema } from './protocol.js'

export const BALL_FRAME_TYPE = 'ball'

const MATCH_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
const BALL_FIELD_MAX_LENGTH = 240

export const REALTIME_BALL_SELECT = Object.freeze({
  id: true,
  matchId: true,
  inningsId: true,
  seq: true,
  overNumber: true,
  ballNumber: true,
  batterName: true,
  bowlerName: true,
  nonStrikerName: true,
  runsOffBat: true,
  extras: true,
  extraType: true,
  totalRuns: true,
  isWicket: true,
  legalDelivery: true,
  source: true,
  deliveredAt: true,
  createdAt: true,
  innings: { select: { inningsNumber: true } },
  wicket: {
    select: {
      batterName: true,
      bowlerName: true,
      dismissalType: true,
      fielderName: true,
      dismissedBatterRuns: true,
      dismissedBatterBalls: true,
      description: true,
    },
  },
})

function toSafeInt(value) {
  if (value === null || value === undefined || value === '') return null
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return null
  return Math.trunc(number)
}

function toNonNegativeInt(value) {
  const number = toSafeInt(value)
  return number !== null && number >= 0 ? number : null
}

function pickNonNegativeInt(...values) {
  for (const value of values) {
    const parsed = toNonNegativeInt(value)
    if (parsed !== null) return parsed
  }
  return null
}

function pickNullableInt(...values) {
  for (const value of values) {
    if (value === null || value === undefined) continue
    const parsed = toSafeInt(value)
    if (parsed !== null) return parsed
  }
  return null
}

function pickBoolean(fallback, ...values) {
  for (const value of values) {
    if (typeof value === 'boolean') return value
  }
  return fallback
}

function pickString(maxLength = BALL_FIELD_MAX_LENGTH, ...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) return value.slice(0, maxLength)
  }
  return null
}

function pickIsoTimestamp(...values) {
  for (const value of values) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString()
    if (typeof value === 'string' && value.length > 0) {
      const date = new Date(value)
      if (!Number.isNaN(date.getTime())) return date.toISOString()
    }
  }
  return null
}

function pickWicketDetails(...values) {
  for (const value of values) {
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  }
  return null
}

// Accepts any of:
//   - a flat canonical ball frame { type: 'ball', matchId, seq, ... }
//   - a simulator/realtime payload { kind: 'ball', matchId, seq, ball: {...}, ... }
//   - a Prisma Ball row (with `innings` and optional `wicket` relations)
// and produces the single flat wire frame that clients receive.
export function toBallFrame(input, { matchId: matchIdOverride, replayed = false } = {}) {
  if (!input || typeof input !== 'object') return null

  const outer = input
  const source = outer.ball && typeof outer.ball === 'object' ? outer.ball : outer

  const matchId = pickString(64, matchIdOverride, outer.matchId, source.matchId)
  if (!matchId || !MATCH_ID_PATTERN.test(matchId)) return null

  const seq = pickNonNegativeInt(outer.seq, source.seq)
  const overNumber = pickNonNegativeInt(outer.overNumber, source.overNumber)
  const ballNumber = pickNonNegativeInt(outer.ballNumber, source.ballNumber)
  if (seq === null || overNumber === null || ballNumber === null) return null

  const runsOffBat = pickNonNegativeInt(outer.runsOffBat, source.runsOffBat)
  const extras = pickNonNegativeInt(outer.extras, source.extras)
  const totalRuns = pickNonNegativeInt(
    outer.totalRuns,
    outer.runs,
    source.totalRuns,
    source.runs,
    runsOffBat !== null || extras !== null ? (runsOffBat ?? 0) + (extras ?? 0) : null,
  )
  if (totalRuns === null) return null

  const extraType = pickString(24, outer.extraType, source.extraType)
  const isLegal = pickBoolean(
    !(extraType === 'WIDE' || extraType === 'NO_BALL'),
    outer.isLegal,
    source.isLegal,
    source.legalDelivery,
  )
  const isWicket = pickBoolean(false, outer.isWicket, source.isWicket)

  const innings = pickNullableInt(
    outer.inningsNumber,
    typeof outer.innings === 'number' ? outer.innings : null,
    outer.innings?.inningsNumber,
    source.inningsNumber,
    typeof source.innings === 'number' ? source.innings : null,
    source.innings?.inningsNumber,
  )

  const frame = {
    type: BALL_FRAME_TYPE,
    matchId,
    seq,
    innings,
    overNumber,
    ballNumber,
    totalRuns,
    isLegal,
    isWicket,
  }

  if (replayed || outer.replayed === true) frame.replayed = true

  const inningsId = pickString(64, outer.inningsId, source.inningsId)
  if (inningsId) frame.inningsId = inningsId

  const ballId = pickString(64, outer.ballId, source.ballId, source.id)
  if (ballId) frame.ballId = ballId

  if (runsOffBat !== null) frame.runsOffBat = runsOffBat
  if (extras !== null) frame.extras = extras
  if (extraType) frame.extraType = extraType

  const batter = pickString(80, outer.batter, outer.batterName, source.batter, source.batterName)
  if (batter) frame.batter = batter
  const bowler = pickString(80, outer.bowler, outer.bowlerName, source.bowler, source.bowlerName)
  if (bowler) frame.bowler = bowler
  const nonStriker = pickString(
    80,
    outer.nonStriker,
    outer.nonStrikerName,
    source.nonStriker,
    source.nonStrikerName,
  )
  if (nonStriker) frame.nonStriker = nonStriker

  const wicketDetails = pickWicketDetails(
    outer.wicketDetails,
    outer.wicket,
    typeof source.wicket === 'object' ? source.wicket : null,
  )
  if (wicketDetails) frame.wicketDetails = wicketDetails

  const deliveredAt = pickIsoTimestamp(outer.deliveredAt, source.deliveredAt)
  if (deliveredAt) frame.deliveredAt = deliveredAt
  const createdAt = pickIsoTimestamp(outer.createdAt, source.createdAt)
  if (createdAt) frame.createdAt = createdAt

  const eventSource = pickString(32, outer.source, source.source)
  if (eventSource) frame.source = eventSource

  return frame
}

export function serializeBallRowForRealtime(row, { replayed = false } = {}) {
  if (!row || typeof row !== 'object') return null
  return toBallFrame(
    {
      matchId: row.matchId,
      seq: row.seq,
      inningsNumber: row.innings?.inningsNumber ?? row.inningsNumber ?? null,
      inningsId: row.inningsId,
      overNumber: row.overNumber,
      ballNumber: row.ballNumber,
      totalRuns: row.totalRuns,
      isLegal: row.legalDelivery ?? row.isLegal,
      isWicket: row.isWicket,
      runsOffBat: row.runsOffBat,
      extras: row.extras,
      extraType: row.extraType,
      batter: row.batterName ?? row.batter,
      bowler: row.bowlerName ?? row.bowler,
      nonStriker: row.nonStrikerName ?? row.nonStriker,
      wicketDetails: row.wicket && typeof row.wicket === 'object' ? row.wicket : row.wicketDetails,
      deliveredAt: row.deliveredAt,
      createdAt: row.createdAt,
      ballId: row.id ?? row.ballId,
      source: row.source,
    },
    { replayed },
  )
}

// PostgreSQL remains the source of truth for history. This loader pages through
// every Ball with seq > since in ascending order so large catch-ups stay bounded.
export function createBallHistoryLoader({
  prisma,
  pageSize = env.ws.replayPageSize,
} = {}) {
  if (!prisma) throw new TypeError('createBallHistoryLoader requires a Prisma client.')

  async function loadBallsSince(matchId, since = 0) {
    const frames = []
    const seen = new Set()
    let cursor = Number.isInteger(since) && since >= 0 ? since : 0

    while (true) {
      const rows = await prisma.ball.findMany({
        where: { matchId, seq: { gt: cursor } },
        orderBy: { seq: 'asc' },
        take: pageSize,
        select: REALTIME_BALL_SELECT,
      })
      if (!Array.isArray(rows) || rows.length === 0) break

      for (const row of rows) {
        const frame = serializeBallRowForRealtime(row)
        if (!frame || seen.has(frame.seq)) continue
        seen.add(frame.seq)
        frames.push(frame)
      }

      const lastSeq = rows[rows.length - 1]?.seq
      if (!Number.isInteger(lastSeq) || lastSeq <= cursor) break
      cursor = lastSeq
      if (rows.length < pageSize) break
    }

    return frames.sort((left, right) => left.seq - right.seq)
  }

  return loadBallsSince
}

// Shared normalized ball publisher used by producers (simulator/scorer). It
// writes to the single Redis realtime channel; the bridge on every API instance
// fans out to that instance's hub. Kafka, when introduced, feeds this same
// Redis channel rather than creating a parallel WebSocket path.
export function createBallEventPublisher({
  redis,
  channel = env.ws.realtimeChannel,
  now = () => Date.now(),
} = {}) {
  if (!redis) throw new TypeError('createBallEventPublisher requires a Redis client.')

  async function publishBall({ matchId, ball, frame, source = null, publishedAt } = {}) {
    const normalized = frame
      ? toBallFrame({ ...frame, matchId: frame.matchId ?? matchId })
      : toBallFrame(ball, { matchId })
    if (!normalized) throw new TypeError('publishBall requires a valid ball payload.')

    const envelope = realtimeEnvelopeSchema.parse({
      room: matchRoom(normalized.matchId),
      frame: normalized,
      publishedAt: typeof publishedAt === 'number' ? publishedAt : now(),
      ...(source ? { source } : {}),
    })

    const receivers = await redis.publish(channel, JSON.stringify(envelope))
    return { frame: normalized, envelope, receivers }
  }

  return { publishBall, channel }
}

export function publishBallEvent(redis, params = {}) {
  return createBallEventPublisher({ redis }).publishBall(params)
}
