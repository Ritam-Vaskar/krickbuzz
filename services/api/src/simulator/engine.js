import { DEFAULT_DISTRIBUTION, outcomeToDelivery, pickOutcome } from './distribution.js'
import { getBowlers, getFielders, getRoster } from './rosters.js'
import { BALLS_PER_OVER, WICKETS_PER_INNINGS, isLegalDelivery } from './rules.js'

const DISMISSAL_OPTIONS = Object.freeze([
  { type: 'CAUGHT', weight: 38, fielder: true },
  { type: 'BOWLED', weight: 24, fielder: false },
  { type: 'LBW', weight: 12, fielder: false },
  { type: 'RUN_OUT', weight: 8, fielder: true },
  { type: 'STUMPED', weight: 7, fielder: true },
  { type: 'CAUGHT_AND_BOWLED', weight: 6, fielder: false },
  { type: 'HIT_WICKET', weight: 5, fielder: false },
])

const ZERO_BATTER_STATS = Object.freeze({ runs: 0, balls: 0, fours: 0, sixes: 0 })

function lastName(name) {
  const parts = String(name ?? '').trim().split(/\s+/)
  return parts[parts.length - 1] || String(name ?? '')
}

function pickDismissal(rng) {
  const total = DISMISSAL_OPTIONS.reduce((sum, option) => sum + option.weight, 0)
  const sample = Math.min(Math.max(rng(), 0), 0.999999999) * total
  let cumulative = 0
  for (const option of DISMISSAL_OPTIONS) {
    cumulative += option.weight
    if (sample < cumulative) return option
  }
  return DISMISSAL_OPTIONS[0]
}

function buildWicket({ striker, bowlerName, fielders, stats, rng }) {
  const dismissal = pickDismissal(rng)
  const fielderPool = fielders.filter((name) => name !== bowlerName)
  const pool = fielderPool.length > 0 ? fielderPool : fielders
  const fielderName = dismissal.fielder
    ? pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))]
    : null

  let description
  if (dismissal.type === 'BOWLED') description = `b ${lastName(bowlerName)}`
  else if (dismissal.type === 'LBW') description = `lbw b ${lastName(bowlerName)}`
  else if (dismissal.type === 'CAUGHT_AND_BOWLED') description = `c & b ${lastName(bowlerName)}`
  else if (dismissal.type === 'HIT_WICKET') description = `hit wicket b ${lastName(bowlerName)}`
  else if (dismissal.type === 'STUMPED') description = `st ${lastName(fielderName)} b ${lastName(bowlerName)}`
  else if (dismissal.type === 'RUN_OUT') description = `run out (${lastName(fielderName)})`
  else description = `c ${lastName(fielderName)} b ${lastName(bowlerName)}`

  return {
    batterName: striker,
    bowlerName,
    dismissalType: dismissal.type,
    fielderName,
    dismissedBatterRuns: stats?.runs ?? 0,
    dismissedBatterBalls: (stats?.balls ?? 0) + 1,
    description,
  }
}

// Rebuilds the live batter/bowler picture from persisted deliveries so the
// simulator is stateless between ticks and survives restarts.
export function reconstructInningsState({ balls = [], roster, bowlers = getBowlers(roster) }) {
  const ordered = [...balls].sort((left, right) => (left.seq ?? 0) - (right.seq ?? 0))
  const batterStats = new Map()

  const statFor = (name) => {
    const key = name ?? 'Unknown batter'
    if (!batterStats.has(key)) {
      batterStats.set(key, { ...ZERO_BATTER_STATS, out: false, dismissalType: null })
    }
    return batterStats.get(key)
  }

  let striker = roster[0] ?? null
  let nonStriker = roster[1] ?? null
  let nextBatterIndex = 2
  const usedBatters = new Set([roster[0], roster[1]].filter(Boolean))
  let legalBalls = 0
  let wickets = 0
  let runs = 0

  for (const ball of ordered) {
    const ballBatter = ball.batterName || striker
    const ballNonStriker = ball.nonStrikerName ?? nonStriker
    striker = ballBatter
    nonStriker = ballNonStriker
    if (striker) usedBatters.add(striker)
    if (nonStriker) usedBatters.add(nonStriker)

    const runsOffBat = Number(ball.runsOffBat ?? 0)
    const extras = Number(ball.extras ?? 0)
    const totalRuns =
      ball.totalRuns === null || ball.totalRuns === undefined
        ? runsOffBat + extras
        : Number(ball.totalRuns)
    const legal =
      typeof ball.legalDelivery === 'boolean'
        ? ball.legalDelivery
        : isLegalDelivery(ball.extraType ?? null)

    const stat = statFor(striker)
    stat.runs += runsOffBat
    if (legal || ball.extraType === 'NO_BALL') stat.balls += 1
    if (runsOffBat === 4) stat.fours += 1
    if (runsOffBat === 6) stat.sixes += 1

    runs += totalRuns
    if (legal) legalBalls += 1

    if (runsOffBat % 2 === 1) {
      ;[striker, nonStriker] = [nonStriker, striker]
    }

    if (ball.isWicket) {
      wickets += 1
      const dismissedName = ball.wicket?.batterName ?? ball.batterName ?? striker
      const dismissedStat = statFor(dismissedName)
      dismissedStat.out = true
      dismissedStat.dismissalType = ball.wicket?.dismissalType ?? 'OTHER'

      while (nextBatterIndex < roster.length && usedBatters.has(roster[nextBatterIndex])) {
        nextBatterIndex += 1
      }
      let replacement = null
      if (nextBatterIndex < roster.length) {
        replacement = roster[nextBatterIndex]
        usedBatters.add(replacement)
        nextBatterIndex += 1
      }

      if (dismissedName === nonStriker) nonStriker = replacement
      else striker = replacement
    }

    if (legal && legalBalls % BALLS_PER_OVER === 0) {
      ;[striker, nonStriker] = [nonStriker, striker]
    }
  }

  const overNumber = Math.floor(legalBalls / BALLS_PER_OVER)
  const ballNumber = (legalBalls % BALLS_PER_OVER) + 1
  const bowlerName = bowlers.length > 0 ? bowlers[overNumber % bowlers.length] : null

  return {
    striker,
    nonStriker,
    nextBatterIndex,
    legalBalls,
    wickets,
    runs,
    overNumber,
    ballNumber,
    bowlerName,
    batterStats,
  }
}

function buildCommentary({ outcome, delivery, wicket }) {
  const base = `${lastName(delivery.bowlerName)} to ${lastName(delivery.batterName)}`
  if (outcome === 'wide') return `${base}, wide called by the umpire.`
  if (outcome === 'noBall') return `${base}, no-ball! Overstepped.`
  if (outcome === 'wicket') return `${base}, OUT! ${wicket?.description ?? 'Wicket falls'}.`
  if (outcome === 'six') return `${base}, SIX! Launched cleanly over the ropes.`
  if (outcome === 'four') return `${base}, FOUR! Found the gap at pace.`
  if (outcome === 'two') return `${base}, 2 runs, placed into the deep.`
  if (outcome === 'single') return `${base}, 1 run, worked into the gap.`
  return `${base}, no run, pushed to cover.`
}

export function generateDelivery({
  match,
  innings,
  distribution = DEFAULT_DISTRIBUTION,
  rng = Math.random,
  deliveredAt = new Date(),
}) {
  if (!match || !innings) {
    throw new TypeError('generateDelivery requires a match and innings.')
  }

  const homeTeamId = match.homeTeamId ?? match.homeTeam?.id ?? null
  const awayTeamId = match.awayTeamId ?? match.awayTeam?.id ?? null
  const battingSide = innings.battingTeamId === homeTeamId ? 'home' : 'away'
  const bowlingSide = battingSide === 'home' ? 'away' : 'home'
  const battingTeam =
    battingSide === 'home'
      ? match.homeTeam ?? { id: homeTeamId }
      : match.awayTeam ?? { id: awayTeamId }
  const bowlingTeam =
    bowlingSide === 'home'
      ? match.homeTeam ?? { id: homeTeamId }
      : match.awayTeam ?? { id: awayTeamId }

  const roster = getRoster(battingTeam, battingSide)
  const bowlingRoster = getRoster(bowlingTeam, bowlingSide)
  const bowlers = getBowlers(bowlingRoster)
  const fielders = getFielders(bowlingRoster)

  const state = reconstructInningsState({
    balls: innings.balls ?? [],
    roster,
    bowlers,
  })

  if (!state.striker || state.wickets >= WICKETS_PER_INNINGS) {
    const error = new Error('No batter is available for the next delivery.')
    error.code = 'INNINGS_FINISHED'
    throw error
  }

  let outcome = pickOutcome(distribution, rng)
  if (outcome === 'wicket' && state.wickets >= WICKETS_PER_INNINGS) {
    outcome = 'dot'
  }
  const template = outcomeToDelivery(outcome)

  const legalBalls = Number.isInteger(innings.legalBalls) ? innings.legalBalls : state.legalBalls
  const overNumber = Math.floor(legalBalls / BALLS_PER_OVER)
  const ballNumber = (legalBalls % BALLS_PER_OVER) + 1
  const bowlerName = bowlers[overNumber % bowlers.length]

  const striker = state.striker
  const nonStrikerName = state.nonStriker
  const wicket = template.isWicket
    ? buildWicket({
        striker,
        bowlerName,
        fielders,
        stats: state.batterStats.get(striker) ?? ZERO_BATTER_STATS,
        rng,
      })
    : null

  const timestamp = deliveredAt instanceof Date ? deliveredAt : new Date(deliveredAt)
  const expectedSeq = (Number.isInteger(match.lastBallSeq) ? match.lastBallSeq : 0) + 1

  const delivery = {
    seq: expectedSeq,
    overNumber,
    ballNumber,
    batterName: striker,
    nonStrikerName,
    bowlerName,
    runsOffBat: template.runsOffBat,
    extras: template.extras,
    extraType: template.extraType,
    totalRuns: template.totalRuns,
    isWicket: template.isWicket,
    legalDelivery: isLegalDelivery(template.extraType),
    deliveredAt: timestamp,
    wicket,
  }

  return {
    outcome,
    delivery,
    commentaryText: buildCommentary({ outcome, delivery, wicket }),
    expectedSeq,
    legalDelivery: delivery.legalDelivery,
  }
}
