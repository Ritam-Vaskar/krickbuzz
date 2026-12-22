import assert from 'node:assert/strict'
import test from 'node:test'
import { loginSchema, registerSchema } from '../src/validators/auth.validator.js'
import { idParamSchema, paginationQuerySchema } from '../src/validators/common.validator.js'
import { replayDeliveriesSchema, scoreBallSchema } from '../src/validators/matches.validator.js'
import {
  matchRoom,
  parseClientMessage,
  realtimeEnvelopeSchema,
} from '../src/websocket/protocol.js'

test('registerSchema normalises input and enforces policy', () => {
  const parsed = registerSchema.parse({
    name: '  Rohit Sharma ',
    email: '  Rohit@Example.COM ',
    password: 'krikbuzz2026',
  })
  assert.deepEqual(parsed, {
    name: 'Rohit Sharma',
    email: 'rohit@example.com',
    password: 'krikbuzz2026',
  })

  assert.equal(registerSchema.safeParse({ name: 'R', email: 'a@b.co', password: 'krikbuzz2026' }).success, false)
  assert.equal(registerSchema.safeParse({ name: 'Rohit', email: 'not-an-email', password: 'krikbuzz2026' }).success, false)
  assert.equal(registerSchema.safeParse({ name: 'Rohit', email: 'a@b.co', password: 'short1' }).success, false)
  assert.equal(registerSchema.safeParse({ name: 'Rohit', email: 'a@b.co', password: 'alllettersonly' }).success, false)
  // Unknown fields (e.g. attempting to self-assign a role) are rejected.
  assert.equal(
    registerSchema.safeParse({ name: 'Rohit', email: 'a@b.co', password: 'krikbuzz2026', role: 'ADMIN' }).success,
    false,
  )
})

test('loginSchema normalises email and requires a password', () => {
  assert.deepEqual(loginSchema.parse({ email: ' Fan@Example.com ', password: 'x' }), {
    email: 'fan@example.com',
    password: 'x',
  })
  assert.equal(loginSchema.safeParse({ email: 'fan@example.com' }).success, false)
  assert.equal(loginSchema.safeParse({ email: 'fan@example.com', password: 'x', extra: true }).success, false)
})

test('common validators coerce and bound input', () => {
  assert.deepEqual(paginationQuerySchema.parse({}), { page: 1, limit: 20 })
  assert.deepEqual(paginationQuerySchema.parse({ page: '3', limit: '50' }), { page: 3, limit: 50 })
  assert.equal(paginationQuerySchema.safeParse({ limit: '500' }).success, false)
  assert.equal(idParamSchema.safeParse({ id: 'match_123' }).success, true)
  assert.equal(idParamSchema.safeParse({ id: 'bad id' }).success, false)
  assert.equal(idParamSchema.safeParse({ id: 'ok', extra: 'no' }).success, false)
})

test('websocket protocol validates client frames and rooms', () => {
  const subscribe = parseClientMessage(Buffer.from(JSON.stringify({ type: 'subscribe', matchId: 'match_1' })))
  assert.equal(subscribe.ok, true)
  assert.deepEqual(subscribe.message, { type: 'subscribe', matchId: 'match_1' })

  assert.equal(parseClientMessage('not json').error.code, 'INVALID_JSON')
  assert.equal(
    parseClientMessage(JSON.stringify({ type: 'subscribe', matchId: 'bad id!' })).error.code,
    'INVALID_MESSAGE',
  )
  assert.equal(
    parseClientMessage(JSON.stringify({ type: 'subscribe', matchId: 'ok', extra: 1 })).error.code,
    'INVALID_MESSAGE',
  )
  assert.equal(parseClientMessage(JSON.stringify({ type: 'unknown' })).ok, false)

  assert.equal(matchRoom('match_1'), 'match:match_1')
  assert.throws(() => matchRoom('bad id'), TypeError)

  assert.equal(
    realtimeEnvelopeSchema.safeParse({ room: 'match:abc', frame: { type: 'match.event', data: { run: 1 } } })
      .success,
    true,
  )
  assert.equal(realtimeEnvelopeSchema.safeParse({ room: 'invalid room', frame: { type: 'x' } }).success, false)
  assert.equal(realtimeEnvelopeSchema.safeParse({ room: 'match:abc', frame: { type: '' } }).success, false)
})

test('scoreBallSchema enforces wicket and extras consistency', () => {
  const baseBall = {
    inningsId: 'innings_1',
    batterName: 'Batter A',
    bowlerName: 'Bowler B',
  }

  assert.equal(scoreBallSchema.safeParse(baseBall).success, true)
  assert.equal(
    scoreBallSchema.safeParse({ ...baseBall, isWicket: true }).success,
    false,
  )
  assert.equal(
    scoreBallSchema.safeParse({
      ...baseBall,
      isWicket: false,
      wicket: { dismissalType: 'BOWLED' },
    }).success,
    false,
  )
  assert.equal(
    scoreBallSchema.safeParse({
      ...baseBall,
      isWicket: true,
      wicket: { dismissalType: 'CAUGHT', fielderName: 'Fielder C' },
    }).success,
    true,
  )
  assert.equal(
    scoreBallSchema.safeParse({ ...baseBall, extras: 1 }).success,
    false,
  )
  assert.equal(
    scoreBallSchema.safeParse({ ...baseBall, extraType: 'WIDE', extras: 1, runsOffBat: 1 }).success,
    false,
  )
  assert.equal(
    replayDeliveriesSchema.safeParse({ deliveries: [] }).success,
    false,
  )
  assert.equal(
    replayDeliveriesSchema.safeParse({ deliveries: [baseBall] }).success,
    true,
  )
})
