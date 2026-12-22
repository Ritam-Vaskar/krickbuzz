import 'dotenv/config'
import argon2 from 'argon2'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

// Same Argon2id parameters used by src/utils/password.js (OWASP baseline).
const ARGON2_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  hashLength: 32,
})

const ADMIN = {
  id: 'user_demo_admin',
  email: process.env.SEED_ADMIN_EMAIL || 'admin@krikbuzz.live',
  name: 'Krikbuzz Admin',
  password: process.env.SEED_ADMIN_PASSWORD || 'KrikbuzzAdmin2026!',
}

const FAN = {
  id: 'user_demo_fan',
  email: process.env.SEED_FAN_EMAIL || 'fan@krikbuzz.live',
  name: 'Aarav Fan',
  password: process.env.SEED_FAN_PASSWORD || 'KrikbuzzFan2026!',
}

const TEAMS = {
  meteors: { id: 'team_meteors', code: 'MM', name: 'Mumbai Meteors', shortName: 'Meteors', homeVenue: 'Harbour Oval, Mumbai' },
  dynamos: { id: 'team_dynamos', code: 'DD', name: 'Delhi Dynamos', shortName: 'Dynamos', homeVenue: 'Yamuna Park, Delhi' },
  blaze: { id: 'team_blaze', code: 'BB', name: 'Bengaluru Blaze', shortName: 'Blaze', homeVenue: 'Cubbon Cricket Ground, Bengaluru' },
  chargers: { id: 'team_chargers', code: 'CC', name: 'Chennai Chargers', shortName: 'Chargers', homeVenue: 'Marina Oval, Chennai' },
}

const ROSTERS = {
  meteors: [
    'Aryan Mehta', 'Kabir Sen', 'Ishaan Verma', 'Rudra Nair', 'Vivaan Shah',
    'Arjun Pillai', 'Neel Kapadia', 'Dhruv Menon', 'Sahil Khan', 'Rohan Bhatt', 'Yash Deshmukh',
  ],
  dynamos: [
    'Luke Ferreira', 'Marcus Dsouza', 'Aditya Rane', 'Kunal Chopra', 'Varun Sethi',
    'Nikhil Arora', 'Rehan Qureshi', 'Tanmay Joshi', 'Pranav Gill', 'Sameer Kohli', 'Josh Pereira',
  ],
}

const LIVE_MATCH_ID = 'match_demo_live_pnl_045'
const LIVE_SLUG = 'demo-premier-night-league-match-45'
const HISTORICAL_MATCH_ID = 'match_demo_historical_2025_final'
const HISTORICAL_SLUG = 'demo-historical-2025-final'
const SIMULATOR_MATCH_ID = 'demo'
const SIMULATOR_DEMO_TEAMS = {
  home: {
    id: 'team_sim_demo_home',
    code: 'KBS',
    name: 'Krikbuzz Strikers',
    shortName: 'Strikers',
    homeVenue: 'Krikbuzz Arena',
  },
  away: {
    id: 'team_sim_demo_away',
    code: 'KBB',
    name: 'Krikbuzz Blasters',
    shortName: 'Blasters',
    homeVenue: 'Krikbuzz Arena',
  },
}

const WICKET_TYPES = ['BOWLED', 'CAUGHT', 'LBW', 'RUN_OUT', 'STUMPED', 'CAUGHT_AND_BOWLED']
const RUN_PATTERN = [1, 0, 4, 0, 1, 6, 0, 2, 1, 0, 4, 1, 0, 2, 6, 0, 1, 0]
const WIDE_BEFORE = new Set([5, 29, 53, 77, 101])

function lastName(name) {
  const parts = String(name).trim().split(/\s+/)
  return parts[parts.length - 1] || String(name)
}

function oversLabel(balls) {
  return `${Math.floor(balls / 6)}.${balls % 6}`
}

function allocateRuns({ legalBalls, runsOffBat, wicketIndices }) {
  const allocations = Array.from({ length: legalBalls }, () => 0)
  let remaining = runsOffBat
  let patternIndex = 0

  for (let i = 0; i < legalBalls && remaining > 0; i += 1) {
    if (wicketIndices.has(i)) continue
    const value = Math.min(RUN_PATTERN[patternIndex % RUN_PATTERN.length], remaining)
    allocations[i] = value
    remaining -= value
    patternIndex += 1
  }

  for (let i = 0; i < legalBalls && remaining > 0; i += 1) {
    if (wicketIndices.has(i)) continue
    const add = Math.min(6 - allocations[i], remaining)
    allocations[i] += add
    remaining -= add
  }

  if (remaining > 0) throw new Error('Unable to allocate runs across the requested legal deliveries.')
  return allocations
}

function buildWicket({ ordinal, type, batterName, bowlerName, fielders, stats }) {
  const fielderName =
    type === 'BOWLED' || type === 'LBW' || type === 'CAUGHT_AND_BOWLED'
      ? null
      : fielders[(ordinal * 3 + 1) % fielders.length]

  let description
  if (type === 'BOWLED') description = `b ${lastName(bowlerName)}`
  else if (type === 'LBW') description = `lbw b ${lastName(bowlerName)}`
  else if (type === 'CAUGHT_AND_BOWLED') description = `c & b ${lastName(bowlerName)}`
  else if (type === 'STUMPED') description = `st ${lastName(fielderName)} b ${lastName(bowlerName)}`
  else if (type === 'RUN_OUT') description = `run out (${lastName(fielderName)})`
  else description = `c ${lastName(fielderName)} b ${lastName(bowlerName)}`

  return {
    batterName,
    bowlerName,
    dismissalType: type,
    fielderName,
    dismissedBatterRuns: stats.runs,
    dismissedBatterBalls: stats.balls,
    description,
  }
}

function buildInningsDeliveries({
  startSeq,
  totalRuns,
  wickets,
  legalBalls,
  wicketIndices,
  wideBefore,
  battingRoster,
  bowlingRoster,
  startTime,
}) {
  if (wicketIndices.size !== wickets) throw new Error('Wicket indices must match the wicket total.')
  const wideCount = [...wideBefore].filter((index) => index < legalBalls).length
  const runsOffBatTotal = totalRuns - wideCount
  const allocations = allocateRuns({ legalBalls, runsOffBat: runsOffBatTotal, wicketIndices })
  const bowlers = bowlingRoster.slice(0, 5)

  const deliveries = []
  const batterStats = new Map()
  const statsFor = (name) => {
    if (!batterStats.has(name)) batterStats.set(name, { runs: 0, balls: 0 })
    return batterStats.get(name)
  }

  let seq = startSeq
  let strikerIndex = 0
  let nonStrikerIndex = 1
  let nextBatterIndex = 2
  let wicketsTaken = 0
  let elapsedMs = 0

  for (let i = 0; i < legalBalls; i += 1) {
    const overNumber = Math.floor(i / 6)
    const ballNumber = (i % 6) + 1
    const bowlerName = bowlers[overNumber % bowlers.length]
    const batterName = battingRoster[strikerIndex]
    const nonStrikerName = battingRoster[nonStrikerIndex]

    if (wideBefore.has(i)) {
      elapsedMs += 25000
      deliveries.push({
        seq: seq++,
        overNumber,
        ballNumber,
        batterName,
        bowlerName,
        nonStrikerName,
        runsOffBat: 0,
        extras: 1,
        extraType: 'WIDE',
        totalRuns: 1,
        isWicket: false,
        legalDelivery: false,
        deliveredAt: new Date(startTime.getTime() + elapsedMs),
        wicket: null,
      })
    }

    elapsedMs += 30000
    const isWicket = wicketIndices.has(i)
    const runs = isWicket ? 0 : allocations[i]
    const stats = statsFor(batterName)
    stats.balls += 1
    stats.runs += runs

    let wicket = null
    if (isWicket) {
      const type = WICKET_TYPES[wicketsTaken % WICKET_TYPES.length]
      wicket = buildWicket({
        ordinal: wicketsTaken,
        type,
        batterName,
        bowlerName,
        fielders: bowlingRoster,
        stats,
      })
      wicketsTaken += 1
      if (nextBatterIndex < battingRoster.length) {
        strikerIndex = nextBatterIndex
        nextBatterIndex += 1
      }
    } else if (runs % 2 === 1) {
      ;[strikerIndex, nonStrikerIndex] = [nonStrikerIndex, strikerIndex]
    }

    deliveries.push({
      seq: seq++,
      overNumber,
      ballNumber,
      batterName,
      bowlerName,
      nonStrikerName,
      runsOffBat: runs,
      extras: 0,
      extraType: null,
      totalRuns: runs,
      isWicket,
      legalDelivery: true,
      deliveredAt: new Date(startTime.getTime() + elapsedMs),
      wicket,
    })

    if (ballNumber === 6) {
      ;[strikerIndex, nonStrikerIndex] = [nonStrikerIndex, strikerIndex]
    }
  }

  if (wicketsTaken !== wickets) throw new Error('Generated wicket count does not match the requested total.')
  return { deliveries, nextSeq: seq }
}

function summarizeDeliveries(deliveries) {
  return deliveries.reduce(
    (totals, delivery) => {
      totals.runs += delivery.totalRuns
      totals.wickets += delivery.isWicket ? 1 : 0
      totals.legalBalls += delivery.legalDelivery ? 1 : 0
      totals.extrasTotal += delivery.extras
      if (delivery.extraType === 'WIDE') totals.extrasWides += delivery.extras
      if (delivery.extraType === 'NO_BALL') totals.extrasNoBalls += delivery.extras
      if (delivery.extraType === 'BYE') totals.extrasByes += delivery.extras
      if (delivery.extraType === 'LEG_BYE') totals.extrasLegByes += delivery.extras
      if (delivery.extraType === 'PENALTY') totals.extrasPenalty += delivery.extras
      return totals
    },
    {
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      extrasTotal: 0,
      extrasByes: 0,
      extrasLegByes: 0,
      extrasWides: 0,
      extrasNoBalls: 0,
      extrasPenalty: 0,
    },
  )
}

function commentaryText(delivery) {
  const base = `${lastName(delivery.bowlerName)} to ${lastName(delivery.batterName)}`
  if (delivery.extraType === 'WIDE') return `${base}, wide, ${delivery.extras} run${delivery.extras === 1 ? '' : 's'}.`
  if (delivery.wicket) return `${base}, OUT! ${delivery.wicket.description}.`
  if (delivery.runsOffBat === 6) return `${base}, SIX! Launched cleanly over the ropes.`
  if (delivery.runsOffBat === 4) return `${base}, FOUR! Found the gap at pace.`
  if (delivery.runsOffBat === 0) return `${base}, no run.`
  return `${base}, ${delivery.runsOffBat} run${delivery.runsOffBat === 1 ? '' : 's'}.`
}

async function seedUser(user, role) {
  const passwordHash = await argon2.hash(user.password, ARGON2_OPTIONS)
  return prisma.user.upsert({
    where: { email: user.email },
    update: { name: user.name, role, status: 'ACTIVE', passwordHash },
    create: {
      id: user.id,
      email: user.email,
      name: user.name,
      role,
      status: 'ACTIVE',
      passwordHash,
    },
    select: { id: true, email: true, name: true, role: true },
  })
}

async function seedTeam(team) {
  return prisma.team.upsert({
    where: { code: team.code },
    update: { name: team.name, shortName: team.shortName, homeVenue: team.homeVenue },
    create: team,
    select: { id: true, name: true, code: true },
  })
}

function buildLiveMatchRows({ matchId, innings1Id, innings2Id, innings1, innings2 }) {
  const rows = {
    balls: [],
    wickets: [],
    snapshots: [],
    commentary: [],
    events: [],
    outbox: [],
  }
  let eventSeq = 1
  const pushEvent = (type, payload, { inningsId = null, ballId = null, createdAt, source = 'SIMULATOR' }) => {
    const id = `me_demo_live_${String(eventSeq).padStart(4, '0')}`
    rows.events.push({
      id,
      matchId,
      inningsId,
      ballId,
      actorUserId: null,
      seq: eventSeq,
      type,
      source,
      payload,
      createdAt,
    })
    eventSeq += 1
  }

  const firstDeliveryAt = innings1.deliveries[0].deliveredAt
  const innings2FirstAt = innings2.deliveries[0].deliveredAt

  pushEvent('MATCH_CREATED', { matchId, slug: LIVE_SLUG }, { createdAt: firstDeliveryAt })
  pushEvent('TOSS_RECORDED', { winner: 'Mumbai Meteors', decision: 'BOWL' }, { createdAt: firstDeliveryAt })
  pushEvent('MATCH_STARTED', { matchId }, { createdAt: firstDeliveryAt })

  const processInnings = ({ inningsNumber, inningsId, deliveries, target }) => {
    const totals = {
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      extrasTotal: 0,
      extrasByes: 0,
      extrasLegByes: 0,
      extrasWides: 0,
      extrasNoBalls: 0,
      extrasPenalty: 0,
    }
    let revision = 0
    let lastBallRow = null

    pushEvent(
      'INNINGS_STARTED',
      { inningsNumber, inningsId },
      { inningsId, createdAt: deliveries[0].deliveredAt },
    )

    for (const delivery of deliveries) {
      const ballId = `ball_demo_live_${String(delivery.seq).padStart(4, '0')}`
      totals.runs += delivery.totalRuns
      totals.wickets += delivery.isWicket ? 1 : 0
      totals.legalBalls += delivery.legalDelivery ? 1 : 0
      totals.extrasTotal += delivery.extras
      if (delivery.extraType === 'WIDE') totals.extrasWides += delivery.extras
      if (delivery.extraType === 'NO_BALL') totals.extrasNoBalls += delivery.extras
      if (delivery.extraType === 'BYE') totals.extrasByes += delivery.extras
      if (delivery.extraType === 'LEG_BYE') totals.extrasLegByes += delivery.extras
      if (delivery.extraType === 'PENALTY') totals.extrasPenalty += delivery.extras
      revision += 1

      rows.balls.push({
        id: ballId,
        matchId,
        inningsId,
        seq: delivery.seq,
        overNumber: delivery.overNumber,
        ballNumber: delivery.ballNumber,
        batterName: delivery.batterName,
        bowlerName: delivery.bowlerName,
        nonStrikerName: delivery.nonStrikerName,
        runsOffBat: delivery.runsOffBat,
        extras: delivery.extras,
        extraType: delivery.extraType,
        totalRuns: delivery.totalRuns,
        isWicket: delivery.isWicket,
        legalDelivery: delivery.legalDelivery,
        source: 'SIMULATOR',
        eventId: `demo-live-ball-${delivery.seq}`,
        deliveredAt: delivery.deliveredAt,
        createdAt: delivery.deliveredAt,
      })

      if (delivery.wicket) {
        rows.wickets.push({
          id: `wicket_demo_live_${String(delivery.seq).padStart(4, '0')}`,
          ballId,
          matchId,
          inningsId,
          batterName: delivery.wicket.batterName,
          bowlerName: delivery.wicket.bowlerName,
          dismissalType: delivery.wicket.dismissalType,
          fielderName: delivery.wicket.fielderName,
          dismissedBatterRuns: delivery.wicket.dismissedBatterRuns,
          dismissedBatterBalls: delivery.wicket.dismissedBatterBalls,
          description: delivery.wicket.description,
          createdAt: delivery.deliveredAt,
        })
      }

      const runRate = totals.legalBalls > 0 ? ((totals.runs * 6) / totals.legalBalls).toFixed(2) : '0.00'
      const remainingBalls = 120 - totals.legalBalls
      const requiredRunRate =
        target != null && remainingBalls > 0
          ? Math.max(0, ((target - totals.runs) * 6) / remainingBalls).toFixed(2)
          : null

      rows.snapshots.push({
        id: `snap_demo_live_${inningsNumber}_${String(revision).padStart(4, '0')}`,
        matchId,
        inningsId,
        revision,
        lastBallSeq: delivery.seq,
        lastBallId: ballId,
        runs: totals.runs,
        wickets: totals.wickets,
        legalBalls: totals.legalBalls,
        extrasTotal: totals.extrasTotal,
        extrasByes: totals.extrasByes,
        extrasLegByes: totals.extrasLegByes,
        extrasWides: totals.extrasWides,
        extrasNoBalls: totals.extrasNoBalls,
        extrasPenalty: totals.extrasPenalty,
        runRate,
        target,
        requiredRunRate,
        state: null,
        createdAt: delivery.deliveredAt,
      })

      const commentaryId = `comm_demo_live_${String(delivery.seq).padStart(4, '0')}`
      const isLastBall = delivery.seq === innings2.deliveries.at(-1).seq && inningsNumber === 2
      let source = 'SIMULATOR'
      let aiStatus = 'NOT_REQUESTED'
      let aiModel = null
      let generatedAt = null
      let publishedAt = delivery.deliveredAt
      if (isLastBall) {
        source = 'AI'
        aiStatus = 'PENDING'
        aiModel = 'krikbuzz-commentary-v1'
        publishedAt = null
      } else if (delivery.seq % 11 === 0) {
        source = 'AI'
        aiStatus = 'COMPLETED'
        aiModel = 'krikbuzz-commentary-v1'
        generatedAt = delivery.deliveredAt
      }

      rows.commentary.push({
        id: commentaryId,
        matchId,
        inningsId,
        sourceBallId: ballId,
        seq: delivery.seq,
        overNumber: delivery.overNumber,
        ballNumber: delivery.ballNumber,
        text: commentaryText(delivery),
        source,
        aiStatus,
        aiModel,
        generatedAt,
        publishedAt,
        createdAt: delivery.deliveredAt,
        updatedAt: delivery.deliveredAt,
      })

      pushEvent(
        'BALL_RECORDED',
        {
          ballId,
          seq: delivery.seq,
          over: `${delivery.overNumber}.${delivery.ballNumber}`,
          totalRuns: delivery.totalRuns,
          score: `${totals.runs}/${totals.wickets}`,
        },
        { inningsId, ballId, createdAt: delivery.deliveredAt },
      )

      if (delivery.isWicket) {
        pushEvent(
          'WICKET_RECORDED',
          {
            ballId,
            batter: delivery.wicket.batterName,
            dismissal: delivery.wicket.dismissalType,
            score: `${totals.runs}/${totals.wickets}`,
          },
          { inningsId, ballId, createdAt: delivery.deliveredAt },
        )
      }

      lastBallRow = rows.balls[rows.balls.length - 1]
    }

    pushEvent(
      'INNINGS_COMPLETED',
      {
        inningsNumber,
        runs: totals.runs,
        wickets: totals.wickets,
        overs: oversLabel(totals.legalBalls),
      },
      { inningsId, createdAt: deliveries.at(-1).deliveredAt },
    )

    return { totals, lastBallRow, lastDelivery: deliveries.at(-1) }
  }

  const first = processInnings({ inningsNumber: 1, inningsId: innings1Id, deliveries: innings1.deliveries, target: null })
  const second = processInnings({ inningsNumber: 2, inningsId: innings2Id, deliveries: innings2.deliveries, target: 197 })

  rows.outbox.push(
    {
      id: 'outbox_demo_live_1',
      eventId: 'demo-live-match-started',
      topic: 'match-events',
      type: 'match.started',
      aggregateType: 'match',
      aggregateId: matchId,
      payload: { matchId, title: 'Mumbai Meteors vs Delhi Dynamos' },
      headers: null,
      status: 'PUBLISHED',
      retryCount: 0,
      maxRetries: 10,
      lastError: null,
      availableAt: firstDeliveryAt,
      lockedAt: firstDeliveryAt,
      lockedBy: 'seed',
      publishedAt: firstDeliveryAt,
      createdAt: firstDeliveryAt,
      updatedAt: firstDeliveryAt,
    },
    {
      id: 'outbox_demo_live_2',
      eventId: 'demo-live-innings-1-completed',
      topic: 'match-events',
      type: 'innings.completed',
      aggregateType: 'match',
      aggregateId: matchId,
      payload: {
        matchId,
        inningsId: innings1Id,
        inningsNumber: 1,
        runs: first.totals.runs,
        wickets: first.totals.wickets,
        overs: oversLabel(first.totals.legalBalls),
      },
      headers: null,
      status: 'PUBLISHED',
      retryCount: 0,
      maxRetries: 10,
      lastError: null,
      availableAt: first.lastDelivery.deliveredAt,
      lockedAt: first.lastDelivery.deliveredAt,
      lockedBy: 'seed',
      publishedAt: first.lastDelivery.deliveredAt,
      createdAt: first.lastDelivery.deliveredAt,
      updatedAt: first.lastDelivery.deliveredAt,
    },
    {
      id: 'outbox_demo_live_3',
      eventId: 'demo-live-innings-2-started',
      topic: 'match-events',
      type: 'innings.started',
      aggregateType: 'match',
      aggregateId: matchId,
      payload: { matchId, inningsId: innings2Id, inningsNumber: 2, target: 197 },
      headers: null,
      status: 'PUBLISHED',
      retryCount: 0,
      maxRetries: 10,
      lastError: null,
      availableAt: innings2FirstAt,
      lockedAt: innings2FirstAt,
      lockedBy: 'seed',
      publishedAt: innings2FirstAt,
      createdAt: innings2FirstAt,
      updatedAt: innings2FirstAt,
    },
    {
      id: 'outbox_demo_live_4',
      eventId: 'demo-live-latest-ball',
      topic: 'match-events',
      type: 'match.ball.recorded',
      aggregateType: 'match',
      aggregateId: matchId,
      payload: {
        matchId,
        inningsId: innings2Id,
        ballId: second.lastBallRow.id,
        seq: second.lastBallRow.seq,
        over: `${second.lastBallRow.overNumber}.${second.lastBallRow.ballNumber}`,
        totalRuns: second.lastBallRow.totalRuns,
        score: {
          runs: second.totals.runs,
          wickets: second.totals.wickets,
          overs: oversLabel(second.totals.legalBalls),
        },
      },
      headers: null,
      status: 'PENDING',
      retryCount: 0,
      maxRetries: 10,
      lastError: null,
      availableAt: second.lastBallRow.deliveredAt,
      lockedAt: null,
      lockedBy: null,
      publishedAt: null,
      createdAt: second.lastBallRow.deliveredAt,
      updatedAt: second.lastBallRow.deliveredAt,
    },
  )

  return rows
}

async function seedLiveMatch({ teams, admin, fan }) {
  const liveStart = new Date(Date.now() - 150 * 60 * 1000)
  const innings1 = buildInningsDeliveries({
    startSeq: 1,
    totalRuns: 196,
    wickets: 6,
    legalBalls: 120,
    wicketIndices: new Set([18, 37, 58, 79, 97, 114]),
    wideBefore: WIDE_BEFORE,
    battingRoster: ROSTERS.dynamos,
    bowlingRoster: ROSTERS.meteors,
    startTime: liveStart,
  })
  const innings1LastAt = innings1.deliveries.at(-1).deliveredAt
  const innings2Start = new Date(innings1LastAt.getTime() + 20 * 60 * 1000)
  const innings2 = buildInningsDeliveries({
    startSeq: innings1.nextSeq,
    totalRuns: 154,
    wickets: 3,
    legalBalls: 104,
    wicketIndices: new Set([14, 45, 88]),
    wideBefore: WIDE_BEFORE,
    battingRoster: ROSTERS.meteors,
    bowlingRoster: ROSTERS.dynamos,
    startTime: innings2Start,
  })

  const totals1 = summarizeDeliveries(innings1.deliveries)
  const totals2 = summarizeDeliveries(innings2.deliveries)
  if (totals1.runs !== 196 || totals1.wickets !== 6 || totals1.legalBalls !== 120) {
    throw new Error('Seeded first innings totals are inconsistent.')
  }
  if (totals2.runs !== 154 || totals2.wickets !== 3 || totals2.legalBalls !== 104) {
    throw new Error('Seeded second innings totals are inconsistent.')
  }

  const innings1Id = 'innings_demo_live_1'
  const innings2Id = 'innings_demo_live_2'
  const rows = buildLiveMatchRows({ matchId: LIVE_MATCH_ID, innings1Id, innings2Id, innings1, innings2 })
  const lastSeq = innings2.deliveries.at(-1).seq

  const existing = await prisma.match.findUnique({ where: { id: LIVE_MATCH_ID }, select: { id: true } })
  const now = new Date()

  await prisma.$transaction(
    async (tx) => {
      await tx.outboxEvent.deleteMany({ where: { aggregateType: 'match', aggregateId: LIVE_MATCH_ID } })
      // Notifications survive a match delete via ON DELETE SET NULL, so remove
      // the deterministic demo rows explicitly before re-creating them.
      await tx.notification.deleteMany({
        where: { id: { in: ['notif_demo_live_1', 'notif_demo_live_2'] } },
      })
      if (existing) await tx.match.delete({ where: { id: LIVE_MATCH_ID } })

      await tx.match.create({
        data: {
          id: LIVE_MATCH_ID,
          slug: LIVE_SLUG,
          externalId: 'demo-pnl-045',
          title: 'Mumbai Meteors vs Delhi Dynamos',
          league: 'Premier Night League',
          stage: 'Match 45',
          format: 'T20',
          status: 'LIVE',
          source: 'SIMULATOR',
          venue: 'Harbour Oval, Mumbai',
          startAt: liveStart,
          oversPerInnings: 20,
          homeTeamId: teams.meteors.id,
          awayTeamId: teams.dynamos.id,
          tossWinnerTeamId: teams.meteors.id,
          tossDecision: 'BOWL',
          tossText: 'Mumbai Meteors won the toss and elected to field.',
          currentInningsNumber: 2,
          revision: lastSeq,
          lastBallSeq: lastSeq,
        },
      })

      await tx.innings.create({
        data: {
          id: innings1Id,
          matchId: LIVE_MATCH_ID,
          battingTeamId: teams.dynamos.id,
          bowlingTeamId: teams.meteors.id,
          inningsNumber: 1,
          label: '1st innings',
          status: 'COMPLETED',
          ...totals1,
          target: null,
          revision: innings1.deliveries.length,
          lastBallSeq: innings1.deliveries.at(-1).seq,
          startedAt: innings1.deliveries[0].deliveredAt,
          completedAt: innings1LastAt,
        },
      })
      await tx.innings.create({
        data: {
          id: innings2Id,
          matchId: LIVE_MATCH_ID,
          battingTeamId: teams.meteors.id,
          bowlingTeamId: teams.dynamos.id,
          inningsNumber: 2,
          label: '2nd innings',
          status: 'IN_PROGRESS',
          ...totals2,
          target: 197,
          revision: innings2.deliveries.length,
          lastBallSeq: lastSeq,
          startedAt: innings2.deliveries[0].deliveredAt,
          completedAt: null,
        },
      })

      await tx.ball.createMany({ data: rows.balls })
      await tx.wicket.createMany({ data: rows.wickets })
      await tx.scoreSnapshot.createMany({ data: rows.snapshots })
      await tx.commentary.createMany({ data: rows.commentary })
      await tx.matchEvent.createMany({ data: rows.events })

      await tx.prediction.createMany({
        data: [
          {
            id: 'pred_demo_live_fan_over18',
            userId: fan.id,
            matchId: LIVE_MATCH_ID,
            inningsId: innings2Id,
            overNumber: 18,
            question: 'Will the 19th over produce a boundary?',
            optionId: 'yes',
            optionLabel: 'Yes, a boundary',
            status: 'OPEN',
          },
        ],
      })

      await tx.chatMessage.createMany({
        data: [
          {
            id: 'chat_demo_live_1',
            matchId: LIVE_MATCH_ID,
            userId: fan.id,
            body: 'What a chase this is turning out to be!',
            moderationStatus: 'APPROVED',
            moderationReason: null,
            moderatedAt: new Date(now.getTime() - 5 * 60 * 1000),
            moderatedById: admin.id,
            createdAt: new Date(now.getTime() - 6 * 60 * 1000),
            updatedAt: new Date(now.getTime() - 5 * 60 * 1000),
          },
          {
            id: 'chat_demo_live_2',
            matchId: LIVE_MATCH_ID,
            userId: admin.id,
            body: 'Meteors need 43 off 16. Stay tuned!',
            moderationStatus: 'APPROVED',
            moderationReason: null,
            moderatedAt: new Date(now.getTime() - 4 * 60 * 1000),
            moderatedById: admin.id,
            createdAt: new Date(now.getTime() - 4 * 60 * 1000),
            updatedAt: new Date(now.getTime() - 4 * 60 * 1000),
          },
          {
            id: 'chat_demo_live_3',
            matchId: LIVE_MATCH_ID,
            userId: fan.id,
            body: 'One more six and this is done!',
            moderationStatus: 'PENDING',
            moderationReason: null,
            moderatedAt: null,
            moderatedById: null,
            createdAt: new Date(now.getTime() - 60 * 1000),
            updatedAt: new Date(now.getTime() - 60 * 1000),
          },
        ],
      })

      await tx.notification.createMany({
        data: [
          {
            id: 'notif_demo_live_1',
            userId: fan.id,
            matchId: LIVE_MATCH_ID,
            type: 'WICKET',
            title: 'Wicket! Ishaan Verma falls',
            body: 'Meteors are 152/3 chasing 197 against Delhi Dynamos.',
            data: { matchId: LIVE_MATCH_ID, inningsId: innings2Id },
            readAt: null,
            createdAt: new Date(now.getTime() - 3 * 60 * 1000),
          },
          {
            id: 'notif_demo_live_2',
            userId: admin.id,
            matchId: null,
            type: 'SYSTEM',
            title: 'Demo data ready',
            body: 'The demo live match and historical archive were seeded successfully.',
            data: { seededAt: now.toISOString() },
            readAt: null,
            createdAt: now,
          },
        ],
      })

      await tx.outboxEvent.createMany({ data: rows.outbox })
    },
    { timeout: 60000 },
  )

  return { matchId: LIVE_MATCH_ID, innings1Id, innings2Id, balls: rows.balls.length, snapshots: rows.snapshots.length }
}

async function seedHistoricalMatch({ teams, fan }) {
  const startedAt = new Date('2025-12-14T14:00:00.000Z')
  const endedAt = new Date('2025-12-14T17:10:00.000Z')
  const existing = await prisma.match.findUnique({ where: { id: HISTORICAL_MATCH_ID }, select: { id: true } })

  await prisma.$transaction(
    async (tx) => {
      await tx.outboxEvent.deleteMany({ where: { aggregateType: 'match', aggregateId: HISTORICAL_MATCH_ID } })
      if (existing) await tx.match.delete({ where: { id: HISTORICAL_MATCH_ID } })

      await tx.match.create({
        data: {
          id: HISTORICAL_MATCH_ID,
          slug: HISTORICAL_SLUG,
          externalId: 'demo-2025-final',
          title: 'Bengaluru Blaze vs Chennai Chargers',
          league: 'Premier Night League',
          stage: 'Final 2025',
          format: 'T20',
          status: 'HISTORICAL',
          source: 'HISTORICAL',
          venue: 'Cubbon Cricket Ground, Bengaluru',
          startAt: startedAt,
          endedAt,
          oversPerInnings: 20,
          homeTeamId: teams.blaze.id,
          awayTeamId: teams.chargers.id,
          tossWinnerTeamId: teams.blaze.id,
          tossDecision: 'BAT',
          tossText: 'Bengaluru Blaze won the toss and elected to bat.',
          currentInningsNumber: null,
          winnerTeamId: teams.blaze.id,
          resultSummary: 'Bengaluru Blaze won by 18 runs',
          revision: 2,
          lastBallSeq: 0,
        },
      })

      await tx.innings.createMany({
        data: [
          {
            id: 'innings_demo_hist_1',
            matchId: HISTORICAL_MATCH_ID,
            battingTeamId: teams.blaze.id,
            bowlingTeamId: teams.chargers.id,
            inningsNumber: 1,
            label: '1st innings',
            status: 'COMPLETED',
            runs: 172,
            wickets: 8,
            legalBalls: 120,
            extrasTotal: 12,
            extrasByes: 2,
            extrasLegByes: 3,
            extrasWides: 6,
            extrasNoBalls: 1,
            extrasPenalty: 0,
            target: null,
            revision: 1,
            lastBallSeq: 0,
            startedAt,
            completedAt: new Date(startedAt.getTime() + 80 * 60 * 1000),
          },
          {
            id: 'innings_demo_hist_2',
            matchId: HISTORICAL_MATCH_ID,
            battingTeamId: teams.chargers.id,
            bowlingTeamId: teams.blaze.id,
            inningsNumber: 2,
            label: '2nd innings',
            status: 'COMPLETED',
            runs: 154,
            wickets: 9,
            legalBalls: 120,
            extrasTotal: 9,
            extrasByes: 1,
            extrasLegByes: 2,
            extrasWides: 5,
            extrasNoBalls: 1,
            extrasPenalty: 0,
            target: 173,
            revision: 1,
            lastBallSeq: 0,
            startedAt: new Date(startedAt.getTime() + 100 * 60 * 1000),
            completedAt: endedAt,
          },
        ],
      })

      await tx.scoreSnapshot.createMany({
        data: [
          {
            id: 'snap_demo_hist_1_final',
            matchId: HISTORICAL_MATCH_ID,
            inningsId: 'innings_demo_hist_1',
            revision: 1,
            lastBallSeq: 0,
            lastBallId: null,
            runs: 172,
            wickets: 8,
            legalBalls: 120,
            extrasTotal: 12,
            extrasByes: 2,
            extrasLegByes: 3,
            extrasWides: 6,
            extrasNoBalls: 1,
            extrasPenalty: 0,
            runRate: '8.60',
            target: null,
            requiredRunRate: null,
            state: { archive: true, overs: '20.0' },
            createdAt: endedAt,
          },
          {
            id: 'snap_demo_hist_2_final',
            matchId: HISTORICAL_MATCH_ID,
            inningsId: 'innings_demo_hist_2',
            revision: 1,
            lastBallSeq: 0,
            lastBallId: null,
            runs: 154,
            wickets: 9,
            legalBalls: 120,
            extrasTotal: 9,
            extrasByes: 1,
            extrasLegByes: 2,
            extrasWides: 5,
            extrasNoBalls: 1,
            extrasPenalty: 0,
            runRate: '7.70',
            target: 173,
            requiredRunRate: null,
            state: { archive: true, overs: '20.0' },
            createdAt: endedAt,
          },
        ],
      })

      await tx.matchEvent.createMany({
        data: [
          {
            id: 'me_demo_hist_0001',
            matchId: HISTORICAL_MATCH_ID,
            inningsId: null,
            ballId: null,
            actorUserId: null,
            seq: 1,
            type: 'MATCH_COMPLETED',
            source: 'HISTORICAL',
            payload: {
              winnerTeamId: teams.blaze.id,
              resultSummary: 'Bengaluru Blaze won by 18 runs',
              scorecard: { blaze: '172/8', chargers: '154/9' },
            },
            createdAt: endedAt,
          },
        ],
      })

      await tx.prediction.createMany({
        data: [
          {
            id: 'pred_demo_hist_fan',
            userId: fan.id,
            matchId: HISTORICAL_MATCH_ID,
            inningsId: 'innings_demo_hist_2',
            overNumber: 19,
            question: 'Will the final over go for more than 12 runs?',
            optionId: 'no',
            optionLabel: 'No',
            status: 'WON',
            pointsAwarded: 50,
            settledAt: endedAt,
          },
        ],
      })
    },
    { timeout: 30000 },
  )

  return { matchId: HISTORICAL_MATCH_ID }
}

async function seedSimulatorDemoMatch() {
  const home = await seedTeam(SIMULATOR_DEMO_TEAMS.home)
  const away = await seedTeam(SIMULATOR_DEMO_TEAMS.away)
  const existing = await prisma.match.findUnique({
    where: { id: SIMULATOR_MATCH_ID },
    include: { innings: { select: { id: true } } },
  })

  if (existing) {
    if (existing.innings.length === 0) {
      await prisma.innings.create({
        data: {
          matchId: SIMULATOR_MATCH_ID,
          battingTeamId: existing.tossDecision === 'BOWL' ? existing.awayTeamId : existing.homeTeamId,
          bowlingTeamId: existing.tossDecision === 'BOWL' ? existing.homeTeamId : existing.awayTeamId,
          inningsNumber: 1,
          label: '1st innings',
          status: 'IN_PROGRESS',
          startedAt: new Date(),
        },
      })
    }
    return { matchId: SIMULATOR_MATCH_ID, created: false }
  }

  await prisma.$transaction(async (tx) => {
    await tx.match.create({
      data: {
        id: SIMULATOR_MATCH_ID,
        slug: SIMULATOR_MATCH_ID,
        externalId: 'simulator-demo',
        title: `${home.name} vs ${away.name}`,
        league: 'Krikbuzz Live',
        stage: 'Live Simulator',
        format: 'T20',
        status: 'LIVE',
        source: 'SIMULATOR',
        venue: 'Krikbuzz Arena',
        startAt: new Date(),
        oversPerInnings: 20,
        homeTeamId: home.id,
        awayTeamId: away.id,
        tossWinnerTeamId: home.id,
        tossDecision: 'BAT',
        tossText: `${home.name} won the toss and elected to bat.`,
        currentInningsNumber: 1,
        revision: 0,
        lastBallSeq: 0,
      },
    })
    await tx.innings.create({
      data: {
        matchId: SIMULATOR_MATCH_ID,
        battingTeamId: home.id,
        bowlingTeamId: away.id,
        inningsNumber: 1,
        label: '1st innings',
        status: 'IN_PROGRESS',
        startedAt: new Date(),
      },
    })
  })

  return { matchId: SIMULATOR_MATCH_ID, created: true }
}

async function main() {
  const admin = await seedUser(ADMIN, 'ADMIN')
  const fan = await seedUser(FAN, 'FAN')
  const teams = {}
  for (const [key, team] of Object.entries(TEAMS)) {
    teams[key] = await seedTeam(team)
  }

  const live = await seedLiveMatch({ teams, admin, fan })
  const historical = await seedHistoricalMatch({ teams, fan })
  const simulator = await seedSimulatorDemoMatch()

  console.log('Krikbuzz Live seed complete')
  console.log(`  Admin account: ${admin.email} (role ${admin.role})`)
  console.log(`  Fan account:   ${fan.email} (role ${fan.role})`)
  console.log(`  Live match:    ${live.matchId} (SIMULATOR, LIVE, ${live.balls} balls, ${live.snapshots} snapshots)`)
  console.log(`  Historical:    ${historical.matchId} (HISTORICAL archive)`)
  console.log(`  Simulator:     ${simulator.matchId} (LIVE, POST /api/matches/${simulator.matchId}/simulate)`)
}

main()
  .catch((error) => {
    console.error('Seed failed:', error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
