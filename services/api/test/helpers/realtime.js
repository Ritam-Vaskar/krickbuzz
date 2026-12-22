import http from 'node:http'
import { EventEmitter } from 'node:events'
import { randomBytes } from 'node:crypto'
import { WebSocket } from 'ws'
import { toBallFrame } from '../../src/websocket/ballEvents.js'
import { createWebSocketGateway } from '../../src/websocket/gateway.js'
import { createHub } from '../../src/websocket/hub.js'
import { createRealtimeMetrics } from '../../src/websocket/metrics.js'
import { matchRoom } from '../../src/websocket/protocol.js'

export function makeBall(matchId, seq, overrides = {}) {
  const overNumber = overrides.overNumber ?? Math.floor((seq - 1) / 6)
  const ballNumber = overrides.ballNumber ?? ((seq - 1) % 6) + 1
  return {
    type: 'ball',
    matchId,
    seq,
    innings: 1,
    overNumber,
    ballNumber,
    totalRuns: 1,
    isLegal: true,
    isWicket: false,
    batter: 'Aryan Mehta',
    bowler: 'Luke Ferreira',
    deliveredAt: new Date(Date.UTC(2026, 11, 22, 14, 0, seq)).toISOString(),
    ...overrides,
  }
}

export function createAuthAuthority() {
  const tickets = new Map()
  const sessions = new Map()
  let counter = 0

  function addSession({
    userId,
    role = 'FAN',
    name = 'Test User',
    email,
    sessionId,
  } = {}) {
    counter += 1
    const session = {
      userId: userId ?? `user_${counter}`,
      role,
      name,
      email: email ?? `user-${counter}@example.com`,
      sessionId: sessionId ?? `session_${counter}`,
      active: true,
    }
    sessions.set(session.sessionId, session)
    return session
  }

  function issue(session, { ttlMs = 5000 } = {}) {
    const ticket = `tk_${randomBytes(24).toString('base64url')}`
    tickets.set(ticket, {
      userId: session.userId,
      role: session.role,
      sessionId: session.sessionId,
      expiresAt: Date.now() + ttlMs,
    })
    return ticket
  }

  async function consume(ticket) {
    const entry = tickets.get(ticket)
    if (!entry) return { ok: false, reason: 'invalid_or_expired' }
    tickets.delete(ticket)
    if (entry.expiresAt <= Date.now()) return { ok: false, reason: 'expired' }
    return { ok: true, userId: entry.userId, role: entry.role, sessionId: entry.sessionId }
  }

  async function verify(identity) {
    const session = sessions.get(identity?.sessionId)
    if (!session || !session.active) return null
    if (session.userId !== identity.userId) return null
    return {
      userId: session.userId,
      role: session.role,
      sessionId: session.sessionId,
      familyId: `family_${session.sessionId}`,
      name: session.name,
      email: session.email,
    }
  }

  function revoke(sessionId) {
    const session = sessions.get(sessionId)
    if (session) session.active = false
  }

  function setRole(sessionId, role) {
    const session = sessions.get(sessionId)
    if (session) session.role = role
  }

  return { addSession, issue, consume, verify, revoke, setRole, tickets, sessions }
}

export function createHistoryStore(initialBalls = []) {
  const byMatch = new Map()
  const loadCalls = []
  const blocks = []

  function addBall(matchId, ball) {
    const normalized = toBallFrame({ ...ball, matchId })
    if (!normalized) throw new TypeError('Invalid test ball.')
    let matchMap = byMatch.get(matchId)
    if (!matchMap) {
      matchMap = new Map()
      byMatch.set(matchId, matchMap)
    }
    matchMap.set(normalized.seq, normalized)
    return normalized
  }

  function addBalls(matchId, balls) {
    for (const ball of balls) addBall(matchId, ball)
  }

  function blockNextLoad() {
    let releaseGate
    let startedResolve
    const gate = new Promise((resolve) => {
      releaseGate = resolve
    })
    const started = new Promise((resolve) => {
      startedResolve = resolve
    })
    blocks.push({ gate, startedResolve })
    return {
      started,
      release: () => releaseGate(),
    }
  }

  async function loadBallsSince(matchId, since) {
    loadCalls.push({ matchId, since })
    const block = blocks.shift()
    if (block) {
      block.startedResolve()
      await block.gate
    }
    const balls = [...(byMatch.get(matchId)?.values() ?? [])]
      .filter((ball) => ball.seq > since)
      .sort((left, right) => left.seq - right.seq)
      .map((ball) => ({ ...ball }))
    return balls
  }

  for (const [matchId, balls] of Object.entries(initialBalls)) {
    addBalls(matchId, balls)
  }

  return { addBall, addBalls, blockNextLoad, loadBallsSince, loadCalls, byMatch }
}

export function createFakeLogger() {
  const entries = []
  const log = (level) => (...args) => entries.push({ level, args })
  const logger = {
    entries,
    debug: log('debug'),
    info: log('info'),
    warn: log('warn'),
    error: log('error'),
    child() {
      return logger
    },
  }
  return logger
}

export function createInMemoryRedisBus() {
  const subscribers = new Set()
  const published = []

  function createSubscriber() {
    const emitter = new EventEmitter()
    const subscriber = {
      status: 'wait',
      channels: new Set(),
      on: emitter.on.bind(emitter),
      once: emitter.once.bind(emitter),
      off: emitter.off.bind(emitter),
      connect: async () => {
        subscriber.status = 'ready'
      },
      subscribe: async (channel) => {
        subscriber.channels.add(channel)
        subscriber.status = 'ready'
        return 1
      },
      unsubscribe: async (channel) => {
        subscriber.channels.delete(channel)
        return 1
      },
      quit: async () => {
        subscriber.status = 'end'
        subscribers.delete(subscriber)
        emitter.removeAllListeners()
        return 'OK'
      },
      disconnect: () => {
        subscriber.status = 'end'
        subscribers.delete(subscriber)
      },
      emitMessage(channel, message) {
        emitter.emit('message', channel, message)
      },
    }
    subscribers.add(subscriber)
    return subscriber
  }

  const publisher = {
    published,
    publish: async (channel, message) => {
      published.push({ channel, message })
      let delivered = 0
      for (const subscriber of [...subscribers]) {
        if (subscriber.status === 'ready' && subscriber.channels.has(channel)) {
          subscriber.emitMessage(channel, message)
          delivered += 1
        }
      }
      return delivered
    },
  }

  return { createSubscriber, publisher, published, subscribers }
}

export async function startRealtimeGateway(options = {}) {
  const authority = options.authority ?? createAuthAuthority()
  const history = options.history ?? createHistoryStore()
  const hub = options.hub ?? createHub()
  const metrics = options.metrics ?? createRealtimeMetrics()
  const actionCalls = []
  const logger = options.logger ?? createFakeLogger()

  const server = http.createServer((req, res) => {
    res.statusCode = 404
    res.end()
  })

  const gateway = createWebSocketGateway({
    httpServer: server,
    hub,
    metrics,
    log: logger,
    monitorIntervalMs: 0,
    heartbeatIntervalMs: 10000,
    ticketConsumer: options.ticketConsumer ?? authority.consume,
    sessionVerifier: options.sessionVerifier ?? authority.verify,
    loadBallsSince: options.loadBallsSince ?? history.loadBallsSince,
    runMatchAction:
      options.runMatchAction ??
      (async (args) => {
        actionCalls.push(args)
        return { ok: true, action: args.action, matchId: args.matchId }
      }),
    ...(options.gatewayOptions ?? {}),
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })

  const { port } = server.address()
  let closed = false

  return {
    server,
    port,
    gateway,
    hub,
    metrics,
    authority,
    history,
    logger,
    actionCalls,
    wsUrl: `ws://127.0.0.1:${port}/ws`,
    baseUrl: `http://127.0.0.1:${port}`,
    publishBall(matchId, ball, meta = {}) {
      const frame = toBallFrame({ ...ball, matchId })
      return hub.broadcast(matchRoom(matchId), frame, {
        publishedAt: meta.publishedAt ?? Date.now(),
        ...meta,
      })
    },
    publishFrame(matchId, frame, meta = {}) {
      return hub.broadcast(matchRoom(matchId), frame, meta)
    },
    async close() {
      if (closed) return
      closed = true
      await gateway.close({ graceMs: 500 })
      await new Promise((resolve) => server.close(() => resolve()))
    },
  }
}

export function connectWs(url, { origin, headers, autoPong = true, handshakeTimeout = 3000 } = {}) {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, { origin, headers, autoPong, handshakeTimeout })
    const messages = []
    const waiters = []
    let settled = false
    let statusCode = null

    const closed = new Promise((resolveClosed) => {
      ws.once('close', (code, reason) => {
        resolveClosed({ code, reason: reason?.toString?.() ?? String(reason ?? '') })
      })
    })

    function notify() {
      for (let index = waiters.length - 1; index >= 0; index -= 1) {
        const waiter = waiters[index]
        const match = messages.find((message) => {
          if (waiter.consumed.has(message)) return false
          if (waiter.type !== undefined && message.type !== waiter.type) return false
          return waiter.predicate(message)
        })
        if (match) {
          waiters.splice(index, 1)
          clearTimeout(waiter.timer)
          waiter.consumed.add(match)
          waiter.resolve(match)
        }
      }
    }

    function makeHandle(opened) {
      const handle = {
        ws,
        opened,
        statusCode,
        messages,
        closed,
        ballMessages() {
          return messages.filter((message) => message.type === 'ball')
        },
        async waitFor(predicate, timeoutMs = 2000) {
          const existing = messages.find((message) => predicate(message))
          if (existing) return existing
          return new Promise((resolve, reject) => {
            const waiter = {
              type: undefined,
              predicate,
              consumed: new Set(),
              resolve,
              timer: setTimeout(() => {
                const index = waiters.indexOf(waiter)
                if (index >= 0) waiters.splice(index, 1)
                reject(new Error(`Timed out waiting for WebSocket message (${messages.length} received)`))
              }, timeoutMs),
            }
            waiters.push(waiter)
          })
        },
        waitForType(type, predicate = () => true, timeoutMs = 2000) {
          return handle.waitFor((message) => message.type === type && predicate(message), timeoutMs)
        },
        async waitForCount(predicate, count, timeoutMs = 2000) {
          const deadline = Date.now() + timeoutMs
          while (Date.now() < deadline) {
            if (messages.filter(predicate).length >= count) return messages.filter(predicate)
            await new Promise((resolve) => setTimeout(resolve, 10))
          }
          throw new Error(
            `Timed out waiting for ${count} WebSocket messages (${messages.filter(predicate).length} received)`,
          )
        },
        async settle(ms = 60) {
          await new Promise((resolve) => setTimeout(resolve, ms))
        },
        close() {
          try {
            ws.close()
          } catch {
            // Already closed.
          }
          return closed
        },
        terminate() {
          try {
            ws.terminate()
          } catch {
            // Already closed.
          }
          return closed
        },
      }
      return handle
    }

    ws.on('message', (raw) => {
      try {
        messages.push(JSON.parse(raw.toString()))
      } catch {
        messages.push({ raw: raw.toString() })
      }
      notify()
    })

    ws.on('unexpected-response', (request, response) => {
      statusCode = response.statusCode
      response.resume()
      if (!settled) {
        settled = true
        resolve(makeHandle(false))
      }
    })

    ws.on('error', (error) => {
      if (!settled) {
        settled = true
        resolve({ ...makeHandle(false), error })
      }
    })

    ws.on('open', () => {
      if (settled) return
      settled = true
      resolve(makeHandle(true))
    })
  })
}

export function createFakeSocket() {
  const emitter = new EventEmitter()
  const socket = {
    readyState: WebSocket.OPEN,
    bufferedAmount: 0,
    rooms: null,
    sent: [],
    closedWith: null,
    terminated: false,
    pings: 0,
    send(payload, callback) {
      socket.sent.push(payload)
      callback?.(null)
    },
    close(code, reason) {
      if (socket.readyState === WebSocket.CLOSED) return
      socket.readyState = WebSocket.CLOSED
      socket.closedWith = { code, reason }
      emitter.emit('close', code, reason)
    },
    terminate() {
      if (socket.readyState === WebSocket.CLOSED) return
      socket.terminated = true
      socket.readyState = WebSocket.CLOSED
      emitter.emit('close', 1006, '')
    },
    ping() {
      socket.pings += 1
    },
    on: emitter.on.bind(emitter),
    once: emitter.once.bind(emitter),
    off: emitter.off.bind(emitter),
    emit: emitter.emit.bind(emitter),
  }
  return socket
}

export function waitFor(predicate, { timeoutMs = 2000, intervalMs = 10 } = {}) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now()
    const tick = () => {
      try {
        const value = predicate()
        if (value) {
          resolve(value)
          return
        }
      } catch {
        // Keep polling.
      }
      if (Date.now() - startedAt >= timeoutMs) {
        reject(new Error('Timed out waiting for condition'))
        return
      }
      setTimeout(tick, intervalMs)
    }
    tick()
  })
}
