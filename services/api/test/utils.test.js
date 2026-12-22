import test from 'node:test'
import assert from 'node:assert/strict'
import { isDurationString, parseDurationToMilliseconds, parseDurationToSeconds } from '../src/utils/time.js'
import { generateOpaqueToken, hashOpaqueToken, timingSafeEqualStrings } from '../src/utils/opaqueToken.js'
import { hashPassword, passwordNeedsRehash, verifyPassword } from '../src/utils/password.js'
import { signJwt, verifyJwt } from '../src/utils/jwt.js'
import { ApiError } from '../src/utils/ApiError.js'

test('duration parsing converts supported units', () => {
  assert.equal(parseDurationToSeconds('30s'), 30)
  assert.equal(parseDurationToSeconds('15m'), 900)
  assert.equal(parseDurationToSeconds('2h'), 7200)
  assert.equal(parseDurationToSeconds('1d'), 86400)
  assert.equal(parseDurationToMilliseconds('1m'), 60000)
  assert.equal(isDurationString('15m'), true)
  assert.equal(isDurationString('15'), false)
  assert.equal(isDurationString('0s'), false)
  assert.equal(isDurationString('1w'), false)
  assert.equal(isDurationString(''), false)
  assert.throws(() => parseDurationToSeconds('abc'), RangeError)
})

test('opaque token helpers generate, hash and compare tokens', () => {
  const token = generateOpaqueToken()
  assert.equal(typeof token, 'string')
  assert.ok(token.length >= 64)
  assert.notEqual(token, generateOpaqueToken())

  const hash = hashOpaqueToken(token)
  assert.match(hash, /^[a-f0-9]{64}$/)
  assert.equal(hashOpaqueToken(token), hash)

  assert.equal(timingSafeEqualStrings(token, token), true)
  assert.equal(timingSafeEqualStrings(token, `${token}x`), false)
  assert.equal(timingSafeEqualStrings(null, token), false)
  assert.throws(() => generateOpaqueToken({ byteLength: 8 }), RangeError)
})

test('password hashing uses Argon2id', async () => {
  const hash = await hashPassword('correct horse battery staple 42')
  assert.match(hash, /^\$argon2id\$/)

  assert.equal(await verifyPassword(hash, 'correct horse battery staple 42'), true)
  assert.equal(await verifyPassword(hash, 'wrong password'), false)
  assert.equal(await verifyPassword('not-a-hash', 'anything'), false)
  assert.equal(passwordNeedsRehash(hash), false)
  assert.equal(passwordNeedsRehash('not-a-hash'), true)
})

test('JWT signing and verification enforce issuer, audience, secret and expiry', () => {
  const options = {
    secret: 'unit-test-secret-'.padEnd(48, 'x'),
    ttlSeconds: 60,
    issuer: 'krikbuzz-test',
    audience: 'krikbuzz-test-web',
  }

  const token = signJwt({ sub: 'user_1', role: 'USER' }, options)
  const payload = verifyJwt(token, options)
  assert.equal(payload.sub, 'user_1')
  assert.equal(payload.role, 'USER')
  assert.equal(payload.iss, options.issuer)
  assert.equal(payload.aud, options.audience)

  assert.throws(
    () => verifyJwt(token, { ...options, secret: 'another-secret-'.padEnd(48, 'y') }),
    (error) => error instanceof ApiError && error.code === 'TOKEN_INVALID',
  )
  assert.throws(
    () => verifyJwt(token, { ...options, issuer: 'someone-else' }),
    (error) => error instanceof ApiError && error.code === 'TOKEN_INVALID',
  )
  assert.throws(
    () => verifyJwt(token, { ...options, audience: 'someone-else' }),
    (error) => error instanceof ApiError && error.code === 'TOKEN_INVALID',
  )

  const expired = signJwt({ sub: 'user_1', role: 'USER' }, { ...options, ttlSeconds: -10 })
  assert.throws(
    () => verifyJwt(expired, options),
    (error) => error instanceof ApiError && error.code === 'TOKEN_EXPIRED' && error.status === 401,
  )

  const [header, , signature] = token.split('.')
  const forgedPayload = Buffer.from(JSON.stringify({ sub: 'admin', role: 'ADMIN' })).toString('base64url')
  assert.throws(
    () => verifyJwt(`${header}.${forgedPayload}.${signature}`, options),
    (error) => error instanceof ApiError && error.code === 'TOKEN_INVALID',
  )
})

test('ApiError hides server-side details and keeps client-side messages', () => {
  const clientError = new ApiError('Bad input.', {
    status: 400,
    code: 'BAD_INPUT',
    details: [{ path: 'body.email', message: 'Invalid email.' }],
  })
  assert.deepEqual(clientError.toJSON('req-1'), {
    message: 'Bad input.',
    code: 'BAD_INPUT',
    details: [{ path: 'body.email', message: 'Invalid email.' }],
    requestId: 'req-1',
  })

  const serverError = new ApiError('connection string leaked in message', { status: 500, code: 'INTERNAL_ERROR' })
  assert.deepEqual(serverError.toJSON('req-2'), {
    message: 'Something went wrong on our side. Please try again.',
    code: 'INTERNAL_ERROR',
    requestId: 'req-2',
  })
})
