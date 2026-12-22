import './setup-env.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { WebSocket } from 'ws'
import { env } from '../src/config/env.js'
import { createBallEventPublisher, createBallHistoryLoader } from '../src/websocket/ballEvents.js'
import { attachConnection } from '../src/websocket/connection.js'
import { createHub } from '../src/websocket/hub.js'
import { createRealtimeMetrics } from '../src/websocket/metrics.js'
import { matchRoom } from '../src/websocket/protocol.js'
import { createRealtimeBridge, publishRealtimeMessage } from '../src/websocket/realtimeBridge.js'
import {
  connectWs,
  createAuthAuthority,
  createFakeLogger,
  createFakeSocket,
  createHistoryStore,
  createInMemoryRedisBus,
  makeBall,
  startRealtimeGateway,
  waitFor,
} from './helpers/realtime.js'

const MATCH_1 = 'match_unit_1'

test('ticket auth is single-use and rejects tokens, invalid params and expired tickets without logging secrets', async (t) => {
  const authority = createAuthAuthority()
  const fan = authority.addSession({ userId: 'fan_auth_1', role: 'FAN' })
  const history = createHistoryStore()
  const server = await startRealtimeGateway({ authority, history })
  t.after(() => server.close())

  const ticket = authority.issue(fan)
  const validUrl = `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(ticket)}`
  const client = await connectWs(validUrl)
  assert.equal(client.opened, true)

  const ready = await client.waitForType('connection.ready')
  assert.equal(ready.data.authenticated, true)
  assert.equal(ready.data.userId, 'fan_auth_1')
  assert.equal(ready.data.role, 'FAN')
  assert.equal(ready.data.matchId, MATCH_1)
  assert.equal(ready.data.since, 0)
  assert.equal(ready.data.state, 'CATCHING_UP')
  await client.waitForType('replay.complete')
  await client.close()

  const reused = await connectWs(validUrl)
  assert.equal(reused.opened, false)
  assert.equal(reused.statusCode, 401)

  const noTicket = await connectWs(`${server.wsUrl}?matchId=${MATCH_1}&since=0`)
  assert.equal(noTicket.opened, false)
  assert.equal(noTicket.statusCode, 401)

  const invalidTicket = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${'A'.repeat(43)}`,
  )
  assert.equal(invalidTicket.opened, false)
  assert.equal(invalidTicket.statusCode, 401)

  const expiredTicket = authority.issue(fan, { ttlMs: -1 })
  const expired = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(expiredTicket)}`,
  )
  assert.equal(expired.opened, false)
  assert.equal(expired.statusCode, 401)

  // Long-lived access/refresh tokens in the URL are rejected outright.
  const untouchedTicket = authority.issue(fan)
  for (const key of ['access_token', 'token', 'refresh_token']) {
    const forbidden = await connectWs(
      `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(untouchedTicket)}&${key}=${'z'.repeat(40)}`,
    )
    assert.equal(forbidden.opened, false)
    assert.equal(forbidden.statusCode, 400, `${key} should be rejected`)
  }

  // A Bearer access token header without a ticket is not accepted.
  const bearerOnly = await connectWs(`${server.wsUrl}?matchId=${MATCH_1}&since=0`, {
    headers: { Authorization: `Bearer ${'x'.repeat(40)}` },
  })
  assert.equal(bearerOnly.opened, false)
  assert.equal(bearerOnly.statusCode, 401)

  // Parse failures do not consume the ticket.
  for (const query of ['matchId=bad%20id', 'matchId=ok&since=abc', 'matchId=ok&since=-1', 'matchId=ok&since=99999999999']) {
    const invalid = await connectWs(
      `${server.wsUrl}?${query}&ticket=${encodeURIComponent(untouchedTicket)}`,
    )
    assert.equal(invalid.opened, false)
    assert.equal(invalid.statusCode, 400, query)
  }

  const stillValid = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(untouchedTicket)}`,
  )
  assert.equal(stillValid.opened, true)
  await stillValid.waitForType('replay.complete')
  await stillValid.close()

  const logged = JSON.stringify(server.logger.entries)
  assert.equal(logged.includes(ticket), false, 'ticket value must never be logged')
  assert.equal(logged.includes(untouchedTicket), false, 'ticket value must never be logged')
  assert.equal(logged.includes(expiredTicket), false, 'ticket value must never be logged')
  assert.equal(logged.includes(validUrl), false, 'ticket-bearing URL must never be logged')
})

test('ticket store outage rejects the upgrade with 503', async () => {
  const authority = createAuthAuthority()
  const fan = authority.addSession()
  const ticket = authority.issue(fan)
  const server = await startRealtimeGateway({
    authority,
    ticketConsumer: async () => {
      const error = new Error('ticket store unavailable')
      error.status = 503
      error.code = 'TICKET_STORE_UNAVAILABLE'
      throw error
    },
  })
  try {
    const client = await connectWs(
      `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(ticket)}`,
    )
    assert.equal(client.opened, false)
    assert.equal(client.statusCode, 503)
  } finally {
    await server.close()
  }
})

test('replays missed balls in order while buffering live events, deduplicates and then transitions to LIVE', async (t) => {
  const authority = createAuthAuthority()
  const fan = authority.addSession()
  const history = createHistoryStore()
  history.addBalls(MATCH_1, [1, 2, 3, 4].map((seq) => makeBall(MATCH_1, seq)))
  const server = await startRealtimeGateway({
    authority,
    history,
    gatewayOptions: { reorderWaitMs: 15 },
  })
  t.after(() => server.close())

  const block = history.blockNextLoad()
  const ticket = authority.issue(fan)
  const client = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=2&ticket=${encodeURIComponent(ticket)}`,
  )
  assert.equal(client.opened, true)
  const ready = await client.waitForType('connection.ready')
  assert.equal(ready.data.state, 'CATCHING_UP')

  await block.started
  assert.equal(server.hub.stats().connectionsCatchingUp, 1)

  // Live events arrive while the history query is in flight. Includes a
  // duplicate of a historical ball, an already-delivered seq, and a gap.
  server.publishBall(MATCH_1, makeBall(MATCH_1, 6))
  server.publishBall(MATCH_1, makeBall(MATCH_1, 3))
  server.publishBall(MATCH_1, makeBall(MATCH_1, 5))
  server.publishBall(MATCH_1, makeBall(MATCH_1, 4))
  server.publishBall(MATCH_1, makeBall(MATCH_1, 7))

  block.release()
  const complete = await client.waitForType('replay.complete')
  assert.equal(complete.data.state, 'LIVE')
  assert.equal(complete.data.since, 2)
  assert.equal(complete.data.lastSeq, 7)
  assert.equal(complete.data.replayed, 2)
  assert.equal(complete.data.buffered, 3)

  assert.deepEqual(
    client.ballMessages().map((ball) => ball.seq),
    [3, 4, 5, 6, 7],
  )
  for (const ball of client.ballMessages()) {
    assert.equal(ball.type, 'ball')
    assert.equal(ball.matchId, MATCH_1)
    assert.equal(ball.innings, 1)
    assert.equal(typeof ball.overNumber, 'number')
    assert.equal(typeof ball.ballNumber, 'number')
    assert.equal(typeof ball.totalRuns, 'number')
    assert.equal(typeof ball.isLegal, 'boolean')
  }
  assert.equal(client.ballMessages()[0].replayed, true)
  assert.equal(client.ballMessages()[2].replayed, undefined)

  await waitFor(() => server.gateway.stats().connectionsLive === 1)

  // Normal live delivery.
  server.publishBall(MATCH_1, makeBall(MATCH_1, 8))
  const live8 = await client.waitFor((message) => message.type === 'ball' && message.seq === 8)
  assert.equal(live8.matchId, MATCH_1)

  // Duplicate and late events are dropped; a small gap is reordered.
  server.publishBall(MATCH_1, makeBall(MATCH_1, 7))
  server.publishBall(MATCH_1, makeBall(MATCH_1, 10))
  server.publishBall(MATCH_1, makeBall(MATCH_1, 9))
  await client.waitForCount((message) => message.type === 'ball', 8)
  await client.settle(40)

  assert.deepEqual(
    client.ballMessages().map((ball) => ball.seq),
    [3, 4, 5, 6, 7, 8, 9, 10],
  )

  const stats = server.gateway.stats()
  assert.equal(stats.activeConnections, 1)
  assert.equal(stats.connectionsLive, 1)
  assert.equal(stats.connectionsCatchingUp, 0)
  assert.equal(stats.ballsReplayed, 2)
  assert.ok(stats.duplicatesDropped >= 3)
  assert.ok(stats.deliveryLatencyMs.samples >= 1)
  assert.ok(stats.replayDurationMs.samples >= 1)
})

test('history loader pages PostgreSQL rows ascending and deduplicates by sequence', async () => {
  const rows = [1, 2, 3, 4, 5, 6, 7].map((seq) => ({
    id: `ball_${seq}`,
    matchId: 'match_page',
    inningsId: 'innings_1',
    seq,
    overNumber: Math.floor((seq - 1) / 6),
    ballNumber: ((seq - 1) % 6) + 1,
    batterName: 'Aryan Mehta',
    bowlerName: 'Luke Ferreira',
    nonStrikerName: 'Vikram Rao',
    runsOffBat: seq === 2 ? 0 : 1,
    extras: seq === 2 ? 1 : 0,
    extraType: seq === 2 ? 'WIDE' : null,
    totalRuns: 1,
    isWicket: false,
    legalDelivery: seq !== 2,
    source: 'SIMULATOR',
    deliveredAt: new Date(Date.UTC(2026, 11, 22, 14, 0, seq)),
    createdAt: new Date(Date.UTC(2026, 11, 22, 14, 0, seq)),
    innings: { inningsNumber: 1 },
    wicket: null,
  }))
  // Duplicate seq row behaves like defensive dedupe.
  rows.push({ ...rows[1] })

  const queries = []
  const fakePrisma = {
    ball: {
      findMany: async ({ where, orderBy, take }) => {
        queries.push({ where, orderBy, take })
        return rows
          .filter((row) => row.matchId === where.matchId && row.seq > where.seq.gt)
          .sort((left, right) => left.seq - right.seq)
          .slice(0, take)
      },
    },
  }

  const loader = createBallHistoryLoader({ prisma: fakePrisma, pageSize: 3 })
  const frames = await loader('match_page', 1)

  assert.deepEqual(frames.map((frame) => frame.seq), [2, 3, 4, 5, 6, 7])
  assert.equal(queries.length, 3)
  assert.equal(frames[0].type, 'ball')
  assert.equal(frames[0].matchId, 'match_page')
  assert.equal(frames[0].isLegal, false)
  assert.equal(frames[0].extraType, 'WIDE')
  assert.equal(frames[0].innings, 1)
  assert.equal(frames[1].overNumber, 0)
  assert.equal(frames.at(-1).seq, 7)
})

test('reconnect catches up missed balls and live events arriving during catch-up without duplicates', async (t) => {
  const authority = createAuthAuthority()
  const fan = authority.addSession()
  const history = createHistoryStore()
  history.addBalls(MATCH_1, [1, 2, 3].map((seq) => makeBall(MATCH_1, seq)))
  const server = await startRealtimeGateway({ authority, history })
  t.after(() => server.close())

  // First connection receives 1..3 and disconnects.
  const firstTicket = authority.issue(fan)
  const first = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(firstTicket)}`,
  )
  await first.waitForType('replay.complete')
  assert.deepEqual(first.ballMessages().map((ball) => ball.seq), [1, 2, 3])
  await first.close()
  await waitFor(() => server.hub.stats().activeConnections === 0)

  // While offline, balls 4 and 5 are persisted.
  history.addBalls(MATCH_1, [makeBall(MATCH_1, 4), makeBall(MATCH_1, 5)])

  const block = history.blockNextLoad()
  const secondTicket = authority.issue(fan)
  const second = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=3&ticket=${encodeURIComponent(secondTicket)}`,
  )
  await block.started
  // Ball 6 lands in PostgreSQL while the replay query is paused, and live
  // events 7/8 + a duplicate 5 arrive over Redis.
  history.addBall(MATCH_1, makeBall(MATCH_1, 6))
  server.publishBall(MATCH_1, makeBall(MATCH_1, 7))
  server.publishBall(MATCH_1, makeBall(MATCH_1, 8))
  server.publishBall(MATCH_1, makeBall(MATCH_1, 5))
  block.release()

  const complete = await second.waitForType('replay.complete')
  assert.equal(complete.data.lastSeq, 8)
  assert.equal(complete.data.replayed, 3)
  assert.equal(complete.data.buffered, 2)
  assert.deepEqual(second.ballMessages().map((ball) => ball.seq), [4, 5, 6, 7, 8])

  server.publishBall(MATCH_1, makeBall(MATCH_1, 9))
  await second.waitFor((message) => message.type === 'ball' && message.seq === 9)
  await second.close()
  await waitFor(() => server.hub.stats().activeConnections === 0)

  // Reconnecting with the latest seq yields no duplicate replay.
  const thirdTicket = authority.issue(fan)
  const third = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=8&ticket=${encodeURIComponent(thirdTicket)}`,
  )
  const thirdComplete = await third.waitForType('replay.complete')
  assert.equal(thirdComplete.data.replayed, 0)
  assert.equal(thirdComplete.data.lastSeq, 8)
  assert.deepEqual(third.ballMessages().map((ball) => ball.seq), [])
  await third.close()
})

test('two gateway instances fan out ball events through shared Redis Pub/Sub', async (t) => {
  const bus = createInMemoryRedisBus()
  const authority = createAuthAuthority()
  const fan = authority.addSession({ userId: 'fan_fanout' })

  const hubA = createHub()
  const hubB = createHub()
  const metricsA = createRealtimeMetrics()
  const metricsB = createRealtimeMetrics()
  const bridgeA = createRealtimeBridge({ hub: hubA, subscriber: bus.createSubscriber() })
  const bridgeB = createRealtimeBridge({ hub: hubB, subscriber: bus.createSubscriber() })
  await bridgeA.start()
  await bridgeB.start()
  await Promise.all([bridgeA.ready, bridgeB.ready])

  const serverA = await startRealtimeGateway({
    authority,
    hub: hubA,
    metrics: metricsA,
    history: createHistoryStore(),
    gatewayOptions: { realtimeReady: bridgeA.ready },
  })
  const serverB = await startRealtimeGateway({
    authority,
    hub: hubB,
    metrics: metricsB,
    history: createHistoryStore(),
    gatewayOptions: { realtimeReady: bridgeB.ready },
  })
  t.after(async () => {
    await serverA.close()
    await serverB.close()
    await bridgeA.stop()
    await bridgeB.stop()
  })

  const ticketA = authority.issue(fan)
  const ticketB = authority.issue(fan)
  const clientA = await connectWs(
    `${serverA.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(ticketA)}`,
  )
  const clientB = await connectWs(
    `${serverB.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(ticketB)}`,
  )
  await Promise.all([clientA.waitForType('replay.complete'), clientB.waitForType('replay.complete')])

  // Canonical ball frame published by the shared ball publisher.
  const ballPublisher = createBallEventPublisher({ redis: bus.publisher })
  await ballPublisher.publishBall({
    matchId: MATCH_1,
    ball: makeBall(MATCH_1, 1, { totalRuns: 4, isLegal: true }),
    source: 'SIMULATOR',
  })

  // Legacy simulator match.event wrapper is normalized onto the same frame.
  await publishRealtimeMessage(bus.publisher, {
    room: matchRoom(MATCH_1),
    frame: {
      type: 'match.event',
      data: {
        kind: 'ball',
        matchId: MATCH_1,
        seq: 2,
        inningsNumber: 1,
        overNumber: 0,
        ballNumber: 2,
        totalRuns: 6,
        ball: {
          matchId: MATCH_1,
          seq: 2,
          overNumber: 0,
          ballNumber: 2,
          totalRuns: 6,
          runsOffBat: 6,
          extras: 0,
          isLegal: true,
          isWicket: false,
          batterName: 'Aryan Mehta',
          bowlerName: 'Luke Ferreira',
        },
      },
    },
  })

  // Malformed and cross-match frames are ignored without breaking delivery.
  await bus.publisher.publish(env.ws.realtimeChannel, 'not-json')
  await bus.publisher.publish(
    env.ws.realtimeChannel,
    JSON.stringify({ room: 'match:other', frame: { type: 'ball', matchId: MATCH_1, seq: 99 } }),
  )

  await ballPublisher.publishBall({ matchId: MATCH_1, ball: makeBall(MATCH_1, 3) })

  const startedAt = Date.now()
  for (const client of [clientA, clientB]) {
    await client.waitFor((message) => message.type === 'ball' && message.seq === 3)
  }
  assert.ok(Date.now() - startedAt < 1000, 'fan-out delivery stays well under one second')

  for (const client of [clientA, clientB]) {
    assert.deepEqual(client.ballMessages().map((ball) => ball.seq), [1, 2, 3])
    assert.equal(client.ballMessages()[0].totalRuns, 4)
    assert.equal(client.ballMessages()[1].isLegal, true)
  }
  assert.ok(metricsA.snapshot().deliveryLatencyMs.samples >= 3)
  assert.ok(metricsB.snapshot().deliveryLatencyMs.samples >= 3)
  assert.ok(bus.published.length >= 5)
})

test('protected match actions require an active ADMIN session and re-check the database role', async (t) => {
  const authority = createAuthAuthority()
  const fan = authority.addSession({ userId: 'fan_actions', role: 'FAN' })
  const admin = authority.addSession({ userId: 'admin_actions', role: 'ADMIN' })
  const server = await startRealtimeGateway({ authority })
  t.after(() => server.close())

  const fanClient = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(authority.issue(fan))}`,
  )
  await fanClient.waitForType('replay.complete')
  fanClient.ws.send(JSON.stringify({ type: 'action', matchId: MATCH_1, action: 'simulate.start' }))
  const forbidden = await fanClient.waitForType('error')
  assert.equal(forbidden.error.code, 'FORBIDDEN')
  assert.equal(server.actionCalls.length, 0)

  const adminClient = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(authority.issue(admin))}`,
  )
  await adminClient.waitForType('replay.complete')
  adminClient.ws.send(JSON.stringify({ type: 'action', matchId: MATCH_1, action: 'simulate.start' }))
  const result = await adminClient.waitForType('action.result')
  assert.equal(result.data.action, 'simulate.start')
  assert.equal(result.data.matchId, MATCH_1)
  assert.equal(server.actionCalls.length, 1)
  assert.equal(server.actionCalls[0].auth.userId, 'admin_actions')

  adminClient.ws.send(
    JSON.stringify({ type: 'action', matchId: MATCH_1, action: 'simulate', payload: { action: 'stop' } }),
  )
  const secondResult = await adminClient.waitForType('action.result', (message) => message.data.action === 'simulate.stop')
  assert.equal(secondResult.data.result.ok, true)
  assert.equal(server.actionCalls[1].action, 'simulate.stop')

  // Demoting the session in the DB revokes the privilege immediately, even
  // though the ticket/connection was created while the user was an admin.
  authority.setRole(admin.sessionId, 'FAN')
  adminClient.ws.send(JSON.stringify({ type: 'action', matchId: MATCH_1, action: 'simulate.reset' }))
  const demoted = await adminClient.waitForType('error')
  assert.equal(demoted.error.code, 'FORBIDDEN')
  assert.equal(server.actionCalls.length, 2)

  // Revoking the session invalidates protected actions on the live socket.
  authority.setRole(admin.sessionId, 'ADMIN')
  authority.revoke(admin.sessionId)
  adminClient.ws.send(JSON.stringify({ type: 'action', matchId: MATCH_1, action: 'simulate.reset' }))
  const revoked = await adminClient.waitForType('error', (message) => message.error.code === 'SESSION_INVALID')
  assert.equal(revoked.error.code, 'SESSION_INVALID')
  assert.equal(server.actionCalls.length, 2)

  const stats = server.gateway.stats()
  assert.ok(stats.actionsRejected >= 3)
  assert.equal(stats.actionsAuthorized, 2)
})

test('handles malformed frames, binary messages, oversized payloads and client pings', async (t) => {
  const authority = createAuthAuthority()
  const fan = authority.addSession()
  const server = await startRealtimeGateway({
    authority,
    gatewayOptions: { maxMalformedMessages: 5, maxMessageBytes: 512 },
  })
  t.after(() => server.close())

  const client = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(authority.issue(fan))}`,
  )
  await client.waitForType('replay.complete')

  client.ws.send('not json')
  const invalidJson = await client.waitForType('error')
  assert.equal(invalidJson.error.code, 'INVALID_JSON')

  client.ws.send(Buffer.from([1, 2, 3]))
  const binary = await client.waitForType('error', (message) => message.error.code === 'INVALID_MESSAGE')
  assert.equal(binary.error.code, 'INVALID_MESSAGE')

  client.ws.send(JSON.stringify({ type: 'subscribe', matchId: 'bad id!' }))
  await client.waitForType('error', (message) => message.error.message.includes('malformed') || message.error.code === 'INVALID_MESSAGE')

  client.ws.send(JSON.stringify({ type: 'ping' }))
  const pong = await client.waitForType('pong')
  assert.equal(typeof pong.data.serverTime, 'string')

  client.ws.send('{')
  client.ws.send('{')
  const closed = await client.closed
  assert.equal(closed.code, 1008)
  assert.equal(server.gateway.stats().malformedMessages, 4)
  assert.equal(server.gateway.stats().binaryMessages, 1)

  // Oversized frames are rejected by the ws maxPayload guard (1009).
  const largeClient = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(authority.issue(fan))}`,
  )
  await largeClient.waitForType('replay.complete')
  largeClient.ws.send(JSON.stringify({ type: 'ping', pad: 'x'.repeat(1200) }))
  const largeClosed = await largeClient.closed
  assert.ok([1009, 1006].includes(largeClosed.code), `expected 1009/1006, got ${largeClosed.code}`)
})

test('heartbeat terminates unresponsive sockets and keeps healthy clients alive', async (t) => {
  const authority = createAuthAuthority()
  const fan = authority.addSession()
  const server = await startRealtimeGateway({
    authority,
    gatewayOptions: { heartbeatIntervalMs: 40 },
  })
  t.after(() => server.close())

  const healthy = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(authority.issue(fan))}`,
  )
  const dead = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(authority.issue(fan))}`,
    { autoPong: false },
  )
  await Promise.all([healthy.waitForType('replay.complete'), dead.waitForType('replay.complete')])

  const deadClosed = await Promise.race([
    dead.closed,
    new Promise((resolve) => setTimeout(() => resolve(null), 1000)),
  ])
  assert.ok(deadClosed, 'unresponsive socket is terminated by heartbeat')
  assert.equal(healthy.ws.readyState, WebSocket.OPEN)

  healthy.ws.send(JSON.stringify({ type: 'ping' }))
  const pong = await healthy.waitForType('pong')
  assert.equal(pong.type, 'pong')
  await healthy.close()
})

test('enforces global and per-IP connection limits and releases slots after close', async (t) => {
  const authority = createAuthAuthority()
  const fan = authority.addSession()
  const server = await startRealtimeGateway({
    authority,
    gatewayOptions: { maxConnections: 1, maxConnectionsPerIp: 1 },
  })
  t.after(() => server.close())

  const first = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(authority.issue(fan))}`,
  )
  assert.equal(first.opened, true)
  await first.waitForType('replay.complete')

  const second = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(authority.issue(fan))}`,
  )
  assert.equal(second.opened, false)
  assert.equal(second.statusCode, 503)

  await first.close()
  await waitFor(() => server.gateway.stats().reservedSlots === 0)

  const third = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(authority.issue(fan))}`,
  )
  assert.equal(third.opened, true)
  await third.waitForType('replay.complete')
  await third.close()
})

test('backpressure drops live frames and closes slow clients; replay buffer overflow closes the socket', async (t) => {
  const hub = createHub()
  const metrics = createRealtimeMetrics()
  const socket = createFakeSocket()
  const logger = createFakeLogger()

  attachConnection(socket, {
    hub,
    auth: { userId: 'fan_bp', role: 'FAN', sessionId: 'sess_bp' },
    logger,
    metrics,
    params: { matchId: 'match_bp', since: 0 },
    options: {
      loadBallsSince: async () => [],
      verifySession: async () => ({ userId: 'fan_bp', role: 'FAN', sessionId: 'sess_bp' }),
      maxBufferedBytes: 100,
      maxBufferedEvents: 50,
      slowClientCloseMs: 30,
      reorderWaitMs: 5,
    },
  })

  await waitFor(() => socket.sent.some((payload) => JSON.parse(payload).type === 'replay.complete'))
  const sentBefore = socket.sent.length

  socket.bufferedAmount = 500
  hub.broadcast(matchRoom('match_bp'), makeBall('match_bp', 1), { publishedAt: Date.now() - 10 })
  assert.equal(socket.sent.length, sentBefore, 'ball frame is dropped while backpressured')
  assert.equal(metrics.counters.backpressureDrops, 1)

  await waitFor(() => socket.closedWith?.code === 1013)
  assert.equal(socket.closedWith.code, 1013)
  assert.equal(metrics.counters.slowClientsClosed, 1)
  assert.equal(hub.stats().activeConnections, 0)

  // Replay buffer overflow during catch-up.
  const hub2 = createHub()
  const metrics2 = createRealtimeMetrics()
  const socket2 = createFakeSocket()
  const history = createHistoryStore()
  const block = history.blockNextLoad()
  attachConnection(socket2, {
    hub: hub2,
    auth: { userId: 'fan_bp2', role: 'FAN', sessionId: 'sess_bp2' },
    logger: createFakeLogger(),
    metrics: metrics2,
    params: { matchId: 'match_bp2', since: 0 },
    options: {
      loadBallsSince: history.loadBallsSince,
      verifySession: async () => ({ userId: 'fan_bp2', role: 'FAN', sessionId: 'sess_bp2' }),
      maxBufferedBytes: 5000,
      maxBufferedEvents: 3,
      slowClientCloseMs: 100,
      reorderWaitMs: 5,
    },
  })

  await block.started
  for (let seq = 1; seq <= 5; seq += 1) {
    hub2.broadcast(matchRoom('match_bp2'), makeBall('match_bp2', seq), { publishedAt: Date.now() })
  }
  block.release()

  assert.equal(socket2.closedWith?.code, 1013)
  assert.ok(metrics2.counters.bufferedOverflows >= 1)
  assert.equal(hub2.stats().activeConnections, 0)
})

test('graceful shutdown sends 1001, rejects new upgrades with 503 and clears connections', async () => {
  const authority = createAuthAuthority()
  const fan = authority.addSession()
  const server = await startRealtimeGateway({ authority })
  const client = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(authority.issue(fan))}`,
  )
  await client.waitForType('replay.complete')

  const closing = server.gateway.close({ graceMs: 300 })
  const rejected = await connectWs(
    `${server.wsUrl}?matchId=${MATCH_1}&since=0&ticket=${encodeURIComponent(authority.issue(fan))}`,
  )
  assert.equal(rejected.opened, false)
  assert.equal(rejected.statusCode, 503)

  await closing
  const closed = await client.closed
  assert.equal(closed.code, 1001)
  assert.equal(server.gateway.stats().activeConnections, 0)
  assert.equal(server.gateway.stats().acceptingConnections, false)
  await new Promise((resolve) => server.server.close(() => resolve()))
})
