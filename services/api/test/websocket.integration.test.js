import test, { before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { startTestServer, prisma, redis } from './helpers/server.js'
import { connectWs, waitFor } from './helpers/realtime.js'
import { hashPassword } from '../src/utils/password.js'
import { publishBallEvent } from '../src/websocket/ballEvents.js'
import { publishRealtimeMessage } from '../src/websocket/realtimeBridge.js'
import { matchRoom } from '../src/websocket/protocol.js'

const ALLOWED_ORIGIN = 'http://localhost:3000'
const PASSWORD = 'CorrectHorse42'
const TEAMS = {
  home: { id: 'ws_test_home', name: 'WS Test Meteors', shortName: 'WS Meteors', code: 'WSTH' },
  away: { id: 'ws_test_away', name: 'WS Test Dynamos', shortName: 'WS Dynamos', code: 'WSTA' },
}

let server
let emailCounter = 0

function uniqueEmail(prefix = 'ws') {
  emailCounter += 1
  return `${prefix}-${Date.now()}-${emailCounter}@example.com`
}

async function ensureTeams() {
  for (const team of Object.values(TEAMS)) {
    await prisma.team.upsert({ where: { id: team.id }, update: {}, create: team })
  }
}

async function createMatch(id, { status = 'LIVE', source = 'SIMULATOR' } = {}) {
  await ensureTeams()
  return prisma.match.create({
    data: {
      id,
      title: 'WebSocket Integration Match',
      league: 'Test League',
      stage: 'Test Stage',
      format: 'T20',
      status,
      source,
      venue: 'Test Oval',
      startAt: new Date('2026-12-22T14:00:00.000Z'),
      oversPerInnings: 20,
      homeTeamId: TEAMS.home.id,
      awayTeamId: TEAMS.away.id,
      tossWinnerTeamId: TEAMS.home.id,
      tossDecision: 'BAT',
      tossText: 'WS Test Meteors won the toss and elected to bat.',
    },
  })
}

async function createInnings(matchId) {
  return prisma.innings.create({
    data: {
      matchId,
      battingTeamId: TEAMS.home.id,
      bowlingTeamId: TEAMS.away.id,
      inningsNumber: 1,
      label: '1st innings',
      status: 'IN_PROGRESS',
      startedAt: new Date('2026-12-22T14:05:00.000Z'),
    },
  })
}

async function addBall(matchId, inningsId, seq, overrides = {}) {
  const runsOffBat = overrides.runsOffBat ?? 1
  const extras = overrides.extras ?? 0
  const extraType = overrides.extraType ?? null
  const legalDelivery = overrides.legalDelivery ?? !(extraType === 'WIDE' || extraType === 'NO_BALL')
  const ball = await prisma.ball.create({
    data: {
      matchId,
      inningsId,
      seq,
      overNumber: overrides.overNumber ?? Math.floor((seq - 1) / 6),
      ballNumber: overrides.ballNumber ?? ((seq - 1) % 6) + 1,
      batterName: overrides.batterName ?? 'Aryan Mehta',
      bowlerName: overrides.bowlerName ?? 'Luke Ferreira',
      nonStrikerName: overrides.nonStrikerName ?? 'Vikram Rao',
      runsOffBat,
      extras,
      extraType,
      totalRuns: overrides.totalRuns ?? runsOffBat + extras,
      isWicket: overrides.isWicket ?? false,
      legalDelivery,
      source: overrides.source ?? 'SIMULATOR',
      deliveredAt: new Date(Date.UTC(2026, 11, 22, 14, 10, seq)),
    },
  })
  await prisma.match.update({ where: { id: matchId }, data: { lastBallSeq: seq } })
  return ball
}

async function signupFan(prefix = 'ws-fan') {
  const client = server.createClient()
  const email = uniqueEmail(prefix)
  const response = await client.signup({ email, password: PASSWORD })
  assert.equal(response.status, 201)
  return { client, email, user: response.body.user }
}

async function issueTicket(client) {
  const response = await client.post('/api/auth/ws-ticket')
  assert.equal(response.status, 201)
  assert.equal(typeof response.body.ticket, 'string')
  return response.body.ticket
}

function connectTo(targetServer, { matchId, since, ticket }) {
  const url = `${targetServer.wsUrl}?matchId=${encodeURIComponent(matchId)}&since=${since}&ticket=${encodeURIComponent(ticket)}`
  return connectWs(url, { origin: ALLOWED_ORIGIN })
}

before(async () => {
  server = await startTestServer()
})

beforeEach(async () => {
  await server.reset()
  await prisma.match.deleteMany({ where: { id: { startsWith: 'ws_match_' } } })
})

after(async () => {
  await prisma.match.deleteMany({ where: { id: { startsWith: 'ws_match_' } } })
  await server.close()
})

test('authenticates with a single-use ticket, replays PostgreSQL balls after since and rejects URL tokens', async () => {
  const matchId = 'ws_match_replay'
  const match = await createMatch(matchId)
  const innings = await createInnings(match.id)
  await addBall(matchId, innings.id, 1, { totalRuns: 1 })
  await addBall(matchId, innings.id, 2, { totalRuns: 4, runsOffBat: 4 })
  await addBall(matchId, innings.id, 3, { runsOffBat: 0, extras: 1, extraType: 'WIDE', totalRuns: 1, legalDelivery: false })
  await addBall(matchId, innings.id, 4, { totalRuns: 6, runsOffBat: 6 })
  await addBall(matchId, innings.id, 5, { totalRuns: 2, runsOffBat: 2 })

  const fan = await signupFan('ws-replay')
  const ticket = await issueTicket(fan.client)
  const client = await connectTo(server, { matchId, since: 2, ticket })
  assert.equal(client.opened, true)

  const ready = await client.waitForType('connection.ready')
  assert.equal(ready.data.authenticated, true)
  assert.equal(ready.data.userId, fan.user.id)
  assert.equal(ready.data.role, 'FAN')
  assert.equal(ready.data.matchId, matchId)
  assert.equal(ready.data.since, 2)
  assert.equal(ready.data.state, 'CATCHING_UP')

  const complete = await client.waitForType('replay.complete')
  assert.equal(complete.data.state, 'LIVE')
  assert.equal(complete.data.replayed, 3)
  assert.equal(complete.data.lastSeq, 5)

  const balls = client.ballMessages()
  assert.deepEqual(balls.map((ball) => ball.seq), [3, 4, 5])
  const [wide, six, two] = balls
  assert.equal(wide.type, 'ball')
  assert.equal(wide.matchId, matchId)
  assert.equal(wide.innings, 1)
  assert.equal(wide.overNumber, 0)
  assert.equal(wide.ballNumber, 3)
  assert.equal(wide.totalRuns, 1)
  assert.equal(wide.isLegal, false)
  assert.equal(wide.extraType, 'WIDE')
  assert.equal(wide.replayed, true)
  assert.equal(six.totalRuns, 6)
  assert.equal(two.isLegal, true)
  assert.ok(two.deliveredAt)
  await client.close()

  // Reuse of the consumed ticket is rejected.
  const reused = await connectTo(server, { matchId, since: 0, ticket })
  assert.equal(reused.opened, false)
  assert.equal(reused.statusCode, 401)

  // Long-lived access tokens are rejected in query parameters.
  const tokenTicket = await issueTicket(fan.client)
  const withToken = await connectWs(
    `${server.wsUrl}?matchId=${matchId}&since=0&ticket=${encodeURIComponent(tokenTicket)}&access_token=${encodeURIComponent(fan.client.accessToken)}`,
    { origin: ALLOWED_ORIGIN },
  )
  assert.equal(withToken.opened, false)
  assert.equal(withToken.statusCode, 400)

  // Invalid sequence is rejected before consuming the ticket.
  const invalidSince = await connectTo(server, { matchId, since: -1, ticket: tokenTicket })
  assert.equal(invalidSince.opened, false)
  assert.equal(invalidSince.statusCode, 400)
})

test('delivers live balls published on Redis within one second and catches up after reconnect', async () => {
  const matchId = 'ws_match_live'
  const match = await createMatch(matchId)
  const innings = await createInnings(match.id)
  await addBall(matchId, innings.id, 1)
  await addBall(matchId, innings.id, 2)
  await addBall(matchId, innings.id, 3)

  const fan = await signupFan('ws-live')
  const first = await connectTo(server, { matchId, since: 0, ticket: await issueTicket(fan.client) })
  await first.waitForType('replay.complete')
  assert.deepEqual(first.ballMessages().map((ball) => ball.seq), [1, 2, 3])

  await addBall(matchId, innings.id, 4, { totalRuns: 6, runsOffBat: 6 })
  const publishedAt = Date.now()
  await publishBallEvent(redis, {
    matchId,
    source: 'SCORER',
    publishedAt,
    ball: {
      matchId,
      seq: 4,
      inningsNumber: 1,
      inningsId: innings.id,
      overNumber: 0,
      ballNumber: 4,
      totalRuns: 6,
      runsOffBat: 6,
      extras: 0,
      isLegal: true,
      isWicket: false,
      batterName: 'Aryan Mehta',
      bowlerName: 'Luke Ferreira',
      deliveredAt: new Date('2026-12-22T14:10:04.000Z').toISOString(),
    },
  })

  const live = await first.waitFor((message) => message.type === 'ball' && message.seq === 4, 1500)
  assert.equal(live.totalRuns, 6)
  assert.equal(live.isLegal, true)
  assert.equal(live.replayed, undefined)
  assert.ok(Date.now() - publishedAt < 1000)

  const stats = server.gateway.stats()
  assert.ok(stats.ballsLive >= 1)
  assert.ok(stats.deliveryLatencyMs.samples >= 1)
  assert.ok(stats.deliveryLatencyMs.last >= 0)

  await first.close()
  await waitFor(() => server.hub.stats().activeConnections === 0)

  // While disconnected, balls 5 and 6 are persisted.
  await addBall(matchId, innings.id, 5, { totalRuns: 2, runsOffBat: 2 })
  await addBall(matchId, innings.id, 6, { totalRuns: 1 })

  const second = await connectTo(server, { matchId, since: 4, ticket: await issueTicket(fan.client) })
  const complete = await second.waitForType('replay.complete')
  assert.equal(complete.data.replayed, 2)
  assert.equal(complete.data.lastSeq, 6)
  assert.deepEqual(second.ballMessages().map((ball) => ball.seq), [5, 6])
  assert.equal(second.ballMessages()[0].replayed, true)

  // Legacy simulator match.event wrapper is normalized and delivered live.
  await addBall(matchId, innings.id, 7, { totalRuns: 2, runsOffBat: 2 })
  await publishRealtimeMessage(redis, {
    room: matchRoom(matchId),
    frame: {
      type: 'match.event',
      data: {
        kind: 'ball',
        matchId,
        seq: 7,
        inningsNumber: 1,
        overNumber: 1,
        ballNumber: 1,
        totalRuns: 2,
        ball: {
          matchId,
          seq: 7,
          overNumber: 1,
          ballNumber: 1,
          totalRuns: 2,
          runsOffBat: 2,
          extras: 0,
          isLegal: true,
          isWicket: false,
          batterName: 'Aryan Mehta',
          bowlerName: 'Luke Ferreira',
        },
      },
    },
  })
  const live7 = await second.waitFor((message) => message.type === 'ball' && message.seq === 7, 1500)
  assert.equal(live7.totalRuns, 2)
  assert.equal(live7.replayed, undefined)
  await second.close()
})

test('fans out ball events across two API instances through Redis Pub/Sub', async () => {
  const matchId = 'ws_match_fanout'
  const match = await createMatch(matchId)
  const innings = await createInnings(match.id)

  const secondServer = await startTestServer({}, { manageDependencies: false })
  const fan = await signupFan('ws-fanout')
  let clientA
  let clientB
  try {
    clientA = await connectTo(server, { matchId, since: 0, ticket: await issueTicket(fan.client) })
    clientB = await connectTo(secondServer, { matchId, since: 0, ticket: await issueTicket(fan.client) })
    await Promise.all([clientA.waitForType('replay.complete'), clientB.waitForType('replay.complete')])

    await addBall(matchId, innings.id, 1, { totalRuns: 4, runsOffBat: 4 })
    const startedAt = Date.now()
    await publishBallEvent(redis, {
      matchId,
      source: 'SCORER',
      ball: {
        matchId,
        seq: 1,
        inningsNumber: 1,
        overNumber: 0,
        ballNumber: 1,
        totalRuns: 4,
        runsOffBat: 4,
        extras: 0,
        isLegal: true,
        isWicket: false,
        batterName: 'Aryan Mehta',
        bowlerName: 'Luke Ferreira',
      },
    })

    await Promise.all([
      clientA.waitFor((message) => message.type === 'ball' && message.seq === 1, 1500),
      clientB.waitFor((message) => message.type === 'ball' && message.seq === 1, 1500),
    ])
    assert.ok(Date.now() - startedAt < 1000)
    assert.equal(clientA.ballMessages()[0].totalRuns, 4)
    assert.equal(clientB.ballMessages()[0].totalRuns, 4)

    await addBall(matchId, innings.id, 2, { totalRuns: 1 })
    await publishRealtimeMessage(redis, {
      room: matchRoom(matchId),
      frame: {
        type: 'match.event',
        data: {
          kind: 'ball',
          matchId,
          seq: 2,
          inningsNumber: 1,
          overNumber: 0,
          ballNumber: 2,
          totalRuns: 1,
          ball: {
            matchId,
            seq: 2,
            overNumber: 0,
            ballNumber: 2,
            totalRuns: 1,
            runsOffBat: 1,
            extras: 0,
            isLegal: true,
            isWicket: false,
          },
        },
      },
    })
    await Promise.all([
      clientA.waitFor((message) => message.type === 'ball' && message.seq === 2, 1500),
      clientB.waitFor((message) => message.type === 'ball' && message.seq === 2, 1500),
    ])
  } finally {
    await clientA?.close()
    await clientB?.close()
    await secondServer.close()
  }
})

test('enforces ADMIN authorization for protected match actions and re-checks the session', async () => {
  const matchId = 'ws_match_actions'
  const match = await createMatch(matchId, { status: 'LIVE' })
  await createInnings(match.id)

  const fan = await signupFan('ws-actions-fan')
  const fanSocket = await connectTo(server, {
    matchId,
    since: 0,
    ticket: await issueTicket(fan.client),
  })
  await fanSocket.waitForType('replay.complete')
  fanSocket.ws.send(JSON.stringify({ type: 'action', matchId, action: 'simulate.start' }))
  const forbidden = await fanSocket.waitForType('error')
  assert.equal(forbidden.error.code, 'FORBIDDEN')

  const adminEmail = uniqueEmail('ws-actions-admin')
  const passwordHash = await hashPassword('AdminPass1234')
  const adminUser = await prisma.user.create({
    data: { email: adminEmail, name: 'WS Admin', passwordHash, role: 'ADMIN' },
  })
  const adminClient = server.createClient()
  const login = await adminClient.login({ email: adminEmail, password: 'AdminPass1234' })
  assert.equal(login.status, 200)

  const adminSocket = await connectTo(server, {
    matchId,
    since: 0,
    ticket: await issueTicket(adminClient),
  })
  await adminSocket.waitForType('replay.complete')
  adminSocket.ws.send(JSON.stringify({ type: 'action', matchId, action: 'simulate.stop' }))
  const result = await adminSocket.waitForType('action.result')
  assert.equal(result.data.action, 'simulate.stop')
  assert.equal(result.data.matchId, matchId)
  assert.equal(result.data.result.ok, true)

  // Revoking the session invalidates protected actions immediately.
  await prisma.authSession.updateMany({
    where: { userId: adminUser.id, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: 'test_revoke' },
  })
  adminSocket.ws.send(JSON.stringify({ type: 'action', matchId, action: 'simulate.start' }))
  const revoked = await adminSocket.waitForType('error', (message) => message.error.code === 'SESSION_INVALID')
  assert.equal(revoked.error.code, 'SESSION_INVALID')

  await fanSocket.close()
  await adminSocket.close()
})
