import { prisma } from '../lib/prisma.js'
import { ApiError } from '../utils/ApiError.js'

const BYE_TYPES = new Set(['BYE', 'LEG_BYE', 'PENALTY'])
const BOWLER_WICKET_EXCLUSIONS = new Set([
  'RUN_OUT',
  'RETIRED_HURT',
  'OBSTRUCTING_THE_FIELD',
  'TIMED_OUT',
])

const TEAM_SELECT = {
  id: true,
  name: true,
  shortName: true,
  code: true,
  logoUrl: true,
  homeVenue: true,
}

const WICKET_SELECT = {
  batterName: true,
  bowlerName: true,
  dismissalType: true,
  fielderName: true,
  dismissedBatterRuns: true,
  dismissedBatterBalls: true,
  description: true,
}

const BALL_SELECT = {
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
  deliveredAt: true,
  createdAt: true,
  innings: { select: { inningsNumber: true } },
  wicket: { select: WICKET_SELECT },
}

const BALL_WITH_COMMENTARY_SELECT = {
  ...BALL_SELECT,
  commentary: {
    select: {
      text: true,
      source: true,
      aiStatus: true,
      aiModel: true,
      generatedAt: true,
    },
    take: 1,
  },
}

function toFiniteNumber(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) ? number : fallback
}

function roundToTwo(value) {
  if (!Number.isFinite(value)) return 0
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function safeInt(value, fallback = 0) {
  const number = toFiniteNumber(value, fallback)
  return Number.isFinite(number) ? Math.trunc(number) : fallback
}

export function formatOvers(legalBalls) {
  const balls = Math.max(0, safeInt(legalBalls))
  return `${Math.floor(balls / 6)}.${balls % 6}`
}

export function calculateRunRate(runs, legalBalls) {
  const safeRuns = toFiniteNumber(runs)
  const balls = toFiniteNumber(legalBalls)
  if (balls <= 0) return 0
  return roundToTwo((safeRuns * 6) / balls)
}

export function calculateRequiredRunRate({ target, runs, legalBalls, oversPerInnings }) {
  if (target === null || target === undefined) return null
  const totalBalls = toFiniteNumber(oversPerInnings) * 6
  const ballsRemaining = Math.max(0, totalBalls - toFiniteNumber(legalBalls))
  if (ballsRemaining <= 0) return null
  const runsNeeded = toFiniteNumber(target) - toFiniteNumber(runs)
  if (runsNeeded <= 0) return 0
  return roundToTwo((runsNeeded * 6) / ballsRemaining)
}

function emptyExtras() {
  return { total: 0, byes: 0, legByes: 0, wides: 0, noBalls: 0, penalty: 0 }
}

function extrasFromFields(source) {
  return {
    total: toFiniteNumber(source.extrasTotal),
    byes: toFiniteNumber(source.extrasByes),
    legByes: toFiniteNumber(source.extrasLegByes),
    wides: toFiniteNumber(source.extrasWides),
    noBalls: toFiniteNumber(source.extrasNoBalls),
    penalty: toFiniteNumber(source.extrasPenalty),
  }
}

function serializeTeam(team) {
  if (!team) return null
  return {
    id: team.id,
    name: team.name,
    shortName: team.shortName,
    code: team.code,
    logoUrl: team.logoUrl ?? null,
    homeVenue: team.homeVenue ?? null,
  }
}

function serializeMatch(match) {
  return {
    id: match.id,
    slug: match.slug ?? null,
    externalId: match.externalId ?? null,
    title: match.title,
    league: match.league ?? null,
    stage: match.stage ?? null,
    format: match.format,
    status: match.status,
    source: match.source,
    venue: match.venue ?? null,
    startAt: match.startAt,
    endedAt: match.endedAt ?? null,
    oversPerInnings: match.oversPerInnings,
    tossWinnerTeamId: match.tossWinnerTeamId ?? null,
    tossDecision: match.tossDecision ?? null,
    tossText: match.tossText ?? null,
    currentInningsNumber: match.currentInningsNumber ?? null,
    winnerTeamId: match.winnerTeamId ?? null,
    resultSummary: match.resultSummary ?? null,
    revision: match.revision,
    lastBallSeq: match.lastBallSeq,
    createdAt: match.createdAt,
    updatedAt: match.updatedAt,
    homeTeam: serializeTeam(match.homeTeam),
    awayTeam: serializeTeam(match.awayTeam),
    tossWinnerTeam: serializeTeam(match.tossWinnerTeam),
    winnerTeam: serializeTeam(match.winnerTeam),
  }
}

function serializeWicket(wicket) {
  if (!wicket) return null
  return {
    batter: wicket.batterName,
    batterName: wicket.batterName,
    bowler: wicket.bowlerName,
    bowlerName: wicket.bowlerName,
    dismissalType: wicket.dismissalType,
    fielderName: wicket.fielderName ?? null,
    dismissedBatterRuns: wicket.dismissedBatterRuns ?? null,
    dismissedBatterBalls: wicket.dismissedBatterBalls ?? null,
    description: wicket.description ?? null,
  }
}

export function serializeBall(ball) {
  const inningsNumber = ball.innings?.inningsNumber ?? null
  return {
    id: ball.id,
    matchId: ball.matchId,
    inningsId: ball.inningsId,
    seq: ball.seq,
    innings: inningsNumber,
    inningsNumber,
    overNumber: ball.overNumber,
    ballNumber: ball.ballNumber,
    batter: ball.batterName,
    batterName: ball.batterName,
    nonStriker: ball.nonStrikerName ?? null,
    bowler: ball.bowlerName,
    bowlerName: ball.bowlerName,
    runs: ball.totalRuns,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extraType: ball.extraType ?? null,
    totalRuns: ball.totalRuns,
    isLegal: ball.legalDelivery,
    isWicket: ball.isWicket,
    wicket: ball.isWicket,
    wicketDetails: serializeWicket(ball.wicket),
    commentary: ball.commentary?.[0] ?? null,
    deliveredAt: ball.deliveredAt,
    createdAt: ball.createdAt,
  }
}

export function serializeSnapshot(snapshot) {
  if (!snapshot) return null
  const runs = safeInt(snapshot.runs)
  const legalBalls = safeInt(snapshot.legalBalls)
  return {
    id: snapshot.id,
    revision: snapshot.revision,
    lastBallSeq: snapshot.lastBallSeq,
    lastBallId: snapshot.lastBallId ?? null,
    runs,
    wickets: safeInt(snapshot.wickets),
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    extrasTotal: safeInt(snapshot.extrasTotal),
    extras: extrasFromFields(snapshot),
    target: snapshot.target ?? null,
    requiredRunRate:
      snapshot.requiredRunRate === null || snapshot.requiredRunRate === undefined
        ? null
        : toFiniteNumber(snapshot.requiredRunRate),
    state: snapshot.state ?? null,
    createdAt: snapshot.createdAt,
  }
}

function ensureBatter(batters, name) {
  if (!batters.has(name)) {
    batters.set(name, {
      name,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      out: false,
      dismissalType: null,
      dismissal: null,
    })
  }
  return batters.get(name)
}

function ensureBowler(bowlers, name) {
  if (!bowlers.has(name)) {
    bowlers.set(name, { name, balls: 0, runs: 0, wickets: 0, maidens: 0 })
  }
  return bowlers.get(name)
}

// Replays authoritative Ball rows (already sorted by seq) into innings totals,
// extras, batting and bowling cards. Never divides by a zero ball count.
export function calculateFromBalls(balls) {
  const totals = {
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: emptyExtras(),
  }
  const batters = new Map()
  const bowlers = new Map()
  const overTracker = new Map()
  const fallOfWickets = []

  const ordered = [...balls].sort((a, b) => a.seq - b.seq)

  for (const ball of ordered) {
    const runsOffBat = safeInt(ball.runsOffBat)
    const extras = safeInt(ball.extras)
    const totalRuns = ball.totalRuns === null || ball.totalRuns === undefined ? runsOffBat + extras : safeInt(ball.totalRuns)
    const extraType = ball.extraType ?? null
    const isLegal = typeof ball.legalDelivery === 'boolean' ? ball.legalDelivery : !(extraType === 'WIDE' || extraType === 'NO_BALL')
    const isWicket = ball.isWicket === true

    totals.runs += totalRuns
    totals.extras.total += extras
    if (extraType === 'BYE') totals.extras.byes += extras
    else if (extraType === 'LEG_BYE') totals.extras.legByes += extras
    else if (extraType === 'WIDE') totals.extras.wides += extras
    else if (extraType === 'NO_BALL') totals.extras.noBalls += extras
    else if (extraType === 'PENALTY') totals.extras.penalty += extras
    if (isLegal) totals.legalBalls += 1
    if (isWicket) totals.wickets += 1

    const batterName = ball.batterName || 'Unknown batter'
    const batter = ensureBatter(batters, batterName)
    batter.runs += runsOffBat
    if (isLegal || extraType === 'NO_BALL') batter.balls += 1
    if (runsOffBat === 4) batter.fours += 1
    if (runsOffBat === 6) batter.sixes += 1

    const bowlerName = ball.bowlerName || 'Unknown bowler'
    const bowler = ensureBowler(bowlers, bowlerName)
    if (isLegal) bowler.balls += 1
    const runsConceded = BYE_TYPES.has(extraType) ? Math.max(0, totalRuns - extras) : totalRuns
    bowler.runs += runsConceded
    if (isWicket && !BOWLER_WICKET_EXCLUSIONS.has(ball.wicket?.dismissalType)) {
      bowler.wickets += 1
    }

    const overKey = `${bowlerName}|${ball.overNumber}`
    if (!overTracker.has(overKey)) overTracker.set(overKey, { bowlerName, legalBalls: 0, runs: 0 })
    const over = overTracker.get(overKey)
    if (isLegal) over.legalBalls += 1
    over.runs += runsConceded

    if (isWicket) {
      const wicket = ball.wicket ?? null
      const dismissedName = wicket?.batterName || batterName
      const dismissed = ensureBatter(batters, dismissedName)
      dismissed.out = true
      dismissed.dismissalType = wicket?.dismissalType ?? 'OTHER'
      dismissed.dismissal = wicket?.description ?? null
      fallOfWickets.push({
        wicketNumber: totals.wickets,
        batter: dismissedName,
        dismissal: wicket?.description ?? null,
        dismissalType: wicket?.dismissalType ?? 'OTHER',
        fielderName: wicket?.fielderName ?? null,
        ballId: ball.id,
        seq: ball.seq,
        over: `${ball.overNumber}.${ball.ballNumber}`,
        score: `${totals.runs}/${totals.wickets}`,
        runs: totals.runs,
        wickets: totals.wickets,
      })
    }
  }

  for (const over of overTracker.values()) {
    if (over.legalBalls >= 6 && over.runs === 0) {
      const bowler = bowlers.get(over.bowlerName)
      if (bowler) bowler.maidens += 1
    }
  }

  const batting = [...batters.values()].map((batter) => ({
    ...batter,
    strikeRate: batter.balls > 0 ? roundToTwo((batter.runs * 100) / batter.balls) : 0,
  }))

  const bowling = [...bowlers.values()].map((bowler) => ({
    name: bowler.name,
    overs: formatOvers(bowler.balls),
    balls: bowler.balls,
    runs: bowler.runs,
    wickets: bowler.wickets,
    maidens: bowler.maidens,
    economy: bowler.balls > 0 ? roundToTwo((bowler.runs * 6) / bowler.balls) : 0,
  }))

  return {
    runs: totals.runs,
    wickets: totals.wickets,
    legalBalls: totals.legalBalls,
    extras: totals.extras,
    batting,
    bowling,
    fallOfWickets,
  }
}

function metricsFromSnapshot(snapshot) {
  return {
    runs: safeInt(snapshot.runs),
    wickets: safeInt(snapshot.wickets),
    legalBalls: safeInt(snapshot.legalBalls),
    extras: extrasFromFields(snapshot),
    target: snapshot.target ?? null,
    lastBallSeq: safeInt(snapshot.lastBallSeq),
    revision: safeInt(snapshot.revision),
  }
}

function metricsFromInnings(innings) {
  return {
    runs: safeInt(innings.runs),
    wickets: safeInt(innings.wickets),
    legalBalls: safeInt(innings.legalBalls),
    extras: extrasFromFields(innings),
    target: innings.target ?? null,
    lastBallSeq: safeInt(innings.lastBallSeq),
    revision: safeInt(innings.revision),
  }
}

function buildInningsCard(innings, { oversPerInnings }) {
  const balls = Array.isArray(innings.balls) ? innings.balls : []
  const snapshot = Array.isArray(innings.scoreSnapshots) ? innings.scoreSnapshots[0] ?? null : null
  const orderedBalls = [...balls].sort((a, b) => a.seq - b.seq)
  const maxBallSeq = orderedBalls.length > 0 ? orderedBalls[orderedBalls.length - 1].seq : null
  const computed = orderedBalls.length > 0 ? calculateFromBalls(orderedBalls) : null
  const snapshotAhead = snapshot !== null && (maxBallSeq === null || snapshot.lastBallSeq > maxBallSeq)

  let scoringSource = 'INNINGS'
  let metrics = metricsFromInnings(innings)
  let batting = []
  let bowling = []
  let fallOfWickets = []

  if (snapshotAhead) {
    scoringSource = 'SNAPSHOT'
    metrics = metricsFromSnapshot(snapshot)
    if (computed) {
      batting = computed.batting
      bowling = computed.bowling
      fallOfWickets = computed.fallOfWickets
    }
  } else if (computed) {
    scoringSource = 'BALLS'
    metrics = {
      runs: computed.runs,
      wickets: computed.wickets,
      legalBalls: computed.legalBalls,
      extras: computed.extras,
      target: innings.target ?? null,
      lastBallSeq: maxBallSeq,
      revision: innings.revision,
    }
    batting = computed.batting
    bowling = computed.bowling
    fallOfWickets = computed.fallOfWickets
  } else if (snapshot) {
    scoringSource = 'SNAPSHOT'
    metrics = metricsFromSnapshot(snapshot)
  }

  const oversPer = safeInt(oversPerInnings, 20)
  const runRate = calculateRunRate(metrics.runs, metrics.legalBalls)
  const target = metrics.target ?? null
  const runsNeeded = target === null ? null : Math.max(0, target - metrics.runs)
  const ballsRemaining = target === null ? null : Math.max(0, oversPer * 6 - metrics.legalBalls)
  const requiredRunRate =
    target === null
      ? null
      : calculateRequiredRunRate({
          target,
          runs: metrics.runs,
          legalBalls: metrics.legalBalls,
          oversPerInnings: oversPer,
        })

  const extras = metrics.extras
  const battingTeam = serializeTeam(innings.battingTeam)
  const bowlingTeam = serializeTeam(innings.bowlingTeam)
  const label = innings.label || (innings.inningsNumber === 1 ? '1st innings' : `${innings.inningsNumber}th innings`)

  return {
    id: innings.id,
    inningsId: innings.id,
    matchId: innings.matchId,
    inningsNumber: innings.inningsNumber,
    innings: innings.inningsNumber,
    label,
    status: innings.status,
    teamId: innings.battingTeamId,
    team: battingTeam,
    battingTeam,
    bowlingTeam,
    runs: metrics.runs,
    total: metrics.runs,
    wickets: metrics.wickets,
    legalBalls: metrics.legalBalls,
    overs: formatOvers(metrics.legalBalls),
    runRate,
    extras,
    extrasTotal: extras.total,
    extrasByes: extras.byes,
    extrasLegByes: extras.legByes,
    extrasWides: extras.wides,
    extrasNoBalls: extras.noBalls,
    extrasPenalty: extras.penalty,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    lastBallSeq: metrics.lastBallSeq,
    revision: scoringSource === 'SNAPSHOT' && snapshot ? snapshot.revision : metrics.revision,
    scoringSource,
    startedAt: innings.startedAt ?? null,
    completedAt: innings.completedAt ?? null,
    createdAt: innings.createdAt,
    updatedAt: innings.updatedAt,
    snapshot: serializeSnapshot(snapshot),
    batting,
    bowling,
    fallOfWickets,
  }
}

async function requireMatch(matchId, args = {}) {
  const match = await prisma.match.findUnique({ where: { id: matchId }, ...args })
  if (!match) {
    throw new ApiError('Match not found.', { status: 404, code: 'MATCH_NOT_FOUND' })
  }
  return match
}

export async function listMatches({ status } = {}) {
  const where = status ? { status } : {}
  const matches = await prisma.match.findMany({
    where,
    orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    include: {
      homeTeam: { select: TEAM_SELECT },
      awayTeam: { select: TEAM_SELECT },
      tossWinnerTeam: { select: TEAM_SELECT },
      winnerTeam: { select: TEAM_SELECT },
      innings: {
        orderBy: { inningsNumber: 'asc' },
        include: {
          battingTeam: { select: TEAM_SELECT },
          bowlingTeam: { select: TEAM_SELECT },
          scoreSnapshots: { orderBy: { revision: 'desc' }, take: 1 },
        },
      },
    },
  })
  return {
    matches: matches.map((match) => ({
      ...serializeMatch(match),
      innings: match.innings.map((item) =>
        buildInningsCard(item, { oversPerInnings: match.oversPerInnings }),
      ),
    })),
  }
}

export async function getMatchById(matchId) {
  const match = await requireMatch(matchId, {
    include: {
      homeTeam: { select: TEAM_SELECT },
      awayTeam: { select: TEAM_SELECT },
      tossWinnerTeam: { select: TEAM_SELECT },
      winnerTeam: { select: TEAM_SELECT },
      innings: {
        orderBy: { inningsNumber: 'asc' },
        include: {
          battingTeam: { select: TEAM_SELECT },
          bowlingTeam: { select: TEAM_SELECT },
          scoreSnapshots: { orderBy: { revision: 'desc' }, take: 1 },
        },
      },
    },
  })

  const innings = match.innings.map((item) =>
    buildInningsCard(item, { oversPerInnings: match.oversPerInnings }),
  )

  return {
    match: {
      ...serializeMatch(match),
      innings,
    },
  }
}

function uniqueBySeq(rows) {
  const seen = new Set()
  const result = []
  for (const row of rows) {
    if (seen.has(row.seq)) continue
    seen.add(row.seq)
    result.push(row)
  }
  return result
}

export async function getMatchBalls(matchId, { since = 0, limit } = {}) {
  await requireMatch(matchId, { select: { id: true } })

  const rows = await prisma.ball.findMany({
    where: { matchId, seq: { gt: since } },
    orderBy: { seq: 'asc' },
    ...(limit ? { take: limit + 1 } : {}),
    select: BALL_WITH_COMMENTARY_SELECT,
  })

  if (!limit) {
    const balls = uniqueBySeq(rows).map(serializeBall)
    return { balls }
  }

  const deduped = uniqueBySeq(rows)
  const hasMore = deduped.length > limit || rows.length > limit
  const page = deduped.slice(0, limit)
  const balls = page.map(serializeBall)
  const nextSince = balls.length > 0 ? balls[balls.length - 1].seq : since

  return {
    balls,
    hasMore,
    nextSince,
    pagination: { limit, hasMore, nextSince },
  }
}

export async function getMatchScorecard(matchId) {
  const match = await requireMatch(matchId, {
    include: {
      homeTeam: { select: TEAM_SELECT },
      awayTeam: { select: TEAM_SELECT },
      tossWinnerTeam: { select: TEAM_SELECT },
      winnerTeam: { select: TEAM_SELECT },
      innings: {
        orderBy: { inningsNumber: 'asc' },
        include: {
          battingTeam: { select: TEAM_SELECT },
          bowlingTeam: { select: TEAM_SELECT },
          scoreSnapshots: { orderBy: { revision: 'desc' }, take: 1 },
          balls: {
            orderBy: { seq: 'asc' },
            select: BALL_SELECT,
          },
        },
      },
    },
  })

  const cards = match.innings.map((innings) =>
    buildInningsCard(innings, { oversPerInnings: match.oversPerInnings }),
  )

  const totals = cards.reduce(
    (sum, card) => {
      sum.runs += card.runs
      sum.wickets += card.wickets
      sum.legalBalls += card.legalBalls
      sum.extrasTotal += card.extrasTotal
      return sum
    },
    { runs: 0, wickets: 0, legalBalls: 0, extrasTotal: 0 },
  )

  return {
    matchId: match.id,
    match: serializeMatch(match),
    revision: match.revision,
    updatedAt: match.updatedAt,
    scorecard: cards,
    innings: cards,
    snapshots: cards.map((card) => card.snapshot).filter(Boolean),
    totals: {
      ...totals,
      overs: formatOvers(totals.legalBalls),
      runRate: calculateRunRate(totals.runs, totals.legalBalls),
    },
  }
}
