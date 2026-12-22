import test, { before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { startTestServer, prisma } from './helpers/server.js'
import { recordBall } from '../src/services/scoring.service.js'

const PASSWORD = 'CorrectHorse42'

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
let counter = 0

function uniqueEmail(prefix) {
  counter += 1
  return `${prefix}-${Date.now()}-${counter}@example.com`
}

async function ensureTeams() {
  for (const team of Object.values(TEAMS)) {
    await prisma.team.upsert({ where: { id: team.id }, update: {}, create: team })
  }
}

async function createMatch({ id = 'test_match_predictions', oversPerInnings = 20 } = {}) {
  await ensureTeams()
  return prisma.match.create({
    data: {
      id,
      title: 'Prediction Test Match',
      league: 'Test League',
      stage: 'Test Stage',
      format: 'T20',
      status: 'LIVE',
      source: 'SIMULATOR',
      venue: 'Test Oval',
      startAt: new Date('2026-12-22T14:00:00.000Z'),
      oversPerInnings,
      homeTeamId: TEAMS.home.id,
      awayTeamId: TEAMS.away.id,
      tossWinnerTeamId: TEAMS.home.id,
      tossDecision: 'BAT',
      tossText: 'Test Meteors won the toss and elected to bat.',
      currentInningsNumber: 1,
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
      target: overrides.target ?? null,
      revision: overrides.revision ?? 0,
      lastBallSeq: overrides.lastBallSeq ?? 0,
      startedAt: new Date('2026-12-22T14:05:00.000Z'),
    },
  })
}

async function addBall({
  matchId,
  inningsId,
  seq,
  overNumber,
  ballNumber,
  runsOffBat = 0,
  extras = 0,
  extraType = null,
  totalRuns = runsOffBat + extras,
  legalDelivery = true,
}) {
  return prisma.ball.create({
    data: {
      matchId,
      inningsId,
      seq,
      overNumber,
      ballNumber,
      batterName: 'Aryan Mehta',
      bowlerName: 'Luke Ferreira',
      runsOffBat,
      extras,
      extraType,
      totalRuns,
      isWicket: false,
      legalDelivery,
      source: 'SCORER',
    },
  })
}

async function signupFan(prefix = 'fan', name = 'Test Fan') {
  const client = server.createClient()
  const email = uniqueEmail(prefix)
  const response = await client.signup({ name, email, password: PASSWORD })
  assert.equal(response.status, 201, `signup failed: ${JSON.stringify(response.body)}`)
  return { client, user: response.body.user, email }
}

async function signupAdmin(prefix = 'admin') {
  const { client, user, email } = await signupFan(prefix, 'Test Admin')
  await prisma.user.update({ where: { id: user.id }, data: { role: 'ADMIN' } })
  return { client, user: { ...user, role: 'ADMIN' }, email }
}

async function bowlOverWithRecordBall({ matchId, inningsId, runValues }) {
  const results = []
  for (const runs of runValues) {
    results.push(
      await recordBall({
        matchId,
        inningsId,
        batterName: 'Aryan Mehta',
        bowlerName: 'Luke Ferreira',
        runsOffBat: runs,
        source: 'SCORER',
      }),
    )
  }
  return results
}

async function getLeaderboard(matchId) {
  const response = await server.createClient().get(`/api/matches/${matchId}/leaderboard`)
  assert.equal(response.status, 200)
  return response.body.leaderboard
}

async function predictionFor(userId, inningsId, overNumber) {
  return prisma.prediction.findUnique({
    where: {
      userId_inningsId_overNumber: { userId, inningsId, overNumber },
    },
  })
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

test('accepts an authenticated FAN prediction before the over starts', async () => {
  const match = await createMatch()
  const innings = await createInnings(match.id)
  const { client, user } = await signupFan('before-over', 'Aarav Fan')

  const anonymous = await server.createClient().post(`/api/matches/${match.id}/predictions`, {
    body: { innings: 1, over: 0, bucket: '6-10' },
  })
  assert.equal(anonymous.status, 401)
  assert.equal(anonymous.body.code, 'UNAUTHENTICATED')

  const response = await client.post(`/api/matches/${match.id}/predictions`, {
    body: { innings: 1, over: 0, bucket: '6-10' },
  })
  assert.equal(response.status, 201)
  assert.equal(response.body.prediction.userId, user.id)
  assert.equal(response.body.prediction.innings, 1)
  assert.equal(response.body.prediction.over, 0)
  assert.equal(response.body.prediction.bucket, '6-10')
  assert.equal(response.body.prediction.status, 'OPEN')
  assert.equal(response.body.prediction.pointsAwarded, null)

  const stored = await predictionFor(user.id, innings.id, 0)
  assert.ok(stored)
  assert.equal(stored.optionId, '6-10')

  const invalidBucket = await client.post(`/api/matches/${match.id}/predictions`, {
    body: { innings: 1, over: 1, bucket: '12-15' },
  })
  assert.equal(invalidBucket.status, 400)
  assert.equal(invalidBucket.body.code, 'VALIDATION_ERROR')

  const outOfRangeOver = await client.post(`/api/matches/${match.id}/predictions`, {
    body: { innings: 1, over: 20, bucket: '0-5' },
  })
  assert.equal(outOfRangeOver.status, 400)
  assert.equal(outOfRangeOver.body.code, 'VALIDATION_ERROR')
})

test('locks an over as soon as its first delivery is committed', async () => {
  const match = await createMatch()
  const innings = await createInnings(match.id)
  const firstFan = await signupFan('lock-first', 'First Fan')
  const secondFan = await signupFan('lock-second', 'Second Fan')

  const early = await firstFan.client.post(`/api/matches/${match.id}/predictions`, {
    body: { innings: 1, over: 0, bucket: '0-5' },
  })
  assert.equal(early.status, 201)

  const recorded = await recordBall({
    matchId: match.id,
    inningsId: innings.id,
    batterName: 'Aryan Mehta',
    bowlerName: 'Luke Ferreira',
    runsOffBat: 1,
    source: 'SCORER',
  })
  assert.equal(recorded.lockedPredictions, 1)

  const locked = await predictionFor(firstFan.user.id, innings.id, 0)
  assert.equal(locked.status, 'LOCKED')

  const late = await secondFan.client.post(`/api/matches/${match.id}/predictions`, {
    body: { innings: 1, over: 0, bucket: '0-5' },
  })
  assert.equal(late.status, 409)
  assert.equal(late.body.code, 'OVER_LOCKED')
  assert.equal(await predictionFor(secondFan.user.id, innings.id, 0), null)
})

test('rejects duplicate predictions for the same user, match, innings and over', async () => {
  const match = await createMatch()
  const innings = await createInnings(match.id)
  const firstFan = await signupFan('duplicate', 'Duplicate Fan')
  const secondFan = await signupFan('duplicate-other', 'Other Fan')

  const initial = await firstFan.client.post(`/api/matches/${match.id}/predictions`, {
    body: { innings: 1, over: 0, bucket: '0-5' },
  })
  assert.equal(initial.status, 201)

  const duplicate = await firstFan.client.post(`/api/matches/${match.id}/predictions`, {
    body: { innings: 1, over: 0, bucket: '6-10' },
  })
  assert.equal(duplicate.status, 409)
  assert.equal(duplicate.body.code, 'PREDICTION_EXISTS')

  const otherUser = await secondFan.client.post(`/api/matches/${match.id}/predictions`, {
    body: { innings: 1, over: 0, bucket: '6-10' },
  })
  assert.equal(otherUser.status, 201)

  const stored = await prisma.prediction.findMany({
    where: { userId: firstFan.user.id, inningsId: innings.id, overNumber: 0 },
  })
  assert.equal(stored.length, 1)
  assert.equal(stored[0].optionId, '0-5')

  let uniqueError = null
  try {
    await prisma.prediction.create({
      data: {
        userId: firstFan.user.id,
        matchId: match.id,
        inningsId: innings.id,
        overNumber: 0,
        question: 'Duplicate should fail',
        optionId: '11+',
      },
    })
  } catch (error) {
    uniqueError = error
  }
  assert.ok(uniqueError)
  assert.equal(uniqueError.code, 'P2002')
})

test('awards 10 points for an exact bucket match and ranks it on the leaderboard', async () => {
  const match = await createMatch()
  const innings = await createInnings(match.id)
  const fan = await signupFan('exact', 'Exact Fan')

  const prediction = await fan.client.post(`/api/matches/${match.id}/predictions`, {
    body: { innings: 1, over: 0, bucket: '6-10' },
  })
  assert.equal(prediction.status, 201)

  await bowlOverWithRecordBall({
    matchId: match.id,
    inningsId: innings.id,
    runValues: [1, 1, 1, 2, 1, 1],
  })

  const settled = await predictionFor(fan.user.id, innings.id, 0)
  assert.equal(settled.pointsAwarded, 10)
  assert.equal(settled.status, 'WON')
  assert.ok(settled.settledAt instanceof Date)

  const score = await prisma.overScore.findUnique({
    where: { inningsId_overNumber: { inningsId: innings.id, overNumber: 0 } },
  })
  assert.equal(score.totalRuns, 7)
  assert.equal(score.bucket, '6-10')

  const leaderboard = await getLeaderboard(match.id)
  assert.equal(leaderboard.length, 1)
  assert.equal(leaderboard[0].rank, 1)
  assert.equal(leaderboard[0].userId, fan.user.id)
  assert.equal(leaderboard[0].name, 'Exact Fan')
  assert.equal(leaderboard[0].points, 10)
})

test('awards 3 points for either adjacent bucket', async () => {
  const match = await createMatch()
  const innings = await createInnings(match.id)
  const lowerFan = await signupFan('adjacent-lower', 'Lower Fan')
  const upperFan = await signupFan('adjacent-upper', 'Upper Fan')

  const lower = await lowerFan.client.post(`/api/matches/${match.id}/predictions`, {
    body: { innings: 1, over: 0, bucket: '0-5' },
  })
  assert.equal(lower.status, 201)
  const upper = await upperFan.client.post(`/api/matches/${match.id}/predictions`, {
    body: { innings: 1, over: 0, bucket: '11+' },
  })
  assert.equal(upper.status, 201)

  await bowlOverWithRecordBall({
    matchId: match.id,
    inningsId: innings.id,
    runValues: [1, 1, 1, 2, 1, 1],
  })

  const lowerPrediction = await predictionFor(lowerFan.user.id, innings.id, 0)
  const upperPrediction = await predictionFor(upperFan.user.id, innings.id, 0)
  assert.equal(lowerPrediction.pointsAwarded, 3)
  assert.equal(lowerPrediction.status, 'WON')
  assert.equal(upperPrediction.pointsAwarded, 3)
  assert.equal(upperPrediction.status, 'WON')

  const leaderboard = await getLeaderboard(match.id)
  assert.equal(leaderboard.length, 2)
  assert.deepEqual(
    leaderboard.map((entry) => entry.points).sort((a, b) => b - a),
    [3, 3],
  )
})

test('awards 0 points for a non-adjacent incorrect bucket', async () => {
  const match = await createMatch()
  const innings = await createInnings(match.id)
  const fan = await signupFan('incorrect', 'Wrong Fan')

  const prediction = await fan.client.post(`/api/matches/${match.id}/predictions`, {
    body: { innings: 1, over: 0, bucket: '0-5' },
  })
  assert.equal(prediction.status, 201)

  await bowlOverWithRecordBall({
    matchId: match.id,
    inningsId: innings.id,
    runValues: [2, 2, 2, 2, 2, 1],
  })

  const settled = await predictionFor(fan.user.id, innings.id, 0)
  assert.equal(settled.pointsAwarded, 0)
  assert.equal(settled.status, 'LOST')

  const score = await prisma.overScore.findUnique({
    where: { inningsId_overNumber: { inningsId: innings.id, overNumber: 0 } },
  })
  assert.equal(score.totalRuns, 11)
  assert.equal(score.bucket, '11+')

  const leaderboard = await getLeaderboard(match.id)
  assert.equal(leaderboard.length, 1)
  assert.equal(leaderboard[0].userId, fan.user.id)
  assert.equal(leaderboard[0].points, 0)
})

test('scoring an over is idempotent for duplicate and concurrent scoring jobs', async () => {
  const match = await createMatch()
  const innings = await createInnings(match.id)
  const admin = await signupAdmin('score-admin')
  const firstFan = await signupFan('score-first', 'First Scorer')
  const secondFan = await signupFan('score-second', 'Second Scorer')

  const firstPrediction = await firstFan.client.post(`/api/matches/${match.id}/predictions`, {
    body: { innings: 1, over: 0, bucket: '6-10' },
  })
  assert.equal(firstPrediction.status, 201)
  const secondPrediction = await secondFan.client.post(`/api/matches/${match.id}/predictions`, {
    body: { innings: 1, over: 1, bucket: '6-10' },
  })
  assert.equal(secondPrediction.status, 201)

  const runs = [1, 1, 1, 2, 1, 1]
  for (let index = 0; index < 6; index += 1) {
    await addBall({
      matchId: match.id,
      inningsId: innings.id,
      seq: index + 1,
      overNumber: 0,
      ballNumber: index + 1,
      runsOffBat: runs[index],
    })
    await addBall({
      matchId: match.id,
      inningsId: innings.id,
      seq: index + 7,
      overNumber: 1,
      ballNumber: index + 1,
      runsOffBat: runs[index],
    })
  }

  const forbidden = await firstFan.client.post(`/api/matches/${match.id}/score-over`, {
    body: { innings: 1, over: 0 },
  })
  assert.equal(forbidden.status, 403)
  assert.equal(forbidden.body.code, 'FORBIDDEN')

  const firstJob = await admin.client.post(`/api/matches/${match.id}/score-over`, {
    body: { innings: 1, over: 0 },
  })
  assert.equal(firstJob.status, 200)
  assert.equal(firstJob.body.idempotent, false)
  assert.equal(firstJob.body.totalRuns, 7)
  assert.equal(firstJob.body.bucket, '6-10')
  assert.equal(firstJob.body.predictionsScored, 1)

  const duplicateJob = await admin.client.post(`/api/matches/${match.id}/score-over`, {
    body: { innings: 1, over: 0 },
  })
  assert.equal(duplicateJob.status, 200)
  assert.equal(duplicateJob.body.idempotent, true)
  assert.equal(duplicateJob.body.predictionsScored, 0)

  const concurrentJobs = await Promise.all([
    admin.client.post(`/api/matches/${match.id}/score-over`, {
      body: { innings: 1, over: 1 },
    }),
    admin.client.post(`/api/matches/${match.id}/score-over`, {
      body: { innings: 1, over: 1 },
    }),
  ])
  for (const job of concurrentJobs) assert.equal(job.status, 200)
  assert.equal(concurrentJobs.filter((job) => job.body.idempotent === false).length, 1)
  assert.equal(concurrentJobs.filter((job) => job.body.idempotent === true).length, 1)

  const firstSettled = await predictionFor(firstFan.user.id, innings.id, 0)
  const secondSettled = await predictionFor(secondFan.user.id, innings.id, 1)
  assert.equal(firstSettled.pointsAwarded, 10)
  assert.equal(secondSettled.pointsAwarded, 10)

  const overScores = await prisma.overScore.findMany({
    where: { inningsId: innings.id },
    orderBy: { overNumber: 'asc' },
  })
  assert.equal(overScores.length, 2)
  assert.deepEqual(
    overScores.map((score) => score.overNumber),
    [0, 1],
  )

  const leaderboard = await getLeaderboard(match.id)
  assert.equal(leaderboard.length, 2)
  assert.deepEqual(
    leaderboard.map((entry) => entry.points),
    [10, 10],
  )
})
