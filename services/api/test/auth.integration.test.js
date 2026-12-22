import test, { before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { WebSocket } from 'ws'
import { startTestServer, prisma, redis } from './helpers/server.js'
import { env, parseEnv } from '../src/config/env.js'
import { signJwt } from '../src/utils/jwt.js'
import { hashOpaqueToken } from '../src/utils/opaqueToken.js'
import { hashPassword, verifyPassword } from '../src/utils/password.js'
import { authService } from '../src/services/auth.service.js'

const ALLOWED_ORIGIN = 'http://localhost:3000'
const REFRESH_COOKIE = 'kb_refresh_token'
const CSRF_COOKIE = 'kb_csrf_token'
const PASSWORD = 'CorrectHorse42'

let server
let counter = 0
let prismaClient

function uniqueEmail(prefix = 'fan') {
  counter += 1
  return `${prefix}-${Date.now()}-${counter}@example.com`
}

function decodeJwt(token) {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))
}

function cookieRaw(response, name) {
  return response.setCookies.find((raw) => raw.startsWith(`${name}=`)) ?? null
}

function cloneAuthTo(source, target) {
  source.copyCookiesTo(target)
  target.csrf = source.csrf
  return target
}

function openTicketSocket(wsUrl, ticket, options = {}) {
  return new Promise((resolve) => {
    const url = ticket === undefined ? wsUrl : `${wsUrl}?ticket=${encodeURIComponent(ticket)}`
    const ws = new WebSocket(url, { origin: options.origin ?? ALLOWED_ORIGIN })
    let settled = false
    const timer = setTimeout(() => finish({ opened: false, reason: 'timeout', ws }), 3000)

    function finish(result) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ ...result, ws })
    }

    ws.on('message', (raw) => {
      try {
        const message = JSON.parse(raw.toString())
        if (message.type === 'connection.ready') {
          finish({ opened: true, ready: message })
        }
      } catch {
        // Ignore unrelated frames.
      }
    })
    ws.on('unexpected-response', (request, response) => {
      response.resume()
      finish({ opened: false, statusCode: response.statusCode })
    })
    ws.on('error', (error) => {
      const statusMatch = /Unexpected server response: (\d+)/.exec(error.message)
      finish({
        opened: false,
        statusCode: statusMatch ? Number(statusMatch[1]) : undefined,
        error,
      })
    })
  })
}

async function createAdminUser(email = uniqueEmail('admin')) {
  const passwordHash = await hashPassword('AdminPass1234')
  return prismaClient.user.create({
    data: { email, name: 'Admin User', passwordHash, role: 'ADMIN' },
  })
}

before(async () => {
  server = await startTestServer()
  prismaClient = prisma
})

beforeEach(async () => {
  await server.reset()
})

after(async () => {
  await server.close()
})

test('signup creates a FAN with Argon2id hash, generic duplicate rejection and cookie security', async () => {
  const client = server.createClient()
  const email = uniqueEmail('signup')

  const response = await client.post('/api/auth/signup', {
    body: { name: 'Rohit Fan', email: email.toUpperCase(), password: PASSWORD },
  })

  assert.equal(response.status, 201)
  assert.equal(typeof response.body.token, 'string')
  assert.equal(response.body.user.email, email.toLowerCase())
  assert.equal(response.body.user.role, 'FAN')
  assert.equal(response.body.refreshToken, undefined)
  assert.equal('passwordHash' in response.body.user, false)

  const rawCookie = cookieRaw(response, REFRESH_COOKIE)
  assert.ok(rawCookie, 'refresh cookie is set')
  assert.match(rawCookie, /HttpOnly/i)
  assert.match(rawCookie, /SameSite=Lax/i)
  assert.match(rawCookie, /Path=\/api\/auth/i)
  assert.match(rawCookie, /Max-Age=\d+/i)
  assert.doesNotMatch(rawCookie, /Domain=/i)

  const stored = await prismaClient.user.findUnique({ where: { email: email.toLowerCase() } })
  assert.ok(stored)
  assert.match(stored.passwordHash, /^\$argon2id\$/)
  assert.notEqual(stored.passwordHash, PASSWORD)
  assert.equal(await verifyPassword(stored.passwordHash, PASSWORD), true)
  assert.equal(await verifyPassword(stored.passwordHash, 'WrongPassword99'), false)

  const refreshPlain = rawCookie.split(';')[0].split('=')[1]
  const sessions = await prismaClient.authSession.findMany({ where: { userId: stored.id } })
  assert.equal(sessions.length, 1)
  assert.match(sessions[0].refreshTokenHash, /^[a-f0-9]{64}$/)
  assert.equal(sessions[0].refreshTokenHash, hashOpaqueToken(refreshPlain))
  assert.notEqual(sessions[0].refreshTokenHash, refreshPlain)
  assert.equal(typeof sessions[0].userAgent, 'string')

  const duplicate = await server
    .createClient()
    .post('/api/auth/signup', { body: { name: 'Rohit Again', email, password: PASSWORD } })
  assert.equal(duplicate.status, 409)
  assert.equal(duplicate.body.code, 'EMAIL_UNAVAILABLE')

  const escalation = await server.createClient().post('/api/auth/signup', {
    body: { name: 'Sneaky Fan', email: uniqueEmail('sneaky'), password: PASSWORD, role: 'ADMIN' },
  })
  assert.equal(escalation.status, 400)
  assert.equal(escalation.body.code, 'VALIDATION_ERROR')
  assert.equal(await prismaClient.user.count(), 1)
})

test('login returns {token,user} with a 10-minute JWT and rejects bad credentials generically', async () => {
  const email = uniqueEmail('login')
  await server.createClient().signup({ email })

  const client = server.createClient()
  const response = await client.login({ email, password: PASSWORD })
  assert.equal(response.status, 200)
  assert.equal(typeof response.body.token, 'string')
  assert.equal(response.body.user.email, email)
  assert.equal(response.body.refreshToken, undefined)
  assert.ok(cookieRaw(response, REFRESH_COOKIE))

  const claims = decodeJwt(response.body.token)
  assert.equal(typeof claims.sub, 'string')
  assert.equal(claims.role, 'FAN')
  assert.equal(claims.iss, env.jwt.issuer)
  assert.equal(claims.aud, env.jwt.audience)
  assert.equal(typeof claims.iat, 'number')
  assert.equal(claims.exp - claims.iat, 600)
  assert.equal(typeof claims.sid, 'string')

  const wrongPassword = await server.createClient().login({ email, password: 'WrongPassword42' })
  assert.equal(wrongPassword.status, 401)
  assert.equal(wrongPassword.body.code, 'INVALID_CREDENTIALS')
  assert.equal(wrongPassword.body.message, 'Invalid email or password.')

  const unknownEmail = await server
    .createClient()
    .login({ email: uniqueEmail('ghost'), password: PASSWORD })
  assert.equal(unknownEmail.status, 401)
  assert.equal(unknownEmail.body.code, 'INVALID_CREDENTIALS')
  assert.equal(unknownEmail.body.message, wrongPassword.body.message)
})

test('access tokens reject missing, malformed, forged and expired credentials', async () => {
  const email = uniqueEmail('token')
  const client = server.createClient()
  await client.signup({ email })
  const me = await client.get('/api/auth/me')
  assert.equal(me.status, 200)
  assert.equal(me.body.user.email, email)
  assert.equal('passwordHash' in me.body.user, false)
  const claims = decodeJwt(client.accessToken)

  const missing = await server.createClient().get('/api/auth/me', { auth: false })
  assert.equal(missing.status, 401)
  assert.equal(missing.body.code, 'UNAUTHENTICATED')

  for (const header of ['Token abc.def.ghi', 'Bearer', 'Bearer two parts']) {
    const malformed = await server.createClient().get('/api/auth/me', {
      auth: false,
      headers: { Authorization: header },
    })
    assert.equal(malformed.status, 401)
    assert.equal(malformed.body.code, 'TOKEN_MALFORMED')
  }

  const garbage = await server.createClient().get('/api/auth/me', {
    auth: false,
    headers: { Authorization: 'Bearer not-a-real-jwt' },
  })
  assert.equal(garbage.status, 401)
  assert.equal(garbage.body.code, 'TOKEN_INVALID')

  const options = {
    secret: env.jwt.secret,
    ttlSeconds: 600,
    issuer: env.jwt.issuer,
    audience: env.jwt.audience,
  }

  const forged = signJwt(
    { sub: claims.sub, role: 'FAN', sid: claims.sid },
    { ...options, secret: 'another-secret-'.padEnd(48, 'z') },
  )
  const forgedResponse = await server.createClient().get('/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${forged}` },
  })
  assert.equal(forgedResponse.status, 401)
  assert.equal(forgedResponse.body.code, 'TOKEN_INVALID')

  const expired = signJwt({ sub: claims.sub, role: 'FAN', sid: claims.sid }, { ...options, ttlSeconds: -10 })
  const expiredResponse = await server.createClient().get('/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${expired}` },
  })
  assert.equal(expiredResponse.status, 401)
  assert.equal(expiredResponse.body.code, 'TOKEN_EXPIRED')

  const wrongIssuer = signJwt(
    { sub: claims.sub, role: 'FAN', sid: claims.sid },
    { ...options, issuer: 'someone-else' },
  )
  const wrongIssuerResponse = await server.createClient().get('/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${wrongIssuer}` },
  })
  assert.equal(wrongIssuerResponse.status, 401)
  assert.equal(wrongIssuerResponse.body.code, 'TOKEN_INVALID')
})

test('FAN cannot access admin routes, even with a forged ADMIN role claim', async () => {
  const email = uniqueEmail('fanadmin')
  const fan = server.createClient()
  await fan.signup({ email })

  const overview = await fan.get('/api/admin/overview')
  assert.equal(overview.status, 403)
  assert.equal(overview.body.code, 'FORBIDDEN')

  const control = await fan.post('/api/admin/simulator/controls', { body: { action: 'pause' } })
  assert.equal(control.status, 403)

  const realClaims = decodeJwt(fan.accessToken)
  const forgedRole = signJwt(
    { sub: realClaims.sub, role: 'ADMIN', sid: realClaims.sid },
    {
      secret: env.jwt.secret,
      ttlSeconds: 600,
      issuer: env.jwt.issuer,
      audience: env.jwt.audience,
    },
  )
  const forgedResponse = await server.createClient().get('/api/admin/overview', {
    auth: false,
    headers: { Authorization: `Bearer ${forgedRole}` },
  })
  assert.equal(forgedResponse.status, 403)
  assert.equal(forgedResponse.body.code, 'FORBIDDEN')

  const adminEmail = uniqueEmail('realadmin')
  await createAdminUser(adminEmail)
  const admin = server.createClient()
  const adminLogin = await admin.login({ email: adminEmail, password: 'AdminPass1234' })
  assert.equal(adminLogin.status, 200)
  assert.equal(adminLogin.body.user.role, 'ADMIN')

  const adminOverview = await admin.get('/api/admin/overview')
  assert.equal(adminOverview.status, 200)
  assert.equal(adminOverview.body.overview.activeUsers >= 2, true)

  const adminControl = await admin.post('/api/admin/simulator/controls', { body: { action: 'pause' } })
  assert.equal(adminControl.status, 202)
  assert.equal(adminControl.body.accepted, true)
})

test('refresh rotates tokens transactionally and detects replay with family revocation', async () => {
  const email = uniqueEmail('rotate')
  const client = server.createClient()
  await client.signup({ email })

  const oldRefresh = client.getCookie(REFRESH_COOKIE)
  assert.ok(oldRefresh)
  const oldSession = await prismaClient.authSession.findFirstOrThrow({ where: { userId: (await prismaClient.user.findUnique({ where: { email } })).id } })

  const rotated = await client.refresh()
  assert.equal(rotated.status, 200)
  assert.equal(typeof rotated.body.token, 'string')
  assert.equal(rotated.body.user.email, email)
  assert.equal(rotated.body.refreshToken, undefined)
  assert.ok(cookieRaw(rotated, REFRESH_COOKIE))

  const newRefresh = client.getCookie(REFRESH_COOKIE)
  assert.ok(newRefresh)
  assert.notEqual(newRefresh, oldRefresh)

  const sessions = await prismaClient.authSession.findMany({
    where: { familyId: oldSession.familyId },
    orderBy: { createdAt: 'asc' },
  })
  assert.equal(sessions.length, 2)
  assert.equal(sessions[0].revokedReason, 'rotated')
  assert.ok(sessions[0].revokedAt)
  assert.equal(sessions[0].replacedBySessionId, sessions[1].id)
  assert.equal(sessions[1].familyId, oldSession.familyId)
  assert.equal(sessions[1].refreshTokenHash, hashOpaqueToken(newRefresh))
  assert.notEqual(sessions[1].refreshTokenHash, newRefresh)

  const replay = cloneAuthTo(client, server.createClient())
  replay.deleteCookie(REFRESH_COOKIE)
  replay.setCookie(REFRESH_COOKIE, oldRefresh)

  const reuse = await replay.refresh()
  assert.equal(reuse.status, 401)
  assert.equal(reuse.body.code, 'REFRESH_TOKEN_REUSED')

  const afterReuse = await prismaClient.authSession.findMany({ where: { familyId: oldSession.familyId } })
  assert.equal(afterReuse.length, 2)
  assert.equal(afterReuse.every((session) => session.revokedAt !== null), true)
  assert.equal(afterReuse[1].revokedReason, 'reuse_detected')

  const newTokenAttempt = await client.refresh()
  assert.equal(newTokenAttempt.status, 401)
  assert.equal(newTokenAttempt.body.code, 'REFRESH_TOKEN_REUSED')
  assert.equal(client.getCookie(REFRESH_COOKIE), null)
})

test('expired, rotated, revoked and inactive refresh tokens cannot mint access tokens', async () => {
  const email = uniqueEmail('expiry')
  const client = server.createClient()
  await client.signup({ email })
  const user = await prismaClient.user.findUniqueOrThrow({ where: { email } })
  const session = await prismaClient.authSession.findFirstOrThrow({ where: { userId: user.id } })

  await prismaClient.authSession.update({
    where: { id: session.id },
    data: { expiresAt: new Date(Date.now() - 1000) },
  })
  const expired = await client.refresh()
  assert.equal(expired.status, 401)
  assert.equal(expired.body.code, 'REFRESH_TOKEN_EXPIRED')
  assert.equal(client.getCookie(REFRESH_COOKIE), null)

  const clientTwo = server.createClient()
  await clientTwo.signup({ email: uniqueEmail('logout') })
  const logoutRefresh = clientTwo.getCookie(REFRESH_COOKIE)
  const logoutResponse = await clientTwo.post('/api/auth/logout')
  assert.equal(logoutResponse.status, 200)
  assert.equal(clientTwo.getCookie(REFRESH_COOKIE), null)

  const revokedReplay = cloneAuthTo(clientTwo, server.createClient())
  revokedReplay.deleteCookie(REFRESH_COOKIE)
  revokedReplay.setCookie(REFRESH_COOKIE, logoutRefresh)
  const revoked = await revokedReplay.refresh()
  assert.equal(revoked.status, 401)
  assert.equal(revoked.body.code, 'REFRESH_TOKEN_REUSED')

  const clientThree = server.createClient()
  const emailThree = uniqueEmail('inactive')
  await clientThree.signup({ email: emailThree })
  const userThree = await prismaClient.user.findUniqueOrThrow({ where: { email: emailThree } })
  const sessionThree = await prismaClient.authSession.findFirstOrThrow({ where: { userId: userThree.id } })
  await prismaClient.authSession.update({
    where: { id: sessionThree.id },
    data: { lastUsedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) },
  })
  const inactive = await clientThree.refresh()
  assert.equal(inactive.status, 401)
  assert.equal(inactive.body.code, 'SESSION_INACTIVE')
})

test('concurrent refresh requests issue at most one new session and fail closed', async () => {
  const email = uniqueEmail('race')
  const client = server.createClient()
  await client.signup({ email })
  const oldRefresh = client.getCookie(REFRESH_COOKIE)
  const user = await prismaClient.user.findUniqueOrThrow({ where: { email } })
  const familyId = (await prismaClient.authSession.findFirstOrThrow({ where: { userId: user.id } })).familyId

  const racers = Array.from({ length: 4 }, () => {
    const racer = cloneAuthTo(client, server.createClient())
    racer.deleteCookie(REFRESH_COOKIE)
    racer.setCookie(REFRESH_COOKIE, oldRefresh)
    return racer
  })

  const responses = await Promise.all(racers.map((racer) => racer.refresh()))
  const successes = responses.filter((response) => response.status === 200)
  const failures = responses.filter((response) => response.status !== 200)

  assert.equal(successes.length, 1)
  assert.equal(failures.length, 3)
  for (const failure of failures) {
    assert.equal(failure.status, 401)
    assert.equal(failure.body.code, 'REFRESH_TOKEN_REUSED')
  }

  const sessions = await prismaClient.authSession.findMany({ where: { familyId } })
  assert.equal(sessions.length, 2)
  assert.equal(sessions.filter((session) => session.revokedAt === null).length, 0)
})

test('logout, individual session revocation, logout-all and password change invalidate sessions', async () => {
  const email = uniqueEmail('sessions')
  const deviceA = server.createClient()
  await deviceA.signup({ email })
  const deviceB = server.createClient()
  await deviceB.login({ email, password: PASSWORD })

  const list = await deviceA.get('/api/auth/sessions')
  assert.equal(list.status, 200)
  assert.equal(list.body.sessions.length, 2)
  assert.equal(list.body.sessions.filter((session) => session.current).length, 1)
  assert.equal(list.body.sessions.every((session) => typeof session.userAgent === 'string'), true)

  const sessionB = list.body.sessions.find((session) => !session.current)
  const revokeB = await deviceA.delete(`/api/auth/sessions/${sessionB.id}`)
  assert.equal(revokeB.status, 200)

  const bMe = await deviceB.get('/api/auth/me')
  assert.equal(bMe.status, 401)
  assert.equal(bMe.body.code, 'SESSION_REVOKED')

  const deviceC = server.createClient()
  await deviceC.login({ email, password: PASSWORD })
  const deviceCRefresh = deviceC.getCookie(REFRESH_COOKIE)

  const logoutAll = await deviceA.post('/api/auth/logout-all')
  assert.equal(logoutAll.status, 200)
  assert.equal(logoutAll.body.revokedSessions >= 1, true)
  assert.equal(deviceA.getCookie(REFRESH_COOKIE), null)

  const aAfter = await deviceA.get('/api/auth/me')
  assert.equal(aAfter.status, 401)
  assert.equal(aAfter.body.code, 'SESSION_REVOKED')

  const cAfter = await deviceC.get('/api/auth/me')
  assert.equal(cAfter.status, 401)
  assert.equal(cAfter.body.code, 'SESSION_REVOKED')

  const cReplay = cloneAuthTo(deviceC, server.createClient())
  cReplay.deleteCookie(REFRESH_COOKIE)
  cReplay.setCookie(REFRESH_COOKIE, deviceCRefresh)
  const cRefresh = await cReplay.refresh()
  assert.equal(cRefresh.status, 401)

  const passwordClient = server.createClient()
  const passwordEmail = uniqueEmail('password')
  await passwordClient.signup({ email: passwordEmail })
  const oldToken = passwordClient.accessToken

  const wrongCurrent = await passwordClient.post('/api/auth/change-password', {
    body: { currentPassword: 'WrongPass123', newPassword: 'NewPassword456' },
  })
  assert.equal(wrongCurrent.status, 400)
  assert.equal(wrongCurrent.body.code, 'INVALID_CURRENT_PASSWORD')

  const changed = await passwordClient.post('/api/auth/change-password', {
    body: { currentPassword: PASSWORD, newPassword: 'NewPassword456' },
  })
  assert.equal(changed.status, 200)
  assert.equal(changed.body.revokedSessions >= 1, true)

  const oldTokenMe = await server.createClient().get('/api/auth/me', {
    auth: false,
    headers: { Authorization: `Bearer ${oldToken}` },
  })
  assert.equal(oldTokenMe.status, 401)
  assert.equal(oldTokenMe.body.code, 'SESSION_REVOKED')

  const oldPassword = await server.createClient().login({ email: passwordEmail, password: PASSWORD })
  assert.equal(oldPassword.status, 401)
  const newPassword = await server.createClient().login({ email: passwordEmail, password: 'NewPassword456' })
  assert.equal(newPassword.status, 200)
})

test('expired and inactive sessions are swept by cleanup', async () => {
  const email = uniqueEmail('cleanup')
  const client = server.createClient()
  await client.signup({ email })
  const user = await prismaClient.user.findUniqueOrThrow({ where: { email } })
  const session = await prismaClient.authSession.findFirstOrThrow({ where: { userId: user.id } })

  const fresh = await prismaClient.authSession.create({
    data: {
      userId: user.id,
      refreshTokenHash: hashOpaqueToken('another-refresh-token-for-cleanup-test-0001'),
      familyId: 'family-cleanup-test',
      expiresAt: new Date(Date.now() + 60_000),
      lastUsedAt: new Date(),
    },
  })

  await prismaClient.authSession.update({
    where: { id: session.id },
    data: { expiresAt: new Date(Date.now() - 1000) },
  })

  const result = await authService.cleanupExpiredSessions()
  assert.equal(result.deleted, 1)
  assert.equal(await prismaClient.authSession.findUnique({ where: { id: session.id } }), null)
  assert.ok(await prismaClient.authSession.findUnique({ where: { id: fresh.id } }))
})

test('WebSocket tickets are short-lived, single-use and reject expired, invalid and replayed values', async () => {
  const email = uniqueEmail('ws')
  const client = server.createClient()
  await client.signup({ email })
  const userId = (await prismaClient.user.findUniqueOrThrow({ where: { email } })).id

  const anonymous = await server.createClient().post('/api/auth/ws-ticket', { auth: false })
  assert.equal(anonymous.status, 401)

  const issued = await client.post('/api/auth/ws-ticket')
  assert.equal(issued.status, 201)
  assert.equal(typeof issued.body.ticket, 'string')
  assert.equal(issued.body.ticket.length >= 43, true)
  assert.equal(issued.body.expiresInSeconds, 45)
  assert.equal(issued.headers.get('cache-control'), 'no-store')

  const first = await openTicketSocket(server.wsUrl, issued.body.ticket)
  assert.equal(first.opened, true)
  assert.equal(first.ready.data.authenticated, true)
  assert.equal(first.ready.data.userId, userId)
  first.ws.close()

  const replay = await openTicketSocket(server.wsUrl, issued.body.ticket)
  assert.equal(replay.opened, false)
  assert.equal(replay.statusCode, 401)
  replay.ws.terminate?.()

  const invalid = await openTicketSocket(server.wsUrl, 'A'.repeat(43))
  assert.equal(invalid.opened, false)
  assert.equal(invalid.statusCode, 401)
  invalid.ws.terminate?.()

  const noTicket = await openTicketSocket(server.wsUrl)
  assert.equal(noTicket.opened, false)
  assert.equal(noTicket.statusCode, 401)
  noTicket.ws.terminate?.()

  const expiring = await client.post('/api/auth/ws-ticket')
  assert.equal(expiring.status, 201)
  const key = `ws:ticket:${hashOpaqueToken(expiring.body.ticket)}`
  assert.equal(await redis.exists(key), 1)
  await redis.pexpire(key, 5)
  await new Promise((resolve) => setTimeout(resolve, 30))

  const expired = await openTicketSocket(server.wsUrl, expiring.body.ticket)
  assert.equal(expired.opened, false)
  assert.equal(expired.statusCode, 401)
  expired.ws.terminate?.()

  const badOrigin = await openTicketSocket(server.wsUrl, (await client.post('/api/auth/ws-ticket')).body.ticket, {
    origin: 'https://evil.example',
  })
  assert.equal(badOrigin.opened, false)
  assert.equal(badOrigin.statusCode, 403)
  badOrigin.ws.terminate?.()
})

test('CSRF double-submit and credentialed CORS reject unsafe cross-origin requests', async () => {
  const email = uniqueEmail('csrf')
  await server.createClient().signup({ email })

  const csrfClient = server.createClient()
  const csrfBootstrap = await csrfClient.get('/api/csrf-token')
  assert.equal(csrfBootstrap.status, 200)
  assert.ok(csrfClient.getCookie(CSRF_COOKIE))

  const missingHeader = await csrfClient.post('/api/auth/login', {
    body: { email, password: PASSWORD },
    csrf: false,
  })
  assert.equal(missingHeader.status, 403)
  assert.equal(missingHeader.body.code, 'CSRF_TOKEN_INVALID')

  const wrongHeader = await csrfClient.post('/api/auth/login', {
    body: { email, password: PASSWORD },
    csrf: false,
    headers: { 'x-csrf-token': '0'.repeat(64) },
  })
  assert.equal(wrongHeader.status, 403)
  assert.equal(wrongHeader.body.code, 'CSRF_TOKEN_INVALID')

  const allowed = await server.createClient().login({ email, password: PASSWORD })
  assert.equal(allowed.status, 200)
  assert.equal(allowed.headers.get('access-control-allow-origin'), ALLOWED_ORIGIN)
  assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true')

  const evilClient = server.createClient({ origin: 'https://evil.example' })
  const evilLogin = await evilClient.login({ email, password: PASSWORD })
  assert.equal(evilLogin.status, 403)
  assert.equal(evilLogin.body.code, 'ORIGIN_NOT_ALLOWED')

  const evilPreflight = await server.createClient({ origin: 'https://evil.example' }).request('OPTIONS', '/api/auth/login', {
    auth: false,
    csrf: false,
    headers: {
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,x-csrf-token',
    },
  })
  assert.equal(evilPreflight.status, 403)

  const allowedPreflight = await server.createClient().request('OPTIONS', '/api/auth/login', {
    auth: false,
    csrf: false,
    headers: {
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,x-csrf-token',
    },
  })
  assert.equal(allowedPreflight.status, 204)
  assert.equal(allowedPreflight.headers.get('access-control-allow-origin'), ALLOWED_ORIGIN)

  const originless = await server.createClient({ origin: null }).login({ email, password: PASSWORD })
  assert.equal(originless.status, 200)
})

test('environment validation enforces token lifetimes, origins and cookie rules', () => {
  const base = {
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'x'.repeat(48),
  }

  const defaults = parseEnv(base)
  assert.equal(defaults.jwt.accessTtlSeconds, 600)
  assert.equal(defaults.refreshTokenTtlSeconds, 7 * 24 * 60 * 60)
  assert.deepEqual(defaults.corsOrigins, ['http://localhost:3000'])
  assert.equal(defaults.ws.ticketTtlSeconds, 45)

  assert.throws(() => parseEnv({ ...base, FRONTEND_URL: '*' }))
  assert.throws(() => parseEnv({ ...base, CORS_ORIGINS: 'http://a.example, http://b.example/path' }))
  assert.throws(() => parseEnv({ ...base, REFRESH_TOKEN_TTL: '31d' }))
  assert.throws(() => parseEnv({ ...base, REFRESH_TOKEN_TTL_DAYS: '31' }))
  assert.throws(() => parseEnv({ ...base, COOKIE_SAME_SITE: 'none', COOKIE_SECURE: 'false' }))
  assert.throws(() => parseEnv({ ...base, JWT_ACCESS_SECRET: 'short', JWT_SECRET: undefined }))
  assert.throws(() => parseEnv({ NODE_ENV: 'production', DATABASE_URL: base.DATABASE_URL, REDIS_URL: base.REDIS_URL, JWT_ACCESS_SECRET: base.JWT_ACCESS_SECRET }))

  const production = parseEnv({
    ...base,
    NODE_ENV: 'production',
    FRONTEND_URL: 'https://krikbuzz.live',
    COOKIE_SAME_SITE: 'none',
  })
  assert.equal(production.cookies.secure, true)
  assert.deepEqual(production.corsOrigins, ['https://krikbuzz.live'])
})
