import { z } from 'zod'

// Wire protocol (JSON text frames)
//
// Connection URL:
//   /ws?matchId=<id>&since=<seq>&ticket=<short-lived-single-use-ticket>
//
// Client -> server:
//   { "type": "ping" }
//   { "type": "subscribe", "matchId": "match-123" }          (legacy live-only room join)
//   { "type": "unsubscribe", "matchId": "match-123" }
//   { "type": "action", "matchId": "match-123", "action": "simulate.start" }
//   { "type": "action", "matchId": "match-123", "action": "simulate", "payload": { "action": "start" } }
//
// Server -> client:
//   { "type": "connection.ready", "data": { ... } }
//   { "type": "replay.start", "data": { "matchId", "since", "state": "CATCHING_UP" } }
//   { "type": "ball", "matchId", "seq", "innings", "overNumber", "ballNumber",
//     "totalRuns", "isLegal", "isWicket", ... }                (flat ball frame, also during replay)
//   { "type": "replay.complete", "data": { "matchId", "since", "lastSeq", "replayed", "buffered", "state": "LIVE" } }
//   { "type": "subscribed", "data": { "matchId", "room" } }
//   { "type": "unsubscribed", "data": { "matchId", "room" } }
//   { "type": "action.result", "data": { "matchId", "action", "result" } }
//   { "type": "pong", "data": { "serverTime" } }
//   { "type": "match.event", "data": { ... } }                (non-ball relayed match updates)
//   { "type": "chat.message", "data": { "id", "matchId", "text", "author", "authorId",
//     "initials", "tone", "at", "createdAt" } }               (approved fan chat broadcast)
//   { "type": "error", "error": { "code", "message", "details?" } }

export const WS_CLOSE_CODES = Object.freeze({
  normal: 1000,
  goingAway: 1001,
  protocolError: 1002,
  policyViolation: 1008,
  messageTooBig: 1009,
  internalError: 1011,
  tryAgainLater: 1013,
})

export const MAX_MESSAGE_BYTES = 8 * 1024
export const MAX_ROOMS_PER_CONNECTION = 25
export const MAX_SINCE = 2_147_483_647

const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
const TICKET_PATTERN = /^[A-Za-z0-9_-]{32,128}$/
const SINCE_PATTERN = /^\d{1,10}$/
const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T/

// Long-lived credentials must never travel in the URL (browser history, proxy
// logs, referrers). Only the short-lived single-use ticket is accepted.
const FORBIDDEN_CREDENTIAL_PARAMS = Object.freeze([
  'token',
  'access_token',
  'accessToken',
  'refresh_token',
  'refreshToken',
  'id_token',
  'jwt',
  'authorization',
])

const roomIdSchema = z
  .string()
  .trim()
  .regex(ROOM_ID_PATTERN, 'Must be 1-64 letters, numbers, hyphens or underscores.')

const simulateActionSchema = z.enum(['start', 'stop', 'reset'])

const actionPayloadSchema = z.object({ action: simulateActionSchema }).strict().optional()
const actionNameSchema = z.enum(['simulate', 'simulate.start', 'simulate.stop', 'simulate.reset'])

const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ping') }).strict(),
  z.object({ type: z.literal('subscribe'), matchId: roomIdSchema }).strict(),
  z.object({ type: z.literal('unsubscribe'), matchId: roomIdSchema }).strict(),
  z
    .object({
      type: z.literal('action'),
      matchId: roomIdSchema,
      action: actionNameSchema,
      payload: actionPayloadSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('match.action'),
      matchId: roomIdSchema,
      action: actionNameSchema,
      payload: actionPayloadSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('simulate'),
      matchId: roomIdSchema,
      action: simulateActionSchema,
    })
    .strict(),
])

// Messages published on the Redis realtime channel (and emitted to sockets).
// `frame` is passed through so canonical flat ball frames keep their fields;
// the bridge validates ball frames separately with `toBallFrame`.
export const realtimeEnvelopeSchema = z
  .object({
    room: z.string().regex(/^[a-z][a-z0-9_-]{0,31}:[A-Za-z0-9_-]{1,64}$/, 'Invalid room name.'),
    frame: z
      .object({
        type: z.string().trim().min(1).max(80),
      })
      .passthrough(),
    publishedAt: z.number().finite().nonnegative().optional(),
    source: z.string().trim().min(1).max(64).optional(),
    eventId: z.string().trim().min(1).max(128).optional(),
  })
  .strict()

export function matchRoom(matchId) {
  const parsed = roomIdSchema.safeParse(matchId)
  if (!parsed.success) throw new TypeError('Invalid match id.')
  return `match:${parsed.data}`
}

export function matchIdFromRoom(room) {
  if (typeof room !== 'string' || !room.startsWith('match:')) return null
  const matchId = room.slice('match:'.length)
  return ROOM_ID_PATTERN.test(matchId) ? matchId : null
}

// Validates the required connection contract. Returns an HTTP-style rejection
// status so the gateway can answer the upgrade with the right code.
export function parseConnectionParams(searchParams) {
  for (const key of FORBIDDEN_CREDENTIAL_PARAMS) {
    if (searchParams.has(key)) {
      return {
        ok: false,
        status: 400,
        error: {
          code: 'UNSUPPORTED_CREDENTIAL_PARAM',
          message: 'Long-lived tokens are not accepted in the WebSocket URL. Use a short-lived ticket.',
        },
      }
    }
  }

  const ticket = searchParams.get('ticket')
  if (ticket === null || ticket === '') {
    return {
      ok: false,
      status: 401,
      error: { code: 'TICKET_REQUIRED', message: 'A short-lived WebSocket ticket is required.' },
    }
  }
  if (!TICKET_PATTERN.test(ticket)) {
    return {
      ok: false,
      status: 401,
      error: { code: 'TICKET_INVALID', message: 'The WebSocket ticket is invalid.' },
    }
  }

  // matchId is optional only for the authenticated live-only handshake used by
  // existing internal clients; the match-centre contract always supplies it.
  const matchIdRaw = searchParams.get('matchId')
  let matchId = null
  if (matchIdRaw !== null) {
    if (!ROOM_ID_PATTERN.test(matchIdRaw)) {
      return {
        ok: false,
        status: 400,
        error: { code: 'INVALID_MATCH_ID', message: 'matchId must be 1-64 letters, numbers, hyphens or underscores.' },
      }
    }
    matchId = matchIdRaw
  }

  const sinceRaw = searchParams.get('since')
  let since = 0
  if (sinceRaw !== null && sinceRaw !== '') {
    if (!SINCE_PATTERN.test(sinceRaw)) {
      return {
        ok: false,
        status: 400,
        error: { code: 'INVALID_SINCE', message: 'since must be a non-negative integer sequence number.' },
      }
    }
    since = Number(sinceRaw)
    if (!Number.isSafeInteger(since) || since > MAX_SINCE) {
      return {
        ok: false,
        status: 400,
        error: { code: 'INVALID_SINCE', message: 'since is out of range.' },
      }
    }
  }

  return { ok: true, value: { ticket, matchId, since } }
}

export function parseClientMessage(raw) {
  let payload
  try {
    payload = JSON.parse(raw.toString('utf8'))
  } catch {
    return { ok: false, error: { code: 'INVALID_JSON', message: 'Messages must be valid JSON.' } }
  }

  const result = clientMessageSchema.safeParse(payload)
  if (!result.success) {
    return {
      ok: false,
      error: {
        code: 'INVALID_MESSAGE',
        message: 'Unsupported or malformed message.',
        details: result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    }
  }

  return { ok: true, message: result.data }
}

export function normalizeActionMessage(message) {
  if (message.action === 'simulate') {
    if (!message.payload?.action) {
      return {
        ok: false,
        error: { code: 'INVALID_MESSAGE', message: 'A simulate action requires payload.action (start, stop or reset).' },
      }
    }
    return { ok: true, action: `simulate.${message.payload.action}` }
  }
  if (message.payload && `simulate.${message.payload.action}` !== message.action) {
    return {
      ok: false,
      error: { code: 'INVALID_MESSAGE', message: 'payload.action conflicts with action.' },
    }
  }
  return { ok: true, action: message.action }
}

export function isInstantString(value) {
  return typeof value === 'string' && INSTANT_PATTERN.test(value)
}

export function serverFrame(type, data) {
  return JSON.stringify(data === undefined ? { type } : { type, data })
}

export function errorFrame(code, message, details) {
  return JSON.stringify({
    type: 'error',
    error: { code, message, ...(details !== undefined ? { details } : {}) },
  })
}
