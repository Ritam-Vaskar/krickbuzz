import { WebSocketServer } from 'ws'
import { env } from '../config/env.js'
import { isOriginAllowed } from '../config/cors.js'
import { logger as defaultLogger } from '../lib/logger.js'
import { prisma } from '../lib/prisma.js'
import { wsTicketService } from '../services/wsTicket.service.js'
import { delay } from '../utils/time.js'
import { createBallHistoryLoader } from './ballEvents.js'
import { attachConnection } from './connection.js'
import { createHub } from './hub.js'
import { createRealtimeMetrics, realtimeRegistry } from './metrics.js'
import {
  MAX_MESSAGE_BYTES,
  WS_CLOSE_CODES,
  parseConnectionParams,
} from './protocol.js'

const REJECTION_TEXT = Object.freeze({
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
})

function rejectUpgrade(socket, statusCode) {
  const headers = [`HTTP/1.1 ${statusCode} ${REJECTION_TEXT[statusCode] ?? 'Error'}`]
  headers.push('Connection: close')
  headers.push('Content-Type: text/plain; charset=utf-8')
  if (statusCode === 503) headers.push('Retry-After: 5')
  headers.push('Content-Length: 0')
  try {
    socket.write(`${headers.join('\r\n')}\r\n\r\n`)
  } catch {
    // Socket already gone.
  } finally {
    socket.destroy()
  }
}

// Sessions are the single source of truth for WebSocket identity. Ticket claims
// are only a pointer to the session; role, status and expiry come from the DB
// so revoked/demoted accounts lose access immediately.
export async function verifyActiveSession(identity, { db = prisma } = {}) {
  if (!identity?.sessionId || !identity?.userId) return null

  const session = await db.authSession.findUnique({
    where: { id: identity.sessionId },
    select: {
      id: true,
      userId: true,
      familyId: true,
      revokedAt: true,
      expiresAt: true,
      lastUsedAt: true,
      user: { select: { id: true, email: true, name: true, role: true, status: true } },
    },
  })

  if (!session || session.userId !== identity.userId) return null
  if (session.revokedAt) return null

  const now = Date.now()
  if (session.expiresAt.getTime() <= now) return null
  const inactivityCutoff = now - env.session.inactivityTtlSeconds * 1000
  if (session.lastUsedAt && session.lastUsedAt.getTime() <= inactivityCutoff) return null
  if (!session.user || session.user.status !== 'ACTIVE') return null

  return {
    userId: session.user.id,
    role: session.user.role,
    sessionId: session.id,
    familyId: session.familyId,
    name: session.user.name,
    email: session.user.email,
  }
}

async function defaultRunMatchAction({ action, matchId }) {
  const { simulatorService } = await import('../services/simulator.service.js')
  const verb = action.startsWith('simulate.') ? action.slice('simulate.'.length) : action
  return simulatorService.simulate(matchId, verb)
}

function resolveClientIp(request, trustProxyHops) {
  if (trustProxyHops > 0) {
    const forwarded = request.headers['x-forwarded-for']
    if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
      const parts = forwarded.split(',').map((part) => part.trim()).filter(Boolean)
      const index = Math.max(0, parts.length - trustProxyHops)
      if (parts[index]) return parts[index]
    }
  }
  return request.socket?.remoteAddress ?? 'unknown'
}

export function createWebSocketGateway({
  httpServer,
  path = env.ws.path,
  heartbeatIntervalMs = env.ws.heartbeatIntervalMs,
  monitorIntervalMs = env.ws.monitorIntervalMs,
  maxConnections = env.ws.maxConnections,
  maxConnectionsPerIp = env.ws.maxConnectionsPerIp,
  maxMessageBytes = env.ws.maxMessageBytes ?? MAX_MESSAGE_BYTES,
  maxBufferedBytes = env.ws.maxBufferedBytes,
  maxBufferedEvents = env.ws.maxBufferedEvents,
  slowClientCloseMs = env.ws.slowClientCloseMs,
  reorderWaitMs = 40,
  maxMalformedMessages = 20,
  loadBallsSince = null,
  runMatchAction = defaultRunMatchAction,
  ticketConsumer = null,
  sessionVerifier = verifyActiveSession,
  realtimeReady = null,
  now = () => Date.now(),
  log = defaultLogger,
  metrics = createRealtimeMetrics(),
  hub = null,
  register = true,
} = {}) {
  if (!httpServer) throw new TypeError('createWebSocketGateway requires an http.Server instance.')

  const activeHub = hub ?? createHub({ log, metrics })
  const consumeTicket = ticketConsumer ?? ((ticket) => wsTicketService.consume(ticket))
  const loadHistory =
    loadBallsSince ??
    createBallHistoryLoader({
      prisma,
      pageSize: env.ws.replayPageSize,
    })

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: maxMessageBytes,
    perMessageDeflate: false,
  })

  let closing = false
  let closePromise = null

  // Connection limit bookkeeping counts accepted + in-flight upgrades so a
  // burst of concurrent handshakes cannot overshoot the configured cap.
  let reservedTotal = 0
  const reservedByIp = new Map()

  function reserveSlot(ip) {
    if (reservedTotal >= maxConnections) return null
    const ipCount = reservedByIp.get(ip) ?? 0
    if (ipCount >= maxConnectionsPerIp) return null

    reservedTotal += 1
    reservedByIp.set(ip, ipCount + 1)
    let released = false

    return () => {
      if (released) return
      released = true
      reservedTotal = Math.max(0, reservedTotal - 1)
      const current = reservedByIp.get(ip) ?? 0
      if (current <= 1) reservedByIp.delete(ip)
      else reservedByIp.set(ip, current - 1)
    }
  }

  async function authenticateTicket(ticket) {
    const consumed = await consumeTicket(ticket)
    if (!consumed?.ok) return null
    const identity = await sessionVerifier(consumed)
    if (!identity) return null
    return {
      userId: identity.userId,
      role: identity.role,
      sessionId: identity.sessionId,
      familyId: identity.familyId ?? null,
      name: identity.name ?? null,
      email: identity.email ?? null,
    }
  }

  async function handleUpgrade(request, socket, head) {
    if (closing) {
      metrics.inc('connectionsRejected')
      rejectUpgrade(socket, 503)
      return
    }

    let url
    try {
      url = new URL(request.url ?? '/', 'http://localhost')
    } catch {
      metrics.inc('connectionsRejected')
      rejectUpgrade(socket, 400)
      return
    }

    if (url.pathname !== path) {
      metrics.inc('connectionsRejected')
      rejectUpgrade(socket, 404)
      return
    }

    const origin = request.headers.origin
    if (origin && !isOriginAllowed(origin)) {
      metrics.inc('connectionsRejected')
      log.warn('websocket upgrade rejected: origin not allowed', { origin })
      rejectUpgrade(socket, 403)
      return
    }

    const parsed = parseConnectionParams(url.searchParams)
    if (!parsed.ok) {
      metrics.inc('connectionsRejected')
      if (parsed.status === 401) metrics.inc('authFailures')
      log.warn('websocket upgrade rejected: invalid connection parameters', {
        code: parsed.error.code,
        status: parsed.status,
      })
      rejectUpgrade(socket, parsed.status)
      return
    }

    const ip = resolveClientIp(request, env.trustProxyHops)
    const release = reserveSlot(ip)
    if (!release) {
      metrics.inc('connectionsRejected')
      log.warn('websocket upgrade rejected: connection limit reached')
      rejectUpgrade(socket, 503)
      return
    }
    // If the client disappears mid-auth or before the ws connection emits
    // `close`, the raw socket close still returns the reserved slot.
    socket.once?.('close', release)

    try {
      let auth = null
      try {
        auth = await authenticateTicket(parsed.value.ticket)
      } catch (error) {
        const unavailable = error?.status === 503 || error?.code === 'TICKET_STORE_UNAVAILABLE'
        metrics.inc('authFailures')
        log.warn('websocket upgrade rejected: ticket verification unavailable', {
          unavailable,
          code: error?.code,
        })
        release()
        rejectUpgrade(socket, unavailable ? 503 : 401)
        return
      }

      if (!auth) {
        metrics.inc('authFailures')
        // Never log the ticket or the request URL.
        log.warn('websocket upgrade rejected: missing, invalid, expired or reused ticket')
        release()
        rejectUpgrade(socket, 401)
        return
      }

      if (realtimeReady) {
        try {
          await realtimeReady
        } catch (error) {
          log.warn('websocket upgrade rejected: realtime subscriber unavailable', { error })
          release()
          rejectUpgrade(socket, 503)
          return
        }
      }

      if (closing || socket.destroyed) {
        release()
        if (!socket.destroyed) rejectUpgrade(socket, 503)
        return
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request, {
          auth,
          params: parsed.value,
          ip,
          release,
        })
      })
    } catch (error) {
      log.warn('websocket upgrade failed', { error: error?.message ?? String(error) })
      release()
      rejectUpgrade(socket, 500)
    }
  }

  const upgradeHandler = (request, socket, head) => {
    void handleUpgrade(request, socket, head)
  }
  httpServer.on('upgrade', upgradeHandler)

  wss.on('connection', (socket, request, context) => {
    socket.isAlive = true
    const release = context?.release ?? (() => {})
    socket.once('close', release)

    try {
      attachConnection(socket, {
        hub: activeHub,
        auth: context?.auth ?? null,
        logger: log,
        metrics,
        params: {
          matchId: context?.params?.matchId ?? null,
          since: context?.params?.since ?? 0,
        },
        options: {
          maxBufferedBytes,
          maxBufferedEvents,
          slowClientCloseMs,
          reorderWaitMs,
          maxMalformedMessages,
          loadBallsSince: loadHistory,
          runMatchAction,
          verifySession: sessionVerifier,
          now,
        },
      })
      metrics.inc('connectionsTotal')
    } catch (error) {
      log.error('websocket connection setup failed', { error })
      release()
      try {
        socket.terminate()
      } catch {
        // Already closed.
      }
    }
  })

  // Protocol-level ping/pong reclaims sockets that died without a close frame.
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (socket.isAlive === false) {
        metrics.inc('connectionsClosed')
        try {
          socket.terminate()
        } catch {
          // Already closed.
        }
        continue
      }
      socket.isAlive = false
      try {
        socket.ping()
      } catch {
        try {
          socket.terminate()
        } catch {
          // Already closed.
        }
      }
    }
  }, heartbeatIntervalMs)
  heartbeat.unref?.()

  function stats() {
    const hubStats = activeHub.stats()
    return metrics.snapshot({
      activeConnections: hubStats.activeConnections,
      rooms: hubStats.rooms,
      connectionsLive: hubStats.connectionsLive,
      connectionsCatchingUp: hubStats.connectionsCatchingUp,
      authenticatedConnections: hubStats.authenticatedConnections,
      bufferedEvents: hubStats.bufferedEvents,
      reservedSlots: reservedTotal,
      acceptingConnections: !closing,
      path,
      limits: {
        maxConnections,
        maxConnectionsPerIp,
        maxMessageBytes,
        maxBufferedBytes,
        maxBufferedEvents,
        slowClientCloseMs,
        heartbeatIntervalMs,
      },
    })
  }

  const monitor =
    monitorIntervalMs > 0
      ? setInterval(() => {
          const snapshot = stats()
          log.info('websocket monitor', {
            activeConnections: snapshot.activeConnections,
            connectionsLive: snapshot.connectionsLive,
            connectionsCatchingUp: snapshot.connectionsCatchingUp,
            rooms: snapshot.rooms,
            bufferedEvents: snapshot.bufferedEvents,
            messagesSent: snapshot.messagesSent,
            deliveryLatencyMs: snapshot.deliveryLatencyMs,
            replayDurationMs: snapshot.replayDurationMs,
            backpressureDrops: snapshot.backpressureDrops,
            duplicatesDropped: snapshot.duplicatesDropped,
          })
        }, monitorIntervalMs)
      : null
  monitor?.unref?.()

  const gateway = {
    path,
    wss,
    hub: activeHub,
    metrics,
    stats,
    async close({ graceMs = 3000 } = {}) {
      if (closePromise) return closePromise
      closePromise = (async () => {
        closing = true
        clearInterval(heartbeat)
        if (monitor) clearInterval(monitor)

        const activeConnections = wss.clients.size
        for (const socket of wss.clients) {
          try {
            socket.realtime?.shutdown?.('server_shutdown')
            socket.close(WS_CLOSE_CODES.goingAway, 'Server shutting down')
          } catch {
            try {
              socket.terminate()
            } catch {
              // Already closed.
            }
          }
        }

        const deadline = Date.now() + graceMs
        while (wss.clients.size > 0 && Date.now() < deadline) {
          await delay(25)
        }
        for (const socket of wss.clients) {
          try {
            socket.terminate()
          } catch {
            // Already closed.
          }
        }

        await new Promise((resolve) => {
          wss.close(() => resolve())
        })
        httpServer.off('upgrade', upgradeHandler)
        activeHub.close()
        realtimeRegistry.unregister(gateway)
        log.info('websocket gateway closed', { connectionsClosed: activeConnections })
      })()
      return closePromise
    },
  }

  if (register) realtimeRegistry.register(gateway)
  return gateway
}
