# Krikbuzz Live — WebSocket Hub

Native `ws` WebSocket hub for live match delivery, with PostgreSQL history replay and
Redis Pub/Sub fan-out across API instances. JavaScript ES modules only.

## Connection contract

```
ws(s)://<host>/ws?matchId=<id>&since=<seq>&ticket=<short-lived-ticket>
```

| Param | Rules |
| ----- | ----- |
| `matchId` | 1–64 chars `[A-Za-z0-9_-]`. Required for match-centre clients. Omitting it is kept only for the authenticated live-only handshake. |
| `since` | Non-negative integer sequence (`0..2147483647`), defaults to `0`. Replay delivers every ball with `seq > since`. |
| `ticket` | Short-lived, single-use ticket from `POST /api/auth/ws-ticket` (`Authorization: Bearer <access token>`). Never put access/refresh tokens in the URL: any `token`, `access_token`, `accessToken`, `refresh_token`, `refreshToken`, `id_token`, `jwt` or `authorization` query parameter is rejected with `400`. |

Upgrade rejection codes:

- `400` invalid `matchId` / `since` / forbidden credential query parameter
- `401` missing, malformed, invalid, expired or already-reused ticket
- `403` `Origin` not in the CORS allowlist
- `404` wrong path
- `503` ticket store unavailable, realtime subscriber unavailable, connection limit reached, or server shutting down

### Authentication flow

1. `POST /api/auth/ws-ticket` issues a random 32-byte opaque ticket and stores
   `ws:ticket:<sha256(ticket)>` in Redis with a short TTL (`WS_TICKET_TTL_SECONDS`, default 45s).
2. The upgrade handler validates the query, reserves a connection slot, then consumes the ticket with an atomic Redis Lua `GET` + `DEL` script (`wsTicket.service.js`). Exactly one handshake can redeem a ticket.
3. The consumed ticket contains `{ userId, role, sessionId }`. The handler re-reads `AuthSession` + `User` from PostgreSQL and rejects revoked, expired, inactive/idle sessions or inactive accounts. Role and user info come from the database, never only from the ticket.
4. The authenticated identity `{ userId, role, sessionId, familyId, name, email }` is attached to the socket (`socket.auth`) and a safe subset is sent in `connection.ready`.
5. Ticket values and ticket-bearing URLs are never logged.

### Protected match actions

Client-to-server actions (`{ "type": "action", "matchId", "action": "simulate.start" }`,
`action` + `payload.action`, `match.action`, or `simulate` alias) are authorized on the
server before execution:

- connection must be authenticated,
- the backing session/user is re-verified against PostgreSQL on every action (revocation and role demotion take effect immediately),
- the action must be in the allowlist and require role `ADMIN`,
- failures return an `error` frame (`FORBIDDEN`, `SESSION_INVALID`, `UNSUPPORTED_ACTION`) and never call the action handler.

## Wire frames

Ball frames are flat JSON so clients can consume them directly:

```json
{
  "type": "ball",
  "matchId": "match_123",
  "seq": 43,
  "innings": 1,
  "overNumber": 7,
  "ballNumber": 4,
  "totalRuns": 6,
  "isLegal": true,
  "isWicket": false,
  "batter": "Aryan Mehta",
  "bowler": "Luke Ferreira",
  "deliveredAt": "2026-12-22T14:10:43.000Z"
}
```

Replayed history frames also carry `"replayed": true`. Optional extra fields
(`inningsId`, `ballId`, `runsOffBat`, `extras`, `extraType`, `nonStriker`,
`wicketDetails`, `createdAt`, `source`) are included when known.

Lifecycle / control frames:

| Direction | Frame |
| --------- | ----- |
| S → C | `{ "type": "connection.ready", "data": { "connectionId", "authenticated", "userId", "role", "matchId", "since", "state", "serverTime" } }` |
| S → C | `{ "type": "replay.start", "data": { "matchId", "since", "state": "CATCHING_UP" } }` |
| S → C | `{ "type": "replay.complete", "data": { "matchId", "since", "lastSeq", "replayed", "buffered", "state": "LIVE" } }` |
| C → S | `{ "type": "ping" }` → `{ "type": "pong", "data": { "serverTime" } }` |
| C → S | `{ "type": "subscribe", "matchId" }` / `{ "type": "unsubscribe", "matchId" }` (live-only extra room, max 25) |
| S → C | `{ "type": "subscribed" / "unsubscribed", "data": { "matchId", "room" } }` |
| C → S | `{ "type": "action", "matchId", "action": "simulate.start" }` → `{ "type": "action.result", "data": { "matchId", "action", "result" } }` |
| S → C | non-ball match updates (e.g. `match.event` with `data.kind = "match.reset"`) |
| S → C | `{ "type": "chat.message", "data": { "id", "matchId", "text", "author", "authorId", "initials", "tone", "at", "createdAt" } }` (approved fan chat broadcast to the match room) |
| S → C | `{ "type": "error", "error": { "code", "message", "details?" } }` |

### Fan chat broadcasts

Fan chat uses this same WebSocket gateway and Redis fan-out; it never opens a second socket path and it never puts AI calls in the ball broadcast path. A client posts a message over HTTP (`POST /api/matches/:id/chat`). After authentication, Redis rate limiting, local abuse checks, AI moderation and PostgreSQL persistence, the chat service publishes a `chat.message` frame on `REALTIME_CHANNEL` for room `match:<matchId>`. Each API instance's bridge re-validates the frame with `toChatFrame` (a strict public-field allowlist that strips any moderation metadata) and broadcasts it through its hub to every socket in that match room, including extra subscribed rooms and sockets flushing catch-up buffers. Chat history is fetched over HTTP with `GET /api/matches/:id/chat`; WebSocket delivery is live-only.

The moderation metadata (`moderationStatus`, `moderationReason`, `moderatedAt`, `moderatedById`) is never part of the chat frame, and provider errors fail closed on the HTTP path (`503 MODERATION_UNAVAILABLE`) rather than allowing, storing or broadcasting the message.

`match.reset` resets the per-connection sequence framing so the next ball stream starting at
seq 1 is accepted again.

## Reconnect and replay algorithm

State per match connection:

- `CATCHING_UP`: room joined, history querying/replaying, live frames buffered.
- `LIVE`: live delivery with sequence deduplication and small out-of-order reorder window.

Steps (implemented in `src/websocket/connection.js`):

1. **Join the room before querying.** The connection joins `match:<matchId>` in the hub while still `CATCHING_UP`. The server's Redis subscriber (`createRealtimeBridge`) is already subscribed to `REALTIME_CHANNEL` before the HTTP server starts listening (`server.js` awaits `bridge.start()` before `listen`). Therefore every live frame published after this point is received and buffered.
2. **Query PostgreSQL.** `createBallHistoryLoader` pages through `Ball` rows where `matchId = ? AND seq > since`, ordered ascending, and normalizes them to ball frames. PostgreSQL is always the historical source of truth; Redis Pub/Sub is transport only.
3. **Send missed balls in ascending order.** Frames are sorted by `seq` and deduplicated against the connection's delivered-sequence set. No new live frame is sent yet.
4. **Flush buffered live events.** Buffered frames are sorted ascending by `seq` (non-ball frames after balls, in arrival order). Any frame with a sequence already replayed or already delivered is dropped as a duplicate. A flush loop keeps draining as new live frames arrive during backpressure-aware writes.
5. **Atomic transition to `LIVE`.** When the buffer is empty, `replay.complete` is written and `state` is switched to `LIVE` synchronously (no `await` between the empty check and the state change). From that moment new frames are delivered live.
6. **Live dedupe / ordering.** Live balls with `seq === lastSentSeq + 1` are sent immediately. Duplicates or sequences `<= lastSentSeq` are dropped. A future sequence with a gap is held briefly (`reorderWaitMs`, default 40ms) and flushed ascending; if the missing ball fills the gap sooner it is sent immediately and the pending contiguous run drains.

Why a reconnecting client neither misses nor duplicates balls:

- **No missing balls:** subscription is established before the DB query; any event committed/published after the query snapshot lands in the buffer and is flushed after history. Events committed before the query are returned by PostgreSQL.
- **No duplicates:** replay and buffer flush share the same per-connection delivered-sequence set and monotonic `lastSentSeq`; an event that is both in history and in the live buffer is delivered once (replay copy).
- **No gap at the boundary:** the transition happens only after the buffer is drained, so no frame can slip between "replay done" and "live attached".

### Reconnect test scenarios

Covered by `test/websocket.unit.test.js` (deterministic fakes, runnable without Postgres/Redis) and `test/websocket.integration.test.js` (real PostgreSQL + Redis through `startTestServer`):

1. **Missed-ball replay:** DB has seq 1..5, connect `since=2` → receives 3,4,5 ascending with `replayed: true`, then `replay.complete`.
2. **Subscribe-before-query race:** pause the history loader; publish live seq 6, 3 (dup), 5, 4 (dup), 7; release loader → receives 3,4,5,6,7 exactly once ascending.
3. **Boundary transition:** after `replay.complete`, live seq 8 arrives immediately; duplicate seq 7 is dropped.
4. **Reconnect after disconnect:** receive 1..3, disconnect; persist 4,5; reconnect `since=3` while pausing the loader; persist 6 and publish live 7,8 + duplicate 5 during catch-up → receives 4,5,6,7,8 once ascending; then live 9.
5. **Reconnect at latest seq:** connect `since=8` → zero replayed balls, `lastSeq=8`, no duplicates.
6. **Two API instances:** two gateways/hubs/bridges on one Redis Pub/Sub bus; both clients receive each canonical and legacy ball event within one second.
7. **Malformed frames, oversized payload, heartbeat, limits, backpressure, graceful shutdown** (see unit test file).

The integration test file uses real DB rows, real Redis Pub/Sub publishing (`publishBallEvent` and legacy `match.event` wrapper), real HTTP-issued tickets and a second API instance sharing Redis/PostgreSQL.

## Fan-out pipeline and Kafka

```
recordBall transaction commits in PostgreSQL
  -> producer (simulator/scorer) calls publishBallEvent(redis, ...)
  -> Redis Pub/Sub channel REALTIME_CHANNEL (krikbuzz:realtime)
  -> every API instance's realtime bridge (createRealtimeBridge)
  -> instance hub broadcasts to room match:<matchId>
  -> per-connection state machine buffers/replays/dedupes -> socket
```

`publishBallEvent` publishes canonical flat ball frames; `publishRealtimeMessage` and the
bridge also accept the legacy `{ type: "match.event", data: { kind: "ball", ... } }` wrapper
and normalize it. Matching/reset/non-ball events pass through as-is. If a Kafka
Kafka-to-Redis pipeline is added, its consumer should publish normalized ball frames to this
same Redis channel (`publishBallEvent`) rather than creating a second WebSocket event path.

The existing event-bus/relay worker (`workers/matchEventRelay.js`) also publishes to the
same Redis channel, so points accumulated through the durable outbox path converge on the
same bridge.

## Performance, limits and operations

- **Heartbeat:** protocol ping/pong every `WS_HEARTBEAT_INTERVAL_MS` (default 30s); a socket that misses a pong is terminated. Clients may also send `{ "type": "ping" }`.
- **Message size:** `ws` `maxPayload = WS_MAX_MESSAGE_BYTES` (default 8 KB); oversized frames close with `1009`. Malformed JSON/binary/unknown frames get an `error` frame; repeated malformed frames close with `1008`.
- **Backpressure:** `WS_MAX_BUFFERED_BYTES` (default 1 MiB) is the per-socket high-water mark. Live ball frames are dropped while above it (`backpressureDrops`) and a slow client is closed with `1013` after `WS_SLOW_CLIENT_CLOSE_MS`. During replay, writes wait for the socket to drain and close with `1013` if it stays blocked beyond the timeout. Live frames buffered during catch-up are bounded by `WS_MAX_BUFFERED_EVENTS` and `WS_MAX_BUFFERED_BYTES`; overflow closes the socket with `1013` (client can reconnect with `since`).
- **Connection limits:** `WS_MAX_CONNECTIONS` (global) and `WS_MAX_CONNECTIONS_PER_IP`; over-limit upgrades get `503` with `Retry-After: 5`. Slots are reserved before async ticket verification and released on socket close.
- **Graceful shutdown:** `gateway.close()` rejects new upgrades with `503`, aborts in-flight replays, closes clients with `1001 Server shutting down`, waits up to 3s and terminates leftovers; the Redis subscriber is stopped and the HTTP server closed.
- **Monitoring:** every gateway tracks active/live/catching-up connections, rooms, buffered events, sent frames/bytes, replayed/live balls, duplicate drops, backpressure drops, slow-client closes, replay durations and delivery latency (publisher timestamp → socket send). Periodic `websocket monitor` log lines (`WS_MONITOR_INTERVAL_MS`, default 30s) and `GET /api/health/realtime` expose these stats across instances in the process.

## Configuration

| Variable | Default | Purpose |
| -------- | ------- | ------- |
| `WS_PATH` | `/ws` | Upgrade path |
| `WS_HEARTBEAT_INTERVAL_MS` | `30000` | Ping/pong interval |
| `WS_TICKET_TTL_SECONDS` | `45` | Ticket lifetime |
| `WS_MAX_CONNECTIONS` | `2000` | Global connection cap |
| `WS_MAX_CONNECTIONS_PER_IP` | `100` | Per-IP connection cap |
| `WS_MAX_MESSAGE_BYTES` | `8192` | Max inbound frame size |
| `WS_MAX_BUFFERED_BYTES` | `1048576` | Socket high-water / replay buffer byte cap |
| `WS_MAX_BUFFERED_EVENTS` | `5000` | Replay/out-of-order buffer event cap |
| `WS_REPLAY_PAGE_SIZE` | `500` | PostgreSQL history page size |
| `WS_SLOW_CLIENT_CLOSE_MS` | `5000` | Slow client close timeout |
| `WS_MONITOR_INTERVAL_MS` | `30000` | Monitor log interval |
| `REALTIME_CHANNEL` | `krikbuzz:realtime` | Redis Pub/Sub channel |

## Client example

```js
async function connectMatch({ matchId, since, ticket, apiUrl }) {
  const ws = new WebSocket(
    `${apiUrl.replace(/^http/, 'ws')}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}&ticket=${encodeURIComponent(ticket)}`,
  )
  let lastSeq = since
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (message.type === 'ball') {
      if (message.seq <= lastSeq) return
      lastSeq = message.seq
      renderBall(message)
    }
  }
  ws.onclose = async () => {
    const nextTicket = await requestWsTicket()
    connectMatch({ matchId, since: lastSeq, ticket: nextTicket, apiUrl })
  }
  return ws
}
```
