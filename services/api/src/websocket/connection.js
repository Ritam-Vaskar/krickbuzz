import { randomUUID } from 'node:crypto'
import { WebSocket } from 'ws'
import { logger as defaultLogger } from '../lib/logger.js'
import { toBallFrame } from './ballEvents.js'
import { createRealtimeMetrics } from './metrics.js'
import {
  MAX_ROOMS_PER_CONNECTION,
  WS_CLOSE_CODES,
  errorFrame,
  matchRoom,
  normalizeActionMessage,
  parseClientMessage,
  serverFrame,
} from './protocol.js'

const DELIVERED_SEQ_MEMORY = 5000
const DEFAULT_REORDER_WAIT_MS = 40
const DEFAULT_MAX_MALFORMED_MESSAGES = 20
const CLOSE_FALLBACK_MS = 1000

const ALLOWED_ACTIONS = new Set(['simulate.start', 'simulate.stop', 'simulate.reset'])

function isOpen(socket) {
  return socket.readyState === WebSocket.OPEN
}

function abortableDelay(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve()
      return
    }
    const finish = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, ms)
    signal?.addEventListener('abort', finish, { once: true })
  })
}

function approximateBytes(value) {
  try {
    return Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value))
  } catch {
    return 0
  }
}

function createRoomState({ matchId, room, since = 0, state }) {
  return {
    matchId,
    room,
    since,
    state,
    lastSentSeq: since,
    deliveredSeqs: new Set(),
    deliveredOrder: [],
    buffer: [],
    bufferedBytes: 0,
    bufferedFlushed: 0,
    pendingLive: new Map(),
    reorderTimer: null,
    replayStartedAt: Date.now(),
    replayed: 0,
  }
}

export function attachConnection(
  socket,
  {
    hub,
    auth = null,
    logger = defaultLogger,
    metrics = createRealtimeMetrics(),
    params = { matchId: null, since: 0 },
    options = {},
  },
) {
  if (!hub) throw new TypeError('attachConnection requires a hub.')

  const connectionId = randomUUID()
  const log = logger.child({ connectionId })
  const controllerAbort = new AbortController()
  const now = options.now ?? (() => Date.now())

  const limits = {
    maxBufferedBytes: options.maxBufferedBytes ?? 1024 * 1024,
    maxBufferedEvents: options.maxBufferedEvents ?? 5000,
    slowClientCloseMs: options.slowClientCloseMs ?? 5000,
    reorderWaitMs: options.reorderWaitMs ?? DEFAULT_REORDER_WAIT_MS,
    maxMalformedMessages: options.maxMalformedMessages ?? DEFAULT_MAX_MALFORMED_MESSAGES,
  }
  const loadBallsSince = options.loadBallsSince
  const runMatchAction = options.runMatchAction
  const verifySession = options.verifySession

  const controller = {
    closed: false,
    primary: null,
    extraRooms: new Map(),
    slowTimer: null,
    malformedCount: 0,
    arrivalCounter: 0,
  }

  socket.connectionId = connectionId
  socket.auth = auth
  socket.isAlive = true
  socket.lastActivityAt = now()
  if (!socket.rooms) socket.rooms = new Set()

  hub.register(socket)

  function markDelivered(state, seq) {
    if (!state.deliveredSeqs.has(seq)) {
      state.deliveredSeqs.add(seq)
      state.deliveredOrder.push(seq)
      if (state.deliveredOrder.length > DELIVERED_SEQ_MEMORY) {
        const oldest = state.deliveredOrder.shift()
        state.deliveredSeqs.delete(oldest)
      }
    }
    if (seq > state.lastSentSeq) state.lastSentSeq = seq
  }

  function sendRaw(payload) {
    if (controller.closed || !isOpen(socket)) return false
    try {
      socket.send(payload, (error) => {
        if (error) log.debug('websocket send callback error', { error: error?.message })
      })
      metrics.inc('messagesSent')
      metrics.inc('bytesSent', Buffer.byteLength(payload))
      return true
    } catch (error) {
      log.debug('websocket send failed', { error: error?.message })
      return false
    }
  }

  function sendControl(type, data) {
    return sendRaw(serverFrame(type, data))
  }

  function sendError(code, message, details) {
    return sendRaw(errorFrame(code, message, details))
  }

  function cleanupRoomState(state) {
    if (!state) return
    if (state.reorderTimer) {
      clearTimeout(state.reorderTimer)
      state.reorderTimer = null
    }
    state.buffer.length = 0
    state.bufferedBytes = 0
    state.pendingLive.clear()
  }

  function shutdown(reason = 'shutdown') {
    if (controller.closed) return
    controller.closed = true
    controllerAbort.abort(reason)
    if (controller.slowTimer) {
      clearTimeout(controller.slowTimer)
      controller.slowTimer = null
    }
    cleanupRoomState(controller.primary)
    for (const state of controller.extraRooms.values()) cleanupRoomState(state)
  }

  function closeWith(code, reason) {
    if (controller.closed) return
    shutdown(reason)
    try {
      if (socket.readyState === WebSocket.OPEN) {
        socket.close(code, reason)
      } else if (socket.readyState === WebSocket.CONNECTING) {
        socket.terminate?.()
      }
    } catch {
      try {
        socket.terminate?.()
      } catch {
        // Already closed.
      }
    }
    const fallback = setTimeout(() => {
      if (socket.readyState !== WebSocket.CLOSED) {
        try {
          socket.terminate?.()
        } catch {
          // Already closed.
        }
      }
    }, CLOSE_FALLBACK_MS)
    fallback.unref?.()
  }

  function markSlowClient() {
    if (controller.closed || controller.slowTimer) return
    controller.slowTimer = setTimeout(() => {
      controller.slowTimer = null
      if (controller.closed || !isOpen(socket)) return
      if (socket.bufferedAmount > limits.maxBufferedBytes) {
        metrics.inc('slowClientsClosed')
        log.warn('closing slow websocket client', {
          bufferedAmount: socket.bufferedAmount,
          maxBufferedBytes: limits.maxBufferedBytes,
        })
        closeWith(WS_CLOSE_CODES.tryAgainLater, 'Slow client')
      }
    }, limits.slowClientCloseMs)
    controller.slowTimer.unref?.()
  }

  // Live delivery is best-effort under backpressure: once the socket buffer is
  // above the high-water mark, ball frames are dropped and a slow client is
  // closed unless it drains. Clients can reconnect with their last seq.
  function sendBallNow(state, frame, meta, { replayed = false } = {}) {
    if (controller.closed || !isOpen(socket)) return 'closed'

    if (socket.bufferedAmount > limits.maxBufferedBytes) {
      metrics.inc('backpressureDrops')
      markSlowClient()
      // Advance the sequence cursor so the next frame is treated as
      // contiguous; the dropped frame is recoverable via reconnect + since.
      markDelivered(state, frame.seq)
      return 'dropped'
    }

    const payload = JSON.stringify(replayed ? { ...frame, replayed: true } : frame)
    const sent = sendRaw(payload)
    if (!sent) return 'closed'

    if (replayed) {
      metrics.inc('ballsReplayed')
    } else {
      metrics.inc('ballsLive')
      if (Number.isFinite(meta?.publishedAt)) {
        metrics.observeDeliveryLatency(Math.max(0, now() - meta.publishedAt))
      }
    }

    markDelivered(state, frame.seq)
    return 'sent'
  }

  async function sendWithBackpressure(payload) {
    const deadline = now() + Math.max(limits.slowClientCloseMs, 100)
    while (!controller.closed) {
      if (!isOpen(socket)) return false
      if (socket.bufferedAmount <= limits.maxBufferedBytes) {
        return sendRaw(payload)
      }
      if (now() >= deadline) {
        metrics.inc('slowClientsClosed')
        closeWith(WS_CLOSE_CODES.tryAgainLater, 'Slow client during replay')
        return false
      }
      await abortableDelay(5, controllerAbort.signal)
    }
    return false
  }

  function scheduleReorderFlush(state) {
    if (state.reorderTimer || controller.closed) return
    state.reorderTimer = setTimeout(() => {
      state.reorderTimer = null
      if (controller.closed || state.pendingLive.size === 0) return
      const pending = [...state.pendingLive.values()].sort((left, right) => left.frame.seq - right.frame.seq)
      state.pendingLive.clear()
      for (const item of pending) {
        if (item.frame.seq <= state.lastSentSeq || state.deliveredSeqs.has(item.frame.seq)) continue
        sendBallNow(state, item.frame, item.meta)
      }
    }, limits.reorderWaitMs)
    state.reorderTimer.unref?.()
  }

  function drainContiguousPending(state) {
    while (state.pendingLive.has(state.lastSentSeq + 1)) {
      const seq = state.lastSentSeq + 1
      const item = state.pendingLive.get(seq)
      state.pendingLive.delete(seq)
      if (state.deliveredSeqs.has(seq)) continue
      sendBallNow(state, item.frame, item.meta)
    }
    if (state.pendingLive.size === 0 && state.reorderTimer) {
      clearTimeout(state.reorderTimer)
      state.reorderTimer = null
    }
  }

  function handleLiveBall(state, ball, meta) {
    if (state.deliveredSeqs.has(ball.seq) || ball.seq <= state.lastSentSeq) {
      metrics.inc('duplicatesDropped')
      return 'dropped'
    }

    if (ball.seq === state.lastSentSeq + 1) {
      const outcome = sendBallNow(state, ball, meta)
      drainContiguousPending(state)
      return outcome
    }

    if (state.pendingLive.size >= limits.maxBufferedEvents) {
      metrics.inc('bufferedOverflows')
      closeWith(WS_CLOSE_CODES.tryAgainLater, 'Out-of-order buffer overflow')
      return 'closed'
    }
    state.pendingLive.set(ball.seq, { frame: ball, meta })
    metrics.inc('outOfOrderBuffered')
    scheduleReorderFlush(state)
    return 'queued'
  }

  function bufferLiveEvent(primary, frame, meta) {
    const bytes = approximateBytes(frame)
    if (
      primary.buffer.length >= limits.maxBufferedEvents ||
      primary.bufferedBytes + bytes > limits.maxBufferedBytes
    ) {
      metrics.inc('bufferedOverflows')
      closeWith(WS_CLOSE_CODES.tryAgainLater, 'Replay buffer overflow')
      return 'closed'
    }

    primary.buffer.push({
      frame,
      meta,
      seq: frame.type === 'ball' ? frame.seq : null,
      arrival: ++controller.arrivalCounter,
      bytes,
    })
    primary.bufferedBytes += bytes
    if (frame.type === 'ball') metrics.inc('ballsBuffered')
    return 'buffered'
  }

  function resetLiveSequence(state) {
    state.lastSentSeq = 0
    state.since = 0
    state.deliveredSeqs.clear()
    state.deliveredOrder.length = 0
    state.pendingLive.clear()
    if (state.reorderTimer) {
      clearTimeout(state.reorderTimer)
      state.reorderTimer = null
    }
  }

  function isResetFrame(frame) {
    return (
      frame?.type === 'match.reset' ||
      (frame?.type === 'match.event' && frame.data?.kind === 'match.reset')
    )
  }

  function extractBallFrame(frame, matchId) {
    if (frame?.type === 'ball') {
      return toBallFrame(frame, { matchId: frame.matchId ?? matchId })
    }
    if (frame?.type === 'match.event' && frame.data && typeof frame.data === 'object' && frame.data.kind === 'ball') {
      return toBallFrame(frame.data, { matchId })
    }
    return null
  }

  function isBallLike(frame) {
    return (
      frame?.type === 'ball' ||
      (frame?.type === 'match.event' && frame.data && typeof frame.data === 'object' && frame.data.kind === 'ball')
    )
  }

  // Hub → connection delivery entry point. While a match room is CATCHING_UP,
  // every live frame is buffered; once LIVE, balls pass through the sequence
  // gate and other events are forwarded directly.
  function deliver(room, frame, meta = {}) {
    if (controller.closed || !frame) return 'ignored'

    const primary = controller.primary
    if (primary && room === primary.room) {
      if (isBallLike(frame)) {
        const ball = extractBallFrame(frame, primary.matchId)
        if (!ball || ball.matchId !== primary.matchId) return 'ignored'
        if (primary.state === 'CATCHING_UP') return bufferLiveEvent(primary, ball, meta)
        return handleLiveBall(primary, ball, meta)
      }

      if (isResetFrame(frame)) resetLiveSequence(primary)
      if (primary.state === 'CATCHING_UP') return bufferLiveEvent(primary, frame, meta)
      return sendRaw(JSON.stringify(frame)) ? 'sent' : 'closed'
    }

    const extra = controller.extraRooms.get(room)
    if (!extra) return 'ignored'

    if (isBallLike(frame)) {
      const ball = extractBallFrame(frame, extra.matchId)
      if (!ball || ball.matchId !== extra.matchId) return 'ignored'
      if (isResetFrame(frame)) resetLiveSequence(extra)
      return handleLiveBall(extra, ball, meta)
    }

    if (isResetFrame(frame)) resetLiveSequence(extra)
    return sendRaw(JSON.stringify(frame)) ? 'sent' : 'closed'
  }

  async function runCatchUp(primary) {
    sendControl('replay.start', {
      matchId: primary.matchId,
      since: primary.since,
      state: 'CATCHING_UP',
    })

    let loaded
    try {
      loaded = await loadBallsSince(primary.matchId, primary.since)
    } catch (error) {
      if (controller.closed) return
      metrics.inc('replayErrors')
      log.error('websocket history replay failed', { matchId: primary.matchId, error })
      sendError('REPLAY_FAILED', 'Unable to replay missed balls right now.')
      closeWith(WS_CLOSE_CODES.internalError, 'Replay failed')
      return
    }
    if (controller.closed) return

    const frames = []
    const loadedFrames = Array.isArray(loaded) ? loaded : []
    for (const item of loadedFrames) {
      const frame = toBallFrame(item)
      if (!frame || frame.matchId !== primary.matchId) continue
      frames.push(frame)
    }
    frames.sort((left, right) => left.seq - right.seq)

    for (const frame of frames) {
      if (controller.closed) return
      if (frame.seq <= primary.since) continue
      if (primary.deliveredSeqs.has(frame.seq)) {
        metrics.inc('duplicatesDropped')
        continue
      }
      const payload = JSON.stringify({ ...frame, replayed: true })
      const sent = await sendWithBackpressure(payload)
      if (!sent) return
      metrics.inc('ballsReplayed')
      primary.replayed += 1
      markDelivered(primary, frame.seq)
    }

    // Flush live events that arrived after the Redis subscription and DB query
    // started. New arrivals keep landing in `primary.buffer` while batches are
    // being written, so loop until it is empty; the final empty check and the
    // CATCHING_UP → LIVE transition run without an await between them.
    while (!controller.closed) {
      if (primary.buffer.length === 0) break
      const batch = primary.buffer.splice(0)
      for (const item of batch) {
        primary.bufferedBytes = Math.max(0, primary.bufferedBytes - item.bytes)
      }
      batch.sort((left, right) => {
        const leftSeq = left.seq ?? Number.POSITIVE_INFINITY
        const rightSeq = right.seq ?? Number.POSITIVE_INFINITY
        if (leftSeq !== rightSeq) return leftSeq - rightSeq
        return left.arrival - right.arrival
      })

      for (const item of batch) {
        if (controller.closed) return
        if (item.frame.type === 'ball') {
          const seq = item.frame.seq
          if (primary.deliveredSeqs.has(seq) || seq <= primary.lastSentSeq) {
            metrics.inc('duplicatesDropped')
            continue
          }
          const payload = JSON.stringify(item.frame)
          const sent = await sendWithBackpressure(payload)
          if (!sent) return
          metrics.inc('ballsLive')
          if (Number.isFinite(item.meta?.publishedAt)) {
            metrics.observeDeliveryLatency(Math.max(0, now() - item.meta.publishedAt))
          }
          markDelivered(primary, seq)
        } else {
          if (!sendRaw(JSON.stringify(item.frame))) return
        }
        primary.bufferedFlushed += 1
      }
    }
    if (controller.closed) return

    sendRaw(
      serverFrame('replay.complete', {
        matchId: primary.matchId,
        since: primary.since,
        lastSeq: primary.lastSentSeq,
        replayed: primary.replayed,
        buffered: primary.bufferedFlushed,
        state: 'LIVE',
      }),
    )
    primary.state = 'LIVE'
    metrics.recordReplayDuration(now() - primary.replayStartedAt)
    metrics.inc('replaysCompleted')
    log.debug('websocket catch-up complete', {
      matchId: primary.matchId,
      since: primary.since,
      lastSeq: primary.lastSentSeq,
      replayed: primary.replayed,
      buffered: primary.bufferedFlushed,
    })
  }

  function handleSubscribe(message) {
    const room = matchRoom(message.matchId)
    if (controller.primary?.room === room || controller.extraRooms.has(room)) {
      sendControl('subscribed', { matchId: message.matchId, room })
      return
    }
    if (!hub.join(socket, room)) {
      sendError('ROOM_LIMIT_REACHED', `A connection may follow at most ${MAX_ROOMS_PER_CONNECTION} matches.`)
      return
    }
    controller.extraRooms.set(room, createRoomState({ matchId: message.matchId, room, state: 'LIVE' }))
    sendControl('subscribed', { matchId: message.matchId, room })
  }

  function handleUnsubscribe(message) {
    const room = matchRoom(message.matchId)
    const extra = controller.extraRooms.get(room)
    if (extra) {
      cleanupRoomState(extra)
      controller.extraRooms.delete(room)
    }
    if (controller.primary?.room === room) {
      hub.leave(socket, room)
    } else if (extra) {
      hub.leave(socket, room)
    }
    sendControl('unsubscribed', { matchId: message.matchId, room })
  }

  async function handleAction(message) {
    const normalized = normalizeActionMessage(message)
    if (!normalized.ok) {
      metrics.inc('actionsRejected')
      sendError(normalized.error.code, normalized.error.message)
      return
    }
    if (!ALLOWED_ACTIONS.has(normalized.action)) {
      metrics.inc('actionsRejected')
      sendError('UNSUPPORTED_ACTION', 'This match action is not supported over WebSocket.')
      return
    }
    if (!auth?.userId || !auth?.sessionId) {
      metrics.inc('actionsRejected')
      sendError('UNAUTHENTICATED', 'Authentication is required for match actions.')
      return
    }

    let identity = null
    try {
      identity = verifySession ? await verifySession(auth) : auth
    } catch (error) {
      log.warn('websocket action session verification failed', { error })
      identity = null
    }
    if (controller.closed) return
    if (!identity) {
      metrics.inc('actionsRejected')
      sendError('SESSION_INVALID', 'Your session is no longer valid for match actions.')
      return
    }
    if (identity.role !== 'ADMIN') {
      metrics.inc('actionsRejected')
      sendError('FORBIDDEN', 'Admin privileges are required for this match action.')
      return
    }
    if (typeof runMatchAction !== 'function') {
      metrics.inc('actionsRejected')
      sendError('ACTION_UNAVAILABLE', 'Match actions are not available on this server.')
      return
    }

    try {
      const result = await runMatchAction({
        action: normalized.action,
        matchId: message.matchId,
        auth: identity,
      })
      if (controller.closed) return
      metrics.inc('actionsAuthorized')
      sendControl('action.result', {
        matchId: message.matchId,
        action: normalized.action,
        result: result ?? null,
      })
    } catch (error) {
      metrics.inc('actionsRejected')
      log.warn('websocket match action failed', { action: normalized.action, error })
      sendError(error?.code ?? 'ACTION_FAILED', error?.message ?? 'Unable to perform the match action.')
    }
  }

  socket.on('pong', () => {
    socket.isAlive = true
    socket.lastActivityAt = now()
  })

  socket.on('error', (error) => {
    log.warn('websocket connection error', { error: error?.message ?? String(error) })
  })

  socket.on('close', (code) => {
    shutdown('socket_closed')
    hub.unregister(socket)
    log.debug('websocket connection closed', { code })
  })

  socket.on('message', (raw, isBinary) => {
    socket.isAlive = true
    socket.lastActivityAt = now()
    if (controller.closed) return

    if (isBinary) {
      metrics.inc('binaryMessages')
      sendError('INVALID_MESSAGE', 'Binary messages are not supported.')
      controller.malformedCount += 1
      if (controller.malformedCount >= limits.maxMalformedMessages) {
        closeWith(WS_CLOSE_CODES.policyViolation, 'Too many malformed messages')
      }
      return
    }

    const parsed = parseClientMessage(raw)
    if (!parsed.ok) {
      metrics.inc('malformedMessages')
      sendError(parsed.error.code, parsed.error.message, parsed.error.details)
      controller.malformedCount += 1
      if (controller.malformedCount >= limits.maxMalformedMessages) {
        closeWith(WS_CLOSE_CODES.policyViolation, 'Too many malformed messages')
      }
      return
    }

    const message = parsed.message
    if (message.type === 'ping') {
      sendControl('pong', { serverTime: new Date().toISOString() })
    } else if (message.type === 'subscribe') {
      handleSubscribe(message)
    } else if (message.type === 'unsubscribe') {
      handleUnsubscribe(message)
    } else if (message.type === 'action' || message.type === 'match.action') {
      void handleAction(message)
    } else if (message.type === 'simulate') {
      void handleAction({
        type: 'action',
        matchId: message.matchId,
        action: `simulate.${message.action}`,
      })
    }
  })

  controller.primary = params.matchId
    ? createRoomState({
        matchId: params.matchId,
        room: matchRoom(params.matchId),
        since: params.since ?? 0,
        state: 'CATCHING_UP',
      })
    : null

  controller.deliver = deliver
  controller.shutdown = shutdown
  controller.close = closeWith
  controller.getState = () => ({
    state: controller.primary?.state ?? 'AUTHENTICATED',
    matchId: controller.primary?.matchId ?? null,
    since: controller.primary?.since ?? null,
    lastSentSeq: controller.primary?.lastSentSeq ?? null,
    bufferedEvents: controller.primary?.buffer.length ?? 0,
    pendingLive: controller.primary?.pendingLive.size ?? 0,
    closed: controller.closed,
  })
  socket.realtime = controller

  sendControl('connection.ready', {
    connectionId,
    authenticated: Boolean(auth),
    userId: auth?.userId ?? null,
    role: auth?.role ?? null,
    matchId: params.matchId ?? null,
    since: params.matchId ? (params.since ?? 0) : null,
    state: controller.primary?.state ?? 'AUTHENTICATED',
    serverTime: new Date().toISOString(),
  })

  if (controller.primary) {
    // Subscribe/join the room BEFORE querying history. Any live frame arriving
    // during the query or replay is buffered on this connection.
    hub.join(socket, controller.primary.room)
    void runCatchUp(controller.primary).catch((error) => {
      if (controller.closed) return
      metrics.inc('replayErrors')
      log.error('websocket catch-up failed', { matchId: controller.primary?.matchId, error })
      closeWith(WS_CLOSE_CODES.internalError, 'Catch-up failed')
    })
  }

  log.debug('websocket connection established', {
    authenticated: Boolean(auth),
    userId: auth?.userId ?? null,
    matchId: params.matchId ?? null,
    since: params.matchId ? (params.since ?? 0) : null,
  })

  return { connectionId, controller, log }
}
