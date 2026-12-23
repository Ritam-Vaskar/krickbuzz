import test, { before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { startTestServer, prisma, redis } from './helpers/server.js'
import { connectWs, makeBall } from './helpers/realtime.js'
import { createModerationService } from '../src/services/moderation.service.js'
import { publishBallEvent } from '../src/websocket/ballEvents.js'
import { publishChatMessage } from '../src/websocket/chatEvents.js'

const PASSWORD = 'CorrectHorse42'
const ALLOWED_ORIGIN = 'http://localhost:3000'

const TEAMS = {
  home: { id: 'chat_team_home', name: 'Chat Test Meteors', shortName: 'Chat Meteors', code: 'CTH' },
  away: { id: 'chat_team_away', name: 'Chat Test Dynamos', shortName: 'Chat Dynamos', code: 'CTA' },
}

const silentLog = { debug() {}, info() {}, warn() {}, error() {} }
const moderatorCalls = []

const fakeModerator = {
  async classifyMessage({ text }) {
    moderatorCalls.push(text)
    if (text.includes('contextual-abuse-trigger')) {
      return { decision: 'BLOCK', category: 'HARASSMENT', reason: 'test_contextual_abuse' }
    }
    if (text.includes('provider-down-trigger')) {
      throw new Error('simulated moderation gateway outage')
    }
    return { decision: 'ALLOW', category: 'NONE' }
  },
}

const moderationService = createModerationService({ moderator: fakeModerator, log: silentLog })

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

async function createMatch(id, { status = 'LIVE' } = {}) {
  await ensureTeams()
  return prisma.match.create({
    data: {
      id,
      title: 'Chat Test Match',
      league: 'Test League',
      format: 'T20',
      status,
      source: 'SIMULATOR',
      venue: 'Test Oval',
      startAt: new Date('2026-12-22T14:00:00.000Z'),
      oversPerInnings: 20,
      homeTeamId: TEAMS.home.id,
      awayTeamId: TEAMS.away.id,
    },
  })
}

async function signupFan(prefix, name = 'Chat Fan') {
  const client = server.createClient()
  const email = uniqueEmail(prefix)
  const response = await client.signup({ name, email, password: PASSWORD })
  assert.equal(response.status, 201, `signup failed: ${JSON.stringify(response.body)}`)
  return { client, user: response.body.user, email }
}

async function issueTicket(client) {
  const response = await client.post('/api/auth/ws-ticket')
  assert.equal(response.status, 201)
  return response.body.ticket
}

function connectMatch(targetServer, { matchId, ticket }) {
  const url = `${targetServer.wsUrl}?matchId=${encodeURIComponent(matchId)}&since=0&ticket=${encodeURIComponent(ticket)}`
  return connectWs(url, { origin: ALLOWED_ORIGIN })
}

before(async () => {
  server = await startTestServer({}, { appOptions: { moderationService } })
})

beforeEach(async () => {
  await server.reset()
  moderatorCalls.length = 0
  await prisma.chatMessage.deleteMany({})
  await prisma.match.deleteMany({ where: { id: { startsWith: 'chat_match_' } } })
  await prisma.team.deleteMany({ where: { id: { startsWith: 'chat_team_' } } })
})

after(async () => {
  await prisma.chatMessage.deleteMany({})
  await prisma.match.deleteMany({ where: { id: { startsWith: 'chat_match_' } } })
  await prisma.team.deleteMany({ where: { id: { startsWith: 'chat_team_' } } })
  await server.close()
})

test('requires authentication and validates chat message payloads', async () => {
  const match = await createMatch('chat_match_auth')
  const anonymous = server.createClient()

  const unauthenticated = await anonymous.post(`/api/matches/${match.id}/chat`, {
    body: { text: 'What a brilliant six!' },
  })
  assert.equal(unauthenticated.status, 401)
  assert.equal(unauthenticated.body.code, 'UNAUTHENTICATED')

  const fan = await signupFan('chat-auth', 'Auth Fan')
  const path = `/api/matches/${match.id}/chat`

  const tooLong = await fan.client.post(path, { body: { text: 'a'.repeat(241) } })
  assert.equal(tooLong.status, 400)
  assert.equal(tooLong.body.code, 'VALIDATION_ERROR')

  const empty = await fan.client.post(path, { body: { text: '   ' } })
  assert.equal(empty.status, 400)
  assert.equal(empty.body.code, 'VALIDATION_ERROR')

  const extraField = await fan.client.post(path, {
    body: { text: 'Great over', moderationStatus: 'APPROVED', userId: 'someone-else' },
  })
  assert.equal(extraField.status, 400)
  assert.equal(extraField.body.code, 'VALIDATION_ERROR')

  assert.equal(await prisma.chatMessage.count({ where: { matchId: match.id } }), 0)
  assert.equal(moderatorCalls.length, 0)
})

test('stores allowed messages, returns safe chat history and keeps moderation metadata private', async () => {
  const match = await createMatch('chat_match_allowed')
  const fan = await signupFan('chat-allowed', 'Aarav Fan')
  const other = await signupFan('chat-other', 'Meera Fan')
  const path = `/api/matches/${match.id}/chat`

  const first = await fan.client.post(path, { body: { text: 'What a brilliant six!' } })
  assert.equal(first.status, 201)
  const message = first.body.message
  assert.equal(message.text, 'What a brilliant six!')
  assert.equal(message.matchId, match.id)
  assert.equal(message.author, 'Aarav Fan')
  assert.equal(message.authorId, fan.user.id)
  assert.equal(message.initials, 'AF')
  assert.ok(['lime', 'ice', 'ember'].includes(message.tone))
  assert.equal(message.mine, true)
  assert.equal(typeof message.at, 'string')
  assert.equal(typeof message.createdAt, 'string')

  const firstRaw = JSON.stringify(first.body)
  assert.doesNotMatch(firstRaw, /moderation/i)
  assert.doesNotMatch(firstRaw, /APPROVED/)

  const stored = await prisma.chatMessage.findUnique({ where: { id: message.id } })
  assert.ok(stored)
  assert.equal(stored.body, 'What a brilliant six!')
  assert.equal(stored.moderationStatus, 'APPROVED')
  assert.ok(stored.moderatedAt instanceof Date)
  assert.equal(stored.moderationReason, null)
  assert.equal(moderatorCalls.length, 1)

  const second = await other.client.post(path, { body: { text: 'Tight over from the bowler.' } })
  assert.equal(second.status, 201)

  const historyAnon = await server.createClient().get(path)
  assert.equal(historyAnon.status, 200)
  assert.deepEqual(
    historyAnon.body.messages.map((item) => item.text),
    ['What a brilliant six!', 'Tight over from the bowler.'],
  )
  assert.ok(historyAnon.body.messages.every((item) => item.mine === false))
  const historyRaw = JSON.stringify(historyAnon.body)
  assert.doesNotMatch(historyRaw, /moderation/i)
  assert.doesNotMatch(historyRaw, /APPROVED/)

  const historyMine = await fan.client.get(path)
  assert.equal(historyMine.status, 200)
  assert.equal(historyMine.body.messages[0].mine, true)
  assert.equal(historyMine.body.messages[1].mine, false)

  const limited = await server.createClient().get(`${path}?limit=1`)
  assert.equal(limited.status, 200)
  assert.equal(limited.body.messages.length, 1)
  assert.equal(limited.body.messages[0].text, 'Tight over from the bowler.')

  const invalidLimit = await server.createClient().get(`${path}?limit=0`)
  assert.equal(invalidLimit.status, 400)
  assert.equal(invalidLimit.body.code, 'VALIDATION_ERROR')

  const missing = await server.createClient().get('/api/matches/chat_match_missing/chat')
  assert.equal(missing.status, 404)
  assert.equal(missing.body.code, 'MATCH_NOT_FOUND')

  const completed = await createMatch('chat_match_completed', { status: 'COMPLETED' })
  const closed = await fan.client.post(`/api/matches/${completed.id}/chat`, {
    body: { text: 'One last cheer' },
  })
  assert.equal(closed.status, 409)
  assert.equal(closed.body.code, 'CHAT_CLOSED')
})

test('blocks locally abusive and AI-flagged contextual messages with 422 without storing or broadcasting', async () => {
  const match = await createMatch('chat_match_blocked')
  const fan = await signupFan('chat-blocked', 'Blocked Fan')
  const socket = await connectMatch(server, {
    matchId: match.id,
    ticket: await issueTicket(fan.client),
  })
  await socket.waitForType('replay.complete')
  const path = `/api/matches/${match.id}/chat`

  const localBlocked = await fan.client.post(path, { body: { text: 'You are a fucking idiot' } })
  assert.equal(localBlocked.status, 422)
  assert.equal(localBlocked.body.code, 'MESSAGE_BLOCKED')
  const localRaw = JSON.stringify(localBlocked.body)
  assert.doesNotMatch(localRaw, /moderation/i)
  assert.doesNotMatch(localRaw, /ABUSE|profan|slur/i)
  assert.equal(moderatorCalls.length, 0)

  const aiBlocked = await fan.client.post(path, {
    body: { text: 'contextual-abuse-trigger aimed at the umpire' },
  })
  assert.equal(aiBlocked.status, 422)
  assert.equal(aiBlocked.body.code, 'MESSAGE_BLOCKED')
  const aiRaw = JSON.stringify(aiBlocked.body)
  assert.doesNotMatch(aiRaw, /moderation/i)
  assert.doesNotMatch(aiRaw, /HARASSMENT|test_contextual_abuse/)
  assert.equal(moderatorCalls.length, 1)

  const linkBlocked = await fan.client.post(path, { body: { text: 'Join https://spam.example now' } })
  assert.equal(linkBlocked.status, 422)
  assert.equal(linkBlocked.body.code, 'MESSAGE_BLOCKED')
  assert.equal(moderatorCalls.length, 1)

  assert.equal(await prisma.chatMessage.count({ where: { matchId: match.id } }), 0)
  const history = await server.createClient().get(path)
  assert.equal(history.status, 200)
  assert.equal(history.body.messages.length, 0)

  await socket.settle(200)
  assert.equal(socket.messages.filter((message) => message.type === 'chat.message').length, 0)
  await socket.close()
})

test('fails closed with a clear 503 fallback when AI moderation is unavailable', async () => {
  const match = await createMatch('chat_match_unavailable')
  const fan = await signupFan('chat-unavailable', 'Fallback Fan')
  const socket = await connectMatch(server, {
    matchId: match.id,
    ticket: await issueTicket(fan.client),
  })
  await socket.waitForType('replay.complete')
  const path = `/api/matches/${match.id}/chat`

  const response = await fan.client.post(path, {
    body: { text: 'provider-down-trigger please allow this' },
  })
  assert.equal(response.status, 503)
  assert.equal(response.body.code, 'MODERATION_UNAVAILABLE')
  assert.match(response.body.message, /moderation is temporarily unavailable/i)
  assert.ok(response.headers.get('retry-after'))
  assert.ok(response.body.details.retryAfterSeconds >= 1)
  assert.equal(moderatorCalls.length, 1)

  assert.equal(await prisma.chatMessage.count({ where: { matchId: match.id } }), 0)
  const history = await server.createClient().get(path)
  assert.equal(history.body.messages.length, 0)

  await socket.settle(150)
  assert.equal(socket.messages.filter((message) => message.type === 'chat.message').length, 0)
  await socket.close()
})

test('enforces five messages per ten seconds per user with shared Redis state across instances', async () => {
  const match = await createMatch('chat_match_ratelimit')
  const fan = await signupFan('chat-ratelimit', 'Limit Fan')
  const otherFan = await signupFan('chat-ratelimit-other', 'Other Fan')
  const secondServer = await startTestServer(
    {},
    { manageDependencies: false, appOptions: { moderationService } },
  )
  const fanOnSecond = secondServer.createClient()
  fan.client.copyCookiesTo(fanOnSecond)
  fanOnSecond.accessToken = fan.client.accessToken
  const path = `/api/matches/${match.id}/chat`

  try {
    const allowedResponses = await Promise.all([
      ...[0, 1, 2].map((index) =>
        fan.client.post(path, {
          body: { text: `Message ${index + 1} from instance A` },
        }),
      ),
      ...[0, 1].map((index) =>
        fanOnSecond.post(path, {
          body: { text: `Message ${index + 4} from instance B` },
        }),
      ),
    ])
    for (const response of allowedResponses) {
      assert.equal(response.status, 201)
    }

    assert.equal(await redis.exists(`rl:chat:user:${fan.user.id}`), 1)

    const sixth = await fan.client.post(path, { body: { text: 'Message 6 should be limited' } })
    assert.equal(sixth.status, 429)
    assert.equal(sixth.body.code, 'CHAT_RATE_LIMITED')
    const retryAfter = Number(sixth.headers.get('retry-after'))
    assert.ok(Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 10)
    assert.equal(sixth.body.details.retryAfterSeconds, retryAfter)

    const seventhOnOtherInstance = await fanOnSecond.post(path, {
      body: { text: 'Message 7 from instance B' },
    })
    assert.equal(seventhOnOtherInstance.status, 429)
    assert.equal(seventhOnOtherInstance.body.code, 'CHAT_RATE_LIMITED')

    const otherUser = await otherFan.client.post(path, {
      body: { text: 'Different fan is still allowed' },
    })
    assert.equal(otherUser.status, 201)

    const stored = await prisma.chatMessage.findMany({
      where: { matchId: match.id },
      orderBy: { createdAt: 'asc' },
    })
    assert.equal(stored.length, 6)
    assert.ok(stored.every((row) => row.moderationStatus === 'APPROVED'))
    assert.ok(
      !stored.some(
        (row) => row.body.includes('should be limited') || row.body.includes('Message 7'),
      ),
    )

    const history = await secondServer.createClient().get(path)
    assert.equal(history.status, 200)
    assert.equal(history.body.messages.length, 6)
  } finally {
    await secondServer.close()
  }
})

test('broadcasts approved chat to all match clients across two instances without touching the ball path', async () => {
  const match = await createMatch('chat_match_fanout')
  const otherMatch = await createMatch('chat_match_fanout_other')
  const fan = await signupFan('chat-fanout', 'Fanout Fan')
  const secondFan = await signupFan('chat-fanout-two', 'Second Fan')
  const secondServer = await startTestServer(
    {},
    { manageDependencies: false, appOptions: { moderationService } },
  )

  let clientA = null
  let clientB = null
  let otherMatchClient = null

  try {
    clientA = await connectMatch(server, {
      matchId: match.id,
      ticket: await issueTicket(fan.client),
    })
    clientB = await connectMatch(secondServer, {
      matchId: match.id,
      ticket: await issueTicket(secondFan.client),
    })
    otherMatchClient = await connectMatch(server, {
      matchId: otherMatch.id,
      ticket: await issueTicket(fan.client),
    })
    await Promise.all([
      clientA.waitForType('replay.complete'),
      clientB.waitForType('replay.complete'),
      otherMatchClient.waitForType('replay.complete'),
    ])

    const callsBeforePost = moderatorCalls.length
    const posted = await fan.client.post(`/api/matches/${match.id}/chat`, {
      body: { text: 'What a brilliant six!' },
    })
    assert.equal(posted.status, 201)
    assert.equal(moderatorCalls.length, callsBeforePost + 1)
    const messageId = posted.body.message.id
    const outbox = await prisma.outboxEvent.findFirst({
      where: { aggregateId: match.id, type: 'chat.message.created' },
      orderBy: { createdAt: 'desc' },
    })
    assert.ok(outbox)
    await publishChatMessage(redis, {
      matchId: match.id,
      message: outbox.payload.message,
      eventId: outbox.eventId,
    })

    const [frameA, frameB] = await Promise.all([
      clientA.waitForType('chat.message', (message) => message.data.id === messageId, 1500),
      clientB.waitForType('chat.message', (message) => message.data.id === messageId, 1500),
    ])

    for (const frame of [frameA, frameB]) {
      assert.equal(frame.type, 'chat.message')
      assert.equal(frame.data.id, messageId)
      assert.equal(frame.data.matchId, match.id)
      assert.equal(frame.data.text, 'What a brilliant six!')
      assert.equal(frame.data.author, 'Fanout Fan')
      assert.equal(frame.data.authorId, fan.user.id)
      const raw = JSON.stringify(frame)
      assert.doesNotMatch(raw, /moderation/i)
      assert.doesNotMatch(raw, /APPROVED/)
    }
    assert.deepEqual(frameA.data, frameB.data)

    await otherMatchClient.settle(150)
    assert.equal(
      otherMatchClient.messages.filter((message) => message.type === 'chat.message').length,
      0,
    )

    // Ball broadcasts stay independent from moderation: publishing a ball must
    // not invoke the AI moderator and must still reach both API instances.
    const callsBeforeBall = moderatorCalls.length
    const publishedAt = Date.now()
    await publishBallEvent(redis, {
      matchId: match.id,
      source: 'SCORER',
      publishedAt,
      ball: makeBall(match.id, 1),
    })
    const [ballA, ballB] = await Promise.all([
      clientA.waitFor((message) => message.type === 'ball' && message.seq === 1, 1500),
      clientB.waitFor((message) => message.type === 'ball' && message.seq === 1, 1500),
    ])
    assert.equal(ballA.totalRuns, 1)
    assert.equal(ballB.totalRuns, 1)
    assert.equal(moderatorCalls.length, callsBeforeBall)
    assert.ok(Date.now() - publishedAt < 1500)
  } finally {
    await clientA?.close()
    await clientB?.close()
    await otherMatchClient?.close()
    await secondServer.close()
  }
})
