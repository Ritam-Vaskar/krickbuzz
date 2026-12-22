import test, { before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { startTestServer, prisma } from './helpers/server.js'

const TEAMS = {
  home: {
    id: 'test_team_home',
    name: 'Test Meteors',
    shortName: 'Meteors',
    code: 'TM',
  },
  away: {
    id: 'test_team_away',
    name: 'Test Dynamos',
    shortName: 'Dynamos',
    code: 'TD',
  },
}

let server

async function ensureTeams() {
  for (const team of Object.values(TEAMS)) {
    await prisma.team.upsert({
      where: { id: team.id },
      update: {},
      create: team,
    })
  }
}

async function createMatch({
  id = 'test_match_main',
  status = 'LIVE',
  source = 'SIMULATOR',
  oversPerInnings = 20,
  format = 'T20',
  title = 'Test Match',
  startAt = new Date('2026-12-22T14:00:00.000Z'),
} = {}) {
  await ensureTeams()
  return prisma.match.create({
    data: {
      id,
      title,
      league: 'Test League',
      stage: 'Test Stage',
      format,
      status,
      source,
      venue: 'Test Oval',
      startAt,
      oversPerInnings,
      homeTeamId: TEAMS.home.id,
      awayTeamId: TEAMS.away.id,
      tossWinnerTeamId: TEAMS.home.id,
      tossDecision: 'BAT',
      tossText: 'Test Meteors won the toss and elected to bat.',
    },
  })
}

async function createInnings(matchId, overrides = {}) {
  const inningsNumber = overrides.inningsNumber ?? 1
  return prisma.innings.create({
    data: {
      matchId,
      battingTeamId: overrides.battingTeamId ?? TEAMS.home.id,
      bowlingTeamId: overrides.bowlingTeamId ?? TEAMS.away.id,
      inningsNumber,
      label: inningsNumber === 1 ? '1st innings' : '2nd innings',
      status: overrides.status ?? 'IN_PROGRESS',
      runs: overrides.runs ?? 0,
      wickets: overrides.wickets ?? 0,
      legalBalls: overrides.legalBalls ?? 0,
      extrasTotal: overrides.extrasTotal ?? 0,
      extrasByes: overrides.extrasByes ?? 0,
      extrasLegByes: overrides.extrasLegByes ?? 0,
      extrasWides: overrides.extrasWides ?? 0,
      extrasNoBalls: overrides.extrasNoBalls ?? 0,
      extrasPenalty: overrides.extrasPenalty ?? 0,
      target: overrides.target ?? null,
      revision: overrides.revision ?? 0,
      lastBallSeq: overrides.lastBallSeq ?? 0,
      startedAt: new Date('2026-12-22T14:05:00.000Z'),
    },
  })
}

function legalFlag(extraType, explicit) {
  if (typeof explicit === 'boolean') return explicit
  return !(extraType === 'WIDE' || extraType === 'NO_BALL')
}

async function addBall({
  matchId,
  inningsId,
  seq,
  overNumber,
  ballNumber,
  batterName = 'Aryan Mehta',
  bowlerName = 'Luke Ferreira',
  runsOffBat = 0,
  extras = 0,
  extraType = null,
  totalRuns = runsOffBat + extras,
  isWicket = false,
  legalDelivery,
  wicket = null,
  deliveredAt = new Date(`2026-12-22T14:${String(10 + seq).padStart(2, '0')}:00.000Z`),
}) {
  const ball = await prisma.ball.create({
    data: {
      matchId,
      inningsId,
      seq,
      overNumber,
      ballNumber,
      batterName,
      bowlerName,
      runsOffBat,
      extras,
      extraType,
      totalRuns,
      isWicket,
      legalDelivery: legalFlag(extraType, legalDelivery),
      deliveredAt,
    },
  })

  if (isWicket) {
    await prisma.wicket.create({
      data: {
        ballId: ball.id,
        matchId,
        inningsId,
        batterName: wicket?.batterName ?? batterName,
        bowlerName: wicket?.bowlerName ?? bowlerName,
        dismissalType: wicket?.dismissalType ?? 'BOWLED',
        fielderName: wicket?.fielderName ?? null,
        dismissedBatterRuns: wicket?.dismissedBatterRuns ?? 0,
        dismissedBatterBalls: wicket?.dismissedBatterBalls ?? 1,
        description: wicket?.description ?? 'b Ferreira',
      },
    })
  }

  return ball
}

async function createDetailedScoringFixture() {
  const match = await createMatch({ id: 'test_match_scoring' })
  const innings = await createInnings(match.id, {
    runs: 19,
    wickets: 1,
    legalBalls: 6,
    extrasTotal: 6,
    extrasWides: 1,
    extrasNoBalls: 1,
    extrasByes: 4,
    target: 50,
    revision: 8,
    lastBallSeq: 8,
  })

  await addBall({ matchId: match.id, inningsId: innings.id, seq: 1, overNumber: 0, ballNumber: 1, runsOffBat: 4 })
  await addBall({
    matchId: match.id,
    inningsId: innings.id,
    seq: 2,
    overNumber: 0,
    ballNumber: 2,
    extras: 1,
    extraType: 'WIDE',
  })
  await addBall({ matchId: match.id, inningsId: innings.id, seq: 3, overNumber: 0, ballNumber: 2, runsOffBat: 1 })
  await addBall({
    matchId: match.id,
    inningsId: innings.id,
    seq: 4,
    overNumber: 0,
    ballNumber: 3,
    batterName: 'Kabir Sen',
    isWicket: true,
    wicket: { dismissalType: 'BOWLED', batterName: 'Kabir Sen', description: 'b Ferreira' },
  })
  await addBall({ matchId: match.id, inningsId: innings.id, seq: 5, overNumber: 0, ballNumber: 4, runsOffBat: 6 })
  await addBall({
    matchId: match.id,
    inningsId: innings.id,
    seq: 6,
    overNumber: 0,
    ballNumber: 5,
    extras: 1,
    extraType: 'NO_BALL',
  })
  await addBall({ matchId: match.id, inningsId: innings.id, seq: 7, overNumber: 0, ballNumber: 5, runsOffBat: 2 })
  await addBall({
    matchId: match.id,
    inningsId: innings.id,
    seq: 8,
    overNumber: 0,
    ballNumber: 6,
    extras: 4,
    extraType: 'BYE',
  })

  return { match, innings }
}

before(async () => {
  server = await startTestServer()
})

beforeEach(async () => {
  await server.reset()
  await prisma.outboxEvent.deleteMany({ where: { aggregateId: { startsWith: 'test_match_' } } })
  await prisma.match.deleteMany({ where: { id: { startsWith: 'test_match_' } } })
  await prisma.team.deleteMany({ where: { id: { startsWith: 'test_team_' } } })
})

after(async () => {
  await server.close()
})

test('GET /api/matches lists matches with teams and supports status filtering', async () => {
  await createMatch({ id: 'test_match_live', status: 'LIVE', title: 'Live Fixture' })
  await createMatch({
    id: 'test_match_upcoming',
    status: 'SCHEDULED',
    title: 'Upcoming Fixture',
    startAt: new Date('2026-12-23T14:00:00.000Z'),
  })
  await createMatch({
    id: 'test_match_completed',
    status: 'COMPLETED',
    title: 'Completed Fixture',
    startAt: new Date('2026-12-21T14:00:00.000Z'),
  })

  const client = server.createClient()
  const all = await client.get('/api/matches')
  assert.equal(all.status, 200)
  assert.equal(Array.isArray(all.body.matches), true)
  assert.equal(all.body.matches.length, 3)
  assert.equal(all.body.matches[0].homeTeam.id, TEAMS.home.id)
  assert.equal(all.body.matches[0].awayTeam.id, TEAMS.away.id)

  const live = await client.get('/api/matches?status=live')
  assert.equal(live.status, 200)
  assert.deepEqual(
    live.body.matches.map((match) => match.id),
    ['test_match_live'],
  )

  const upcoming = await client.get('/api/matches?status=upcoming')
  assert.deepEqual(
    upcoming.body.matches.map((match) => match.id),
    ['test_match_upcoming'],
  )

  const completed = await client.get('/api/matches?status=completed')
  assert.deepEqual(
    completed.body.matches.map((match) => match.id),
    ['test_match_completed'],
  )

  const invalid = await client.get('/api/matches?status=bogus')
  assert.equal(invalid.status, 400)
  assert.equal(invalid.body.code, 'VALIDATION_ERROR')
})

test('GET /api/matches/:id returns the match and 404 for an unknown match', async () => {
  const match = await createMatch({ id: 'test_match_detail', title: 'Detail Fixture' })
  const innings = await createInnings(match.id, {
    runs: 12,
    wickets: 1,
    legalBalls: 6,
    revision: 1,
    lastBallSeq: 6,
  })

  const client = server.createClient()
  const response = await client.get(`/api/matches/${match.id}`)
  assert.equal(response.status, 200)
  assert.equal(response.body.match.id, match.id)
  assert.equal(response.body.match.title, 'Detail Fixture')
  assert.equal(response.body.match.homeTeam.code, 'TM')
  assert.equal(response.body.match.innings.length, 1)
  assert.equal(response.body.match.innings[0].id, innings.id)
  assert.equal(response.body.match.innings[0].runRate, 12)

  const missing = await client.get('/api/matches/test_match_missing')
  assert.equal(missing.status, 404)
  assert.equal(missing.body.code, 'MATCH_NOT_FOUND')
})

test('GET balls returns every required field sorted by seq ascending', async () => {
  const { match } = await createDetailedScoringFixture()
  const client = server.createClient()

  const response = await client.get(`/api/matches/${match.id}/balls`)
  assert.equal(response.status, 200)
  assert.deepEqual(Object.keys(response.body), ['balls'])
  assert.equal(response.body.balls.length, 8)
  assert.deepEqual(
    response.body.balls.map((ball) => ball.seq),
    [1, 2, 3, 4, 5, 6, 7, 8],
  )

  const [first, wide, , wicketBall] = response.body.balls
  assert.equal(first.innings, 1)
  assert.equal(first.overNumber, 0)
  assert.equal(first.ballNumber, 1)
  assert.equal(first.batter, 'Aryan Mehta')
  assert.equal(first.bowler, 'Luke Ferreira')
  assert.equal(first.runs, 4)
  assert.equal(first.extras, 0)
  assert.equal(first.isLegal, true)
  assert.equal(first.wicket, false)
  assert.equal(new Date(first.deliveredAt).toISOString(), first.deliveredAt)
  assert.equal(new Date(first.createdAt).toISOString(), first.createdAt)

  assert.equal(wide.extras, 1)
  assert.equal(wide.extraType, 'WIDE')
  assert.equal(wide.isLegal, false)

  assert.equal(wicketBall.isWicket, true)
  assert.equal(wicketBall.wicket, true)
  assert.equal(wicketBall.wicketDetails.dismissalType, 'BOWLED')
  assert.equal(wicketBall.batter, 'Kabir Sen')
})

test('balls are ordered by seq ascending even when rows were inserted out of order', async () => {
  const match = await createMatch({ id: 'test_match_ordering' })
  const innings = await createInnings(match.id)
  const inserts = [
    { seq: 4, ballNumber: 4 },
    { seq: 1, ballNumber: 1 },
    { seq: 3, ballNumber: 3 },
    { seq: 2, ballNumber: 2 },
  ]
  for (const item of inserts) {
    await addBall({
      matchId: match.id,
      inningsId: innings.id,
      seq: item.seq,
      overNumber: 0,
      ballNumber: item.ballNumber,
      runsOffBat: item.seq,
    })
  }

  const response = await server.createClient().get(`/api/matches/${match.id}/balls`)
  assert.equal(response.status, 200)
  assert.deepEqual(
    response.body.balls.map((ball) => ball.seq),
    [1, 2, 3, 4],
  )
})

test('since returns only balls with a greater seq and an empty array at the tail', async () => {
  const { match } = await createDetailedScoringFixture()
  const client = server.createClient()

  const filtered = await client.get(`/api/matches/${match.id}/balls?since=5`)
  assert.equal(filtered.status, 200)
  assert.deepEqual(
    filtered.body.balls.map((ball) => ball.seq),
    [6, 7, 8],
  )

  const exact = await client.get(`/api/matches/${match.id}/balls?since=8`)
  assert.equal(exact.status, 200)
  assert.deepEqual(exact.body, { balls: [] })

  const beyond = await client.get(`/api/matches/${match.id}/balls?since=999`)
  assert.equal(beyond.status, 200)
  assert.deepEqual(beyond.body, { balls: [] })

  const zero = await client.get(`/api/matches/${match.id}/balls?since=0`)
  assert.equal(zero.body.balls.length, 8)
})

test('empty history returns { balls: [] } and still validates match existence', async () => {
  const match = await createMatch({ id: 'test_match_empty' })
  const client = server.createClient()

  const empty = await client.get(`/api/matches/${match.id}/balls`)
  assert.equal(empty.status, 200)
  assert.deepEqual(empty.body, { balls: [] })

  const emptyScorecard = await client.get(`/api/matches/${match.id}/scorecard`)
  assert.equal(emptyScorecard.status, 200)
  assert.deepEqual(emptyScorecard.body.scorecard, [])
  assert.equal(emptyScorecard.body.totals.runRate, 0)

  const unknownBalls = await client.get('/api/matches/test_match_unknown/balls')
  assert.equal(unknownBalls.status, 404)
  assert.equal(unknownBalls.body.code, 'MATCH_NOT_FOUND')

  const unknownScorecard = await client.get('/api/matches/test_match_unknown/scorecard')
  assert.equal(unknownScorecard.status, 404)
  assert.equal(unknownScorecard.body.code, 'MATCH_NOT_FOUND')
})

test('invalid since and limit values are rejected', async () => {
  const match = await createMatch({ id: 'test_match_validation' })
  const client = server.createClient()

  for (const query of ['since=-1', 'since=abc', 'since=1.5', 'limit=0', 'limit=abc', 'limit=1001']) {
    const response = await client.get(`/api/matches/${match.id}/balls?${query}`)
    assert.equal(response.status, 400, `${query} should be rejected`)
    assert.equal(response.body.code, 'VALIDATION_ERROR')
  }
})

test('limit pagination walks the full history without duplicates or gaps', async () => {
  const match = await createMatch({ id: 'test_match_pagination' })
  const innings = await createInnings(match.id)
  for (let seq = 1; seq <= 5; seq += 1) {
    await addBall({
      matchId: match.id,
      inningsId: innings.id,
      seq,
      overNumber: 0,
      ballNumber: seq,
      runsOffBat: 1,
    })
  }

  const client = server.createClient()
  const seen = []
  let since = 0
  let pageCount = 0

  for (;;) {
    const response = await client.get(`/api/matches/${match.id}/balls?since=${since}&limit=2`)
    assert.equal(response.status, 200)
    assert.ok(response.body.balls.length <= 2)
    assert.equal(response.body.pagination.limit, 2)
    pageCount += 1

    if (response.body.balls.length === 0) break
    seen.push(...response.body.balls.map((ball) => ball.seq))
    assert.equal(response.body.nextSince, response.body.balls.at(-1).seq)
    since = response.body.nextSince
    if (!response.body.hasMore) break
    assert.ok(pageCount < 10, 'pagination should terminate')
  }

  assert.equal(pageCount, 3)
  assert.deepEqual(seen, [1, 2, 3, 4, 5])
  assert.equal(new Set(seen).size, seen.length)
})

test('scorecard calculates totals, run rate, extras, batting and bowling from balls', async () => {
  const { match, innings } = await createDetailedScoringFixture()
  const client = server.createClient()

  const response = await client.get(`/api/matches/${match.id}/scorecard`)
  assert.equal(response.status, 200)
  assert.equal(response.body.matchId, match.id)
  assert.equal(Array.isArray(response.body.scorecard), true)
  assert.equal(response.body.scorecard.length, 1)

  const card = response.body.scorecard[0]
  assert.equal(card.id, innings.id)
  assert.equal(card.inningsNumber, 1)
  assert.equal(card.runs, 19)
  assert.equal(card.wickets, 1)
  assert.equal(card.legalBalls, 6)
  assert.equal(card.overs, '1.0')
  assert.equal(card.runRate, 19)
  assert.equal(card.extrasTotal, 6)
  assert.deepEqual(card.extras, { total: 6, byes: 4, legByes: 0, wides: 1, noBalls: 1, penalty: 0 })
  assert.equal(card.extrasByes, 4)
  assert.equal(card.extrasWides, 1)
  assert.equal(card.extrasNoBalls, 1)
  assert.equal(card.target, 50)
  assert.equal(card.runsNeeded, 31)
  assert.equal(card.ballsRemaining, 114)
  assert.equal(card.requiredRunRate, 1.63)
  assert.equal(card.scoringSource, 'BALLS')

  const striker = card.batting.find((batter) => batter.name === 'Aryan Mehta')
  assert.equal(striker.runs, 13)
  assert.equal(striker.balls, 6)
  assert.equal(striker.fours, 1)
  assert.equal(striker.sixes, 1)
  assert.equal(striker.out, false)
  assert.equal(striker.strikeRate, 216.67)

  const dismissed = card.batting.find((batter) => batter.name === 'Kabir Sen')
  assert.equal(dismissed.runs, 0)
  assert.equal(dismissed.balls, 1)
  assert.equal(dismissed.out, true)
  assert.equal(dismissed.dismissalType, 'BOWLED')

  const bowler = card.bowling.find((item) => item.name === 'Luke Ferreira')
  assert.equal(bowler.balls, 6)
  assert.equal(bowler.overs, '1.0')
  assert.equal(bowler.runs, 15)
  assert.equal(bowler.wickets, 1)
  assert.equal(bowler.economy, 15)

  assert.equal(card.fallOfWickets.length, 1)
  assert.equal(card.fallOfWickets[0].score, '6/1')
  assert.equal(card.fallOfWickets[0].over, '0.3')
})

test('scorecard handles zero legal balls without NaN or Infinity run rates', async () => {
  const match = await createMatch({ id: 'test_match_zero_balls' })
  const innings = await createInnings(match.id, {
    runs: 2,
    wickets: 0,
    legalBalls: 0,
    extrasTotal: 2,
    extrasWides: 2,
    revision: 2,
    lastBallSeq: 2,
  })
  await addBall({
    matchId: match.id,
    inningsId: innings.id,
    seq: 1,
    overNumber: 0,
    ballNumber: 1,
    extras: 1,
    extraType: 'WIDE',
  })
  await addBall({
    matchId: match.id,
    inningsId: innings.id,
    seq: 2,
    overNumber: 0,
    ballNumber: 1,
    extras: 1,
    extraType: 'WIDE',
  })

  const client = server.createClient()
  const response = await client.get(`/api/matches/${match.id}/scorecard`)
  assert.equal(response.status, 200)

  const card = response.body.scorecard[0]
  assert.equal(card.runs, 2)
  assert.equal(card.wickets, 0)
  assert.equal(card.legalBalls, 0)
  assert.equal(card.overs, '0.0')
  assert.equal(card.runRate, 0)
  assert.equal(card.extrasWides, 2)
  assert.equal(card.bowling[0].balls, 0)
  assert.equal(card.bowling[0].overs, '0.0')
  assert.equal(card.bowling[0].economy, 0)
  assert.equal(Number.isFinite(card.runRate), true)
  assert.doesNotMatch(JSON.stringify(response.body), /NaN|Infinity/)
})

test('scorecard retrieves stored snapshots when replay balls are unavailable', async () => {
  const match = await createMatch({
    id: 'test_match_snapshot',
    status: 'HISTORICAL',
    source: 'HISTORICAL',
    title: 'Historical Fixture',
  })
  const innings = await createInnings(match.id, {
    status: 'COMPLETED',
    runs: 172,
    wickets: 8,
    legalBalls: 120,
    extrasTotal: 10,
    extrasByes: 4,
    extrasWides: 6,
    revision: 1,
    lastBallSeq: 0,
  })
  await prisma.scoreSnapshot.create({
    data: {
      matchId: match.id,
      inningsId: innings.id,
      revision: 1,
      lastBallSeq: 0,
      runs: 172,
      wickets: 8,
      legalBalls: 120,
      extrasTotal: 10,
      extrasByes: 4,
      extrasWides: 6,
      runRate: 8.6,
      target: null,
      requiredRunRate: null,
    },
  })

  const client = server.createClient()
  const response = await client.get(`/api/matches/${match.id}/scorecard`)
  assert.equal(response.status, 200)

  const card = response.body.scorecard[0]
  assert.equal(card.runs, 172)
  assert.equal(card.wickets, 8)
  assert.equal(card.legalBalls, 120)
  assert.equal(card.overs, '20.0')
  assert.equal(card.runRate, 8.6)
  assert.equal(card.extrasTotal, 10)
  assert.equal(card.scoringSource, 'SNAPSHOT')
  assert.equal(card.snapshot.runs, 172)
  assert.equal(card.snapshot.runRate, 8.6)
  assert.equal(response.body.snapshots.length, 1)
  assert.equal(response.body.totals.runs, 172)
  assert.equal(response.body.totals.runRate, 8.6)
})
