# Krikbuzz Live — API & WebSocket Contract

Base URL (local development): `http://localhost:4000/api`  
WebSocket URL (local development): `ws://localhost:4000/ws`

All request and response bodies are JSON. Protected endpoints accept `Authorization: Bearer <accessToken>`. Cookie-authenticated state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) require `x-csrf-token` matching the `kb_csrf_token` cookie (issued by `GET /api/csrf-token`) and an allowlisted `Origin`.

---

## Health & Security

### `GET /api/health`
Liveness probe (unauthenticated, no rate limit).
- **200 OK**:
```json
{ "status": "ok" }
```

### `GET /api/health/ready`
Readiness probe checking PostgreSQL (`SELECT 1`) and Redis (`PING`).
- **200 OK** when healthy, **503 Service Unavailable** when a dependency is down.

### `GET /api/health/realtime`
Returns WebSocket hub and delivery latency metrics (`activeConnections`, `rooms`, `messagesSent`, `backpressureDrops`, `duplicatesDropped`).

### `GET /api/csrf-token`
Issues the `kb_csrf_token` cookie and returns `{ "data": { "csrfToken": "...", "headerName": "x-csrf-token" } }`.

---

## Authentication (`/api/auth`)

### `POST /api/auth/signup`
Registers a `FAN` user (role escalation is rejected by strict validation).
- **Body**: `{ "name": "Aarav Fan", "email": "fan@example.com", "password": "..." }`
- **201 Created**: `{ "token": "<10m access JWT>", "user": { "id", "email", "name", "role", "status" } }`
- Sets `HttpOnly` refresh cookie (`kb_refresh_token`, `Path=/api/auth`).

### `POST /api/auth/login`
Authenticates an existing user with Argon2id verification.
- **Body**: `{ "email": "...", "password": "..." }`
- **200 OK**: `{ "token": "<10m access JWT>", "user": { ... } }` + `HttpOnly` refresh cookie.
- **401 Unauthorized**: generic `INVALID_CREDENTIALS` error.

### `POST /api/auth/refresh`
Rotates the opaque refresh token from the `kb_refresh_token` `HttpOnly` cookie inside a PostgreSQL transaction. Reuse of a rotated/revoked token revokes the entire token family.
- **200 OK**: `{ "token": "<new 10m access JWT>", "user": { ... } }`

### `POST /api/auth/logout` & `POST /api/auth/logout-all`
Revokes the current session (`/logout`) or all active sessions for the user (`/logout-all`) and clears auth cookies.

### `GET /api/auth/me`
Returns the authenticated user's profile (`Authorization: Bearer <token>`).

### `GET /api/auth/sessions` & `DELETE /api/auth/sessions/:id`
Lists or revokes individual active `AuthSession` records for the current user.

### `POST /api/auth/change-password`
Updates the user's password (Argon2id) and invalidates all active sessions.

### `POST /api/auth/ws-ticket`
Authenticated endpoint that issues a single-use, short-lived (45s default) Redis WebSocket ticket.
- **201 Created**: `{ "ticket": "<opaque-ticket>", "expiresInSeconds": 45, "wsPath": "/ws" }`

---

## Matches, Scoring & Replay (`/api/matches`)

### `GET /api/matches`
Lists matches with `homeTeam`, `awayTeam`, and `innings` summaries.
- **Query**: optional `?status=live|upcoming|completed|historical|replay`
- **200 OK**: `{ "matches": [...] }`

### `GET /api/matches/:id`
Returns match detail with teams, toss/result fields, and innings summaries.
- **200 OK**: `{ "match": { ... } }`
- **404 Not Found**: `MATCH_NOT_FOUND`

### `GET /api/matches/:id/balls`
Sequence-based replay feed (PostgreSQL source of truth).
- **Query**: `since` (non-negative integer, default `0`), `limit` (optional, `1..1000`).
- **200 OK**: `{ "balls": [...] }` (sorted by `seq` ascending, `seq > since`). Each ball includes `seq`, `innings`, `overNumber`, `ballNumber`, `batter`, `bowler`, `runs`, `extras`, `isLegal`, `wicket`, `deliveredAt`, `createdAt`, and optional `wicketDetails` / `commentary`.
- When `limit` is provided, also includes `hasMore`, `nextSince`, and `pagination`.

### `GET /api/matches/:id/scorecard`
Returns per-innings totals, overs, run rate, extras, batting/bowling cards, fall of wickets, and latest `ScoreSnapshot`.

### `POST /api/matches/:id/balls` *(ADMIN)*
Records a single delivery through `recordBall` (`source: SCORER`) in one PostgreSQL transaction (`Ball`, `ScoreSnapshot`, `MatchEvent`, `OutboxEvent`).
- **Body**: `{ "inningsId", "batterName", "bowlerName", "nonStrikerName?", "runsOffBat?", "extras?", "extraType?", "isWicket?", "wicket?", "eventId?" }`
- **201 Created**: `{ "idempotent", "ball", "wicket", "innings", "match", "snapshot" }`

### `POST /api/matches/:id/replay` *(ADMIN)*
History producer endpoint (`historicalReplayService.replayDeliveries`). Validates that the target match is `LIVE` and non-`HISTORICAL`, and replays `deliveries` (1–500 items) serially through `recordBall` with `source: EXTERNAL_PROVIDER`.
- **Body**: `{ "deliveries": [...] }`
- **201 Created**: `{ "replayedCount": number, "results": [...] }`

### `POST /api/matches/:id/simulate` *(ADMIN)*
Controls the always-live `demo` match simulator.
- **Body**: `{ "action": "start" | "stop" | "reset" }`
- **200 OK**: `{ "matchId", "action", "running", ... }`

---

## Predictions & Leaderboard

### `POST /api/matches/:id/predictions` *(FAN / ADMIN)*
Submits one prediction per user per `(innings, over)`. Locks server-side once the first delivery of that over is recorded.
- **Body**: `{ "innings": 1, "over": 5, "bucket": "0-5" | "6-10" | "11+" }`
- **201 Created**: `{ "prediction": { ... } }`
- **409 Conflict**: `PREDICTION_LOCKED` or `PREDICTION_EXISTS`

### `POST /api/matches/:id/score-over` *(ADMIN)*
Scores predictions for a completed over (`+10` exact bucket, `+3` adjacent bucket, `0` otherwise).

### `GET /api/matches/:id/leaderboard`
Returns ranked users and points for the match (`{ "matchId", "leaderboard": [{ "rank", "userId", "name", "points" }] }`).

---

## Fan Chat & AI Features

### `GET /api/matches/:id/chat`
Public history of `APPROVED` chat messages (`?limit=50`, `1..100`). Never exposes moderation metadata.

### `POST /api/matches/:id/chat` *(Authenticated)*
Enforces Redis sliding-window rate limit (**5 messages / 10 seconds / user**), local abuse checks, and AI moderation.
- **Body**: `{ "text": "..." }` (1–240 chars)
- **201 Created**: `{ "message": { ... } }`
- **422 Unprocessable Entity**: `MESSAGE_BLOCKED` (rejected by local or AI moderation)
- **429 Too Many Requests**: `CHAT_RATE_LIMITED` (includes `Retry-After`)
- **503 Service Unavailable**: `MODERATION_UNAVAILABLE` (fail-closed when AI moderation is unreachable)

### `POST /api/matches/:id/ask`
Grounded **Ask the Match** endpoint. Retrieves match facts from PostgreSQL and answers using the configured LLM provider (or deterministic template fallback when `LLM_API_KEY` is unset). Refuses unsupported questions without hallucinating.
- **Body**: `{ "question": "..." }`
- **200 OK**: `{ "answer": { "answer": "...", "grounded": true, "sources": [...] } }`

---

## Push Notifications & Admin

- `GET /api/notifications/push/vapid-public-key`
- `POST /api/notifications/push/subscribe` *(Authenticated)*
- `DELETE /api/notifications/push/unsubscribe` *(Authenticated)*
- `GET / PUT /api/notifications/preferences` *(Authenticated)*
- `GET /api/admin/overview`, `GET /api/admin/users`, `POST /api/admin/simulator/controls` *(ADMIN)*
- `POST /api/admin/provider/sync`, `POST /api/admin/provider/poll` *(ADMIN)*

---

## Native WebSocket Contract (`/ws`)

Connect using a single-use ticket from `POST /api/auth/ws-ticket`:

```
ws://localhost:4000/ws?matchId=<id>&since=<seq>&ticket=<short-lived-ticket>
```

### Server → Client Frames
- `connection.ready`: `{ "type": "connection.ready", "data": { "connectionId", "authenticated", "userId", "role", "matchId", "since", "state", "serverTime" } }`
- `replay.start` → missed `ball` frames in ascending `seq` order → `replay.complete`: `{ "type": "replay.complete", "data": { "lastSeq", "replayed", "buffered", "state": "LIVE" } }`
- `ball`: live delivery frame (deduplicated by `(matchId, seq)`)
- `chat.message`: approved fan chat message
- `match.commentary` / `match.innings_summary`: async AI commentary frames
- `error`: `{ "type": "error", "error": { "code", "message" } }`

### Client → Server Frames
- `{ "type": "subscribe", "matchId": "..." }`
- `{ "type": "unsubscribe", "matchId": "..." }`
- `{ "type": "ping" }` → responds with `pong`
- `{ "type": "action", "matchId": "...", "action": "simulate.start" | "simulate.stop" | "simulate.reset" }` *(ADMIN only)*
