# Krikbuzz Live API — Backend Foundation

Backend for Krikbuzz Live built with **Node.js, Express 5, JavaScript ES modules, PostgreSQL + Prisma, Redis, native WebSocket (`ws`)**. It provides configuration, security middleware, structured logging, health probes, a WebSocket gateway, an event-bus abstraction, graceful shutdown, and a complete authentication/authorization system: JWT access tokens (10 min), rotated opaque refresh tokens hashed in `AuthSession`, Argon2id passwords, CSRF/CORS hardening, session management, and single-use Redis WebSocket tickets. See [`docs/AUTH.md`](./docs/AUTH.md) for the full design, API contract, setup and threat model.

## Requirements

- Node.js 20+ (verified on Node 24)
- PostgreSQL 16 (or use the bundled Docker Compose file)
- Redis 6.2+ / 7 (or use the bundled Docker Compose file)
- Docker with Compose v2 (optional, for local dependencies)

> **Prisma version:** pinned to `6.19.3` because it uses the `prisma-client-js` generator, which emits plain JavaScript. Prisma 7's `prisma-client` generator only emits TypeScript, which would break the JavaScript-only requirement.

## Quick start

```bash
cd services/api

# 1. Install dependencies (postinstall runs `prisma generate`)
npm install

# 2. Create your environment file
cp .env.example .env

# 3. Generate a JWT secret and paste it into JWT_SECRET in .env
openssl rand -base64 48

# 4. Start PostgreSQL and Redis for development
docker compose up -d

# 5. Apply database migrations
npm run db:deploy        # existing migrations (prisma migrate deploy)
# or, while developing the schema:
npm run db:migrate

# 6. Seed the admin account, demo live match and historical archive (idempotent)
npm run db:seed

# 7. Run the API (HTTP + WebSocket unified server)
npm run dev              # http://localhost:4000

# 8. Run the match-event relay worker (separate terminal)
npm run worker
```

Verify:

```bash
curl http://localhost:4000/api/health
# -> {"status":"ok"}

curl http://localhost:4000/api/health/ready
# -> {"ready":true,"status":"ok","checks":{"database":"up","redis":"up"},...}
```

Without Docker, point `DATABASE_URL` and `REDIS_URL` in `.env` at any PostgreSQL 16 and Redis instance. `docker-compose.yml` provisions:

| Service  | Image               | Host port | Credentials (overridable in `.env`)             |
| -------- | ------------------- | --------- | ----------------------------------------------- |
| postgres | `postgres:16-alpine`| `5432`    | user `krikbuzz`, db `krikbuzz`, password from `POSTGRES_PASSWORD` |
| redis    | `redis:7-alpine`    | `6379`    | password from `REDIS_PASSWORD`, AOF enabled      |

## Scripts

| Script              | What it does                                      |
| ------------------- | ------------------------------------------------- |
| `npm run dev`       | API server with `node --watch` (HTTP + WebSocket) |
| `npm start`         | API server (production)                           |
| `npm run worker`    | Match-event relay worker process                  |
| `npm run worker:dev`| Worker with `node --watch`                        |
| `npm run db:generate` | `prisma generate`                               |
| `npm run db:migrate`  | `prisma migrate dev`                            |
| `npm run db:deploy`   | `prisma migrate deploy`                         |
| `npm run db:status`   | `prisma migrate status`                         |
| `npm run db:reset`    | `prisma migrate reset` (drops data)             |
| `npm run db:seed`     | Seed ADMIN account, demo live match and historical archive (idempotent) |
| `npm run db:verify`   | Run the 20-check schema/constraint/transaction verification, then restore seed |
| `npm run db:studio`   | Prisma Studio                                   |
| `npm test`            | Node test runner (`node --test`)                |

The complete data model, relations, constraints, deletion rules and API contract mapping are documented in [`prisma/README.md`](./prisma/README.md).

## Architecture

```
src/
  config/       env validation (Zod), constants, CORS, cookies, token service
  controllers/  HTTP handlers (health, security)
  routes/       /api router: health, CSRF bootstrap, future feature routers
  middleware/   request ID/logging, auth, role authorization, validation, rate limiting, CSRF, errors
  services/     business logic (readiness probes, transactional match scoring, auth services land in the next prompt)
  scripts/      one-off verification scripts (schema/constraint/transaction checks)
  repositories/ data access (user repository with safe projections)
  utils/        ApiError, asyncHandler, Argon2id password hashing, JWT, opaque tokens, time, cookie parsing
  validators/   Zod schemas (common + auth schemas ready for the auth prompt)
  websocket/    native `ws` gateway, room hub, per-connection protocol, Redis realtime bridge
  workers/      worker entrypoint + match-event relay (event bus -> realtime channel)
  lib/          logger, Prisma client, Redis clients, shutdown manager, event bus (Redis Streams)
  app.js        Express app wiring (helmet, CORS, cookies, JSON, routes, error handling)
  server.js     HTTP + WebSocket server bootstrap and graceful shutdown
```

### Environment validation (`src/config/env.js`)

Configuration is validated with Zod on startup and fails fast with a list of invalid keys. Highlights:

- `JWT_SECRET` is required and must be at least 32 characters.
- `CORS_ORIGINS` is a comma-separated **explicit** allowlist. `*` is rejected, entries must be origins (no path/query), and production requires at least one origin. Non-production defaults to `http://localhost:3000`.
- `COOKIE_SAME_SITE=none` requires `COOKIE_SECURE=true`; cookie Secure defaults to `true` in production and `false` otherwise.
- Durations (`JWT_ACCESS_TTL`, rate-limit windows) accept `30s`, `15m`, `1h`, `1d`.

### Security middleware

- **Helmet**: `Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, HSTS in production, `Cross-Origin-Resource-Policy: cross-origin` (this is a CORS-governed JSON API). Adds `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- **CORS**: credentialed (`Access-Control-Allow-Credentials: true`) with `origin` checked against the allowlist. Requests without an `Origin` header (curl, server-to-server) are allowed; unknown origins get `403 ORIGIN_NOT_ALLOWED`. Wildcards are impossible by validation.
- **Cookies** (`src/config/cookies.js`):
  - Access token: `HttpOnly`, `Secure` in production, configurable `SameSite`, `Path=/`, `Max-Age` = access TTL.
  - Refresh token: `HttpOnly`, `Secure` in production, configurable `SameSite`, `Path=/api/auth` (only sent to auth routes), `Max-Age` = refresh TTL days.
  - CSRF token: readable by JS on purpose (`HttpOnly=false`), `Path=/`, `Max-Age` = refresh TTL.
  - Optional `COOKIE_DOMAIN`.
- **CSRF (double-submit cookie)**:
  1. `GET /api/csrf-token` issues `kb_csrf_token` and returns `{ "data": { "csrfToken": "...", "headerName": "x-csrf-token" } }`.
  2. Every state-changing request (`POST/PUT/PATCH/DELETE`) under `/api` must send the same value in the `x-csrf-token` header; comparison is timing-safe. The `Origin` header, when present, must also be allowlisted.
  3. Requests authenticated purely with an `Authorization: Bearer` header (and no auth cookies) are exempt, because browsers never attach bearer headers automatically.
  4. `issueCsrfToken` + `csrfProtection` are mounted on the API router before feature routers, so the upcoming auth/match routes are protected by default.
- **Rate limiting**: `express-rate-limit` v8 with `rate-limit-redis` (shared counters across instances, keys `rl:api:*`, `rl:auth:*`). `apiRateLimiter` applies to all `/api` routes except health probes. `createAuthRateLimiter()` returns a stricter limiter ready for login/register/refresh routes. Responses include `RateLimit`, `RateLimit-Policy` and `Retry-After` headers, and return `429 RATE_LIMITED`.
- **Request size**: JSON bodies limited to 64 kb.
- **Errors**: centralized handler returning `{ message, code, requestId, details? }`. Known errors are normalized (`VALIDATION_ERROR`, `INVALID_JSON`, `PAYLOAD_TOO_LARGE`, Prisma `P2002 -> 409 CONFLICT`, `P2025 -> 404 NOT_FOUND`); unexpected errors are logged with the stack and returned as a generic `500 INTERNAL_ERROR`. 5xx `ApiError` messages are never exposed.

### Logging and request IDs

- `src/lib/logger.js` writes single-line JSON logs (`timestamp`, `level`, `message`, bound fields) to stdout (debug/info) or stderr (warn/error). Sensitive keys (`password`, `token`, `cookie`, `authorization`, `secret`, ...) are redacted recursively and errors are serialized with stack + cause.
- `requestContext` accepts a valid incoming `X-Request-Id` (8-64 chars `[A-Za-z0-9._-]`) or generates a UUID, echoes it in the `X-Request-Id` response header, binds it to `req.log`, and logs one access line per request (`method`, path without query string, `statusCode`, `durationMs`).

### Routes

| Method | Path                | Notes |
| ------ | ------------------- | ----- |
| GET    | `/api/health`       | Liveness. Returns exactly `{"status":"ok"}`. No rate limit, no CSRF cookie. |
| GET    | `/api/health/ready` | Readiness. Pings PostgreSQL (`SELECT 1`) and Redis (`PING`) with 2 s timeouts; `200` when both are up, `503` otherwise. |
| GET    | `/api/csrf-token`   | Issues/returns the CSRF token + header name. |

Unknown routes return `404 NOT_FOUND`; errors thrown by CORS or the rate limiter pass through the same error handler.

### Matches, ball replay and scorecard

Public read endpoints backed by PostgreSQL (the database is the source of truth). Unknown match ids return `404 MATCH_NOT_FOUND`.

| Method | Path | Notes |
| ------ | ---- | ----- |
| GET | `/api/matches` | Lists matches with `homeTeam` / `awayTeam`. Optional `?status=live\|upcoming\|completed\|historical\|replay` (raw enum values also accepted). Returns `{ "matches": [...] }`. |
| GET | `/api/matches/:id` | Match detail with teams, toss/result fields and innings summaries. Returns `{ "match": {...} }`. |
| GET | `/api/matches/:id/balls?since=<seq>&limit=<n>` | Replay feed. Always returns `{ "balls": [...] }` sorted by `seq` ascending, containing only balls with `seq > since` (default `0`). Each ball includes `seq`, `innings`, `overNumber`, `ballNumber`, `batter`, `bowler`, `runs`, `extras`, `isLegal`, `wicket`, `deliveredAt` and `createdAt`, plus `wicketDetails` when dismissals are recorded. Returns `{ "balls": [] }` when no later balls exist. |
| POST | `/api/matches/:id/balls` | Admin-only (`ADMIN`). Records a single delivery via `recordBall` (`source: SCORER`) in one PostgreSQL transaction with score snapshot and Kafka outbox event. Returns `201`. |
| POST | `/api/matches/:id/replay` | Admin-only (`ADMIN`). History producer endpoint (`historicalReplayService.replayDeliveries`). Accepts `{ "deliveries": [...] }` (1–500 items), validates the target match is `LIVE` and non-`HISTORICAL`, and replays each delivery serially through `recordBall` with `source: EXTERNAL_PROVIDER` and stable `eventId`s. Returns `201 { "replayedCount", "results" }`. |
| GET | `/api/matches/:id/scorecard` | Per-innings totals, overs, run rate, extras, batting/bowling cards and fall of wickets, plus the latest `ScoreSnapshot` per innings. Scores are replayed from `Ball` rows when present, otherwise read from the latest snapshot or innings aggregate. Zero legal balls yield `runRate: 0` (never `NaN` / `Infinity`). Returns `{ scorecard: [...], innings: [...], match, totals, snapshots, ... }`. |

**Ball pagination:** pass `limit` (1–1000) to page through large replay histories. Paginated responses keep the `balls` array and add `{ "hasMore": boolean, "nextSince": number, "pagination": { "limit", "hasMore", "nextSince" } }`; call again with `since=nextSince` until `hasMore` is `false`. `seq` is unique per match, so pages never contain duplicate sequence numbers. Without `limit`, the response is exactly `{ "balls": [...] }` containing every ball after `since`.

### Realtime fan chat

Fan chat is handled by a dedicated chat service (`src/services/chat.service.js`) and moderation service (`src/services/moderation.service.js`). AI moderation runs only on the HTTP post path; the WebSocket ball broadcast path never calls an AI provider.

| Method | Path | Notes |
| ------ | ---- | ----- |
| GET | `/api/matches/:id/chat?limit=<n>` | Public history of approved messages, oldest to newest. `limit` is 1–100 (default `CHAT_HISTORY_LIMIT`, 50). Returns `{ "messages": [...] }`. `mine` is true when the request carries a valid access token for the author. |
| POST | `/api/matches/:id/chat` | Requires `Authorization: Bearer <access token>` (or auth cookie + CSRF). Body is strictly `{ "text": "..." }`, trimmed, 1–240 characters. Returns `201 { "message": {...} }`, or `422`, `429`, `503` as below. |

A public message contains only `id`, `matchId`, `text`, `author`, `authorId`, `initials`, `tone`, `at`, `createdAt` and (on REST responses) `mine`. Moderation columns (`moderationStatus`, `moderationReason`, `moderatedAt`, `moderatedById`) are persisted privately and are never selected for reads or included in REST or WebSocket payloads.

Processing order for `POST /api/matches/:id/chat`:

1. Authenticate the user and validate params/body (`401 UNAUTHENTICATED`, `400 VALIDATION_ERROR`).
2. Verify the match exists and is not `COMPLETED` (`404 MATCH_NOT_FOUND`, `409 CHAT_CLOSED`).
3. Redis sliding-window rate limit: **5 messages per 10 seconds per user** (atomic Lua script, key `rl:chat:user:<userId>`), shared across every API instance. Over the cap returns `429 CHAT_RATE_LIMITED` with `Retry-After` and `details.retryAfterSeconds`.
4. Fast local abuse checks (threats/self-harm, profanity/slurs, targeted insults, links/promo, email/phone doxxing, repeated characters/words, obfuscation/zero-width characters). Blocked messages return `422 MESSAGE_BLOCKED` without calling the AI provider.
5. AI contextual moderation through Vercel AI Gateway (`generateText` + structured `Output.object` verdict, model `CHAT_MODERATION_MODEL`, timeout `CHAT_MODERATION_TIMEOUT_MS`). Blocked messages return `422 MESSAGE_BLOCKED`. Provider errors, timeouts and invalid verdicts **fail closed**: `503 MODERATION_UNAVAILABLE` with a clear message, `Retry-After: 5` and `details.retryAfterSeconds`. A provider failure never approves, stores or broadcasts a message.
6. Approved messages are persisted as `ChatMessage` rows with `moderationStatus = APPROVED`, `moderatedAt = now()` and no reason.
7. The approved message is published on the Redis realtime channel (`krikbuzz:realtime`) as a `chat.message` frame for room `match:<matchId>`; every API instance's bridge validates/whitelists the frame and broadcasts it through its hub to all sockets in that match room (including clients catching up).

Gateway auth is zero-config on Vercel (OIDC). Locally, set `AI_GATEWAY_API_KEY` or use `vercel env pull` / `vercel dev`. If the provider is unreachable, chat stays usable for reading history while posts return the explicit `503 MODERATION_UNAVAILABLE` fallback.

Integration tests in `test/chat.integration.test.js` cover unauthenticated requests, validation, allowed messages, private moderation metadata, local/AI blocked messages (422, no persist, no broadcast), the provider-unavailable fallback (503), Redis rate limits across two instances, and two-instance WebSocket chat delivery.

## Authentication & authorization

Authentication is implemented and covered by `npm test` (real PostgreSQL + Redis integration tests). Full documentation: [`docs/AUTH.md`](./docs/AUTH.md).

- **Access token**: HS256 JWT, `ACCESS_TOKEN_TTL` default `10m`, claims `sub`, `role`, `sid`, `iss`, `aud`, `iat`, `exp`; sent as `Authorization: Bearer`. `authenticate` verifies the token and reloads the `AuthSession` + `User` from PostgreSQL on every request, so role, status and revocation are authoritative.
- **Refresh token**: 48 random bytes (384 bits), only SHA-256 hash stored in `auth_sessions`, `REFRESH_TOKEN_TTL` default `7d` (max `30d`), rotated on every refresh in one transaction with row locking. Reuse of a rotated/revoked token revokes the entire `familyId` and logs `refresh_token_reuse_detected`.
- **Cookies**: refresh cookie is `HttpOnly`, `Secure` in production, `SameSite` configurable, `Path=/api/auth`, `Max-Age` = refresh TTL, no `Domain` unless configured.
- **Endpoints**: `POST /api/auth/signup`, `/login`, `/refresh`, `/logout`, `/logout-all`, `/change-password`, `/ws-ticket`; `GET /api/auth/me`, `/sessions`; `DELETE /api/auth/sessions/:id`. Admin examples: `/api/admin/overview`, `/api/admin/users`, `/api/admin/simulator/controls`, `POST /api/admin/provider/sync`, `POST /api/admin/provider/poll` (plus `npm run worker:provider` for continuous real-match fixture sync and live ball polling when `CRICKET_PROVIDER` is configured).
- **Middleware**: `authenticate`, `authorizeRole` (alias `authorize`), `requireAdmin`; FAN-only self-registration is enforced by strict Zod schemas and hardcoded role.
- **WebSocket**: `POST /api/auth/ws-ticket` issues a 45s (configurable 15–60s) single-use ticket stored as `ws:ticket:<sha256>` in Redis and consumed atomically during the upgrade; missing/invalid/expired/replayed tickets get `401`.
- **Session management**: multiple devices, per-session revocation, logout-all, inactivity expiry (`SESSION_INACTIVITY_TTL`), password-change invalidation, periodic cleanup (`SESSION_CLEANUP_INTERVAL`).
- **Tests**: `npm test` runs `node test/run-tests.js` → migrates a test database, then `node --test --test-concurrency=1` against real PostgreSQL and Redis (DB 1).

Legacy building blocks still used by the implementation:

- `utils/password.js`: `hashPassword`, `verifyPassword`, `passwordNeedsRehash` using **Argon2id** (19 MiB, t=2, p=1 — OWASP baseline).
- `utils/opaqueToken.js`: `generateOpaqueToken()` (48 random bytes, base64url), `hashOpaqueToken()` (SHA-256 hex for Redis lookups), `timingSafeEqualStrings()`.
- `config/tokens.js`: `accessTokenService.sign({ userId, role, sessionId })` / `.verify(token)` — HS256, short-lived (`JWT_ACCESS_TTL`), issuer + audience enforced; distinguishes `TOKEN_EXPIRED` vs `TOKEN_INVALID`.
- `config/cookies.js`: `accessCookieOptions()`, `refreshCookieOptions()`, `csrfCookieOptions()`, `clearedCookieOptions(path)`.
- `middleware/authenticate.js`: `authenticate` (401 `UNAUTHENTICATED`) and `optionalAuthenticate`; reads `Authorization: Bearer` or the access cookie, sets `req.auth = { userId, role, sessionId, issuedAt, expiresAt }`.
- `middleware/authorize.js`: `authorize(...roles)` → 403 `FORBIDDEN`.
- `middleware/validate.js`: `validate({ body, query, params })` with Zod schemas; parsed data is on `req.validated`, unknown keys are rejected with `.strict()` schemas.
- `validators/auth.validator.js`: `registerSchema` (name/email/password, normalized, strict), `loginSchema`.
- `repositories/user.repository.js`: safe projections (`publicUserSelect` never selects `passwordHash`); `findForAuthentication(email)` is the only method returning the hash; `create`, `existsByEmail`, `findPublicById`, `updatePasswordHash`.
- `middleware/rateLimit.js`: `createAuthRateLimiter()`.

Example wiring for the next prompt:

```js
import { Router } from 'express'
import { validate } from '../middleware/validate.js'
import { authenticate } from '../middleware/authenticate.js'
import { authorize } from '../middleware/authorize.js'
import { createAuthRateLimiter } from '../middleware/rateLimit.js'
import { loginSchema, registerSchema } from '../validators/auth.validator.js'
import { ROLES } from '../config/constants.js'

const router = Router()
const authLimiter = createAuthRateLimiter()

router.post('/register', authLimiter, validate({ body: registerSchema }), handler)
router.post('/login', authLimiter, validate({ body: loginSchema }), handler)
router.get('/me', authenticate, handler)
router.get('/admin/users', authenticate, authorize(ROLES.ADMIN), handler)
```

## WebSocket gateway

Full design, protocol, reconnect algorithm and test scenarios: [`docs/WEBSOCKET.md`](./docs/WEBSOCKET.md).

- Unified HTTP + WebSocket server on the same port; upgrades are accepted only on `WS_PATH` (default `/ws`) — other paths get `404`.
- Connection contract: `/ws?matchId=<id>&since=<seq>&ticket=<short-lived-ticket>`. The single-use ticket from `POST /api/auth/ws-ticket` is consumed atomically in Redis; invalid, expired or reused tickets get `401`. Long-lived access/refresh tokens in query parameters are rejected (`400`); `Authorization: Bearer` without a ticket is rejected.
- `Origin` (when present) must be in the CORS allowlist (else `403`). Authenticated user info is attached from the active `AuthSession`/`User` row.
- On connect the socket joins `match:<matchId>` (Redis Pub/Sub already subscribed), queries PostgreSQL for balls with `seq > since`, sends them ascending, flushes buffered live events ascending with dedupe by `matchId` + `seq`, then transitions `CATCHING_UP → LIVE`.
- 8 KB max message size, protocol-level ping/pong heartbeat (`WS_HEARTBEAT_INTERVAL_MS`) that terminates dead sockets, per-connection/slow-client backpressure limits (`1013`), global + per-IP connection limits (`503`), graceful `1001` shutdown, and delivery/connection metrics at `GET /api/health/realtime`.
- Protected match actions (`simulate.start|stop|reset`) over WebSocket require an active `ADMIN` session re-checked against PostgreSQL.

Protocol (JSON text frames):

| Direction | Frame |
| --------- | ----- |
| S → C | `{ "type": "connection.ready", "data": { "connectionId", "authenticated", "userId", "role", "matchId", "since", "state", "serverTime" } }` |
| S → C | `{ "type": "replay.start" }` → missed balls (flat `{ "type": "ball", ... }`) → `{ "type": "replay.complete", "data": { "lastSeq", "replayed", "buffered", "state": "LIVE" } }` |
| C → S | `{ "type": "subscribe", "matchId": "match_123" }` → S → C `{ "type": "subscribed", "data": { "matchId", "room" } }` |
| C → S | `{ "type": "unsubscribe", "matchId": "match_123" }` → S → C `{ "type": "unsubscribed", "data": { "matchId", "room" } }` |
| C → S | `{ "type": "ping" }` → S → C `{ "type": "pong", "data": { "serverTime" } }` |
| C → S | `{ "type": "action", "matchId": "match_123", "action": "simulate.start" }` → S → C `{ "type": "action.result", ... }` or `error` |
| S → C | `{ "type": "match.event", "data": { "matchId": "...", ... } }` (non-ball updates) |
| S → C | `{ "type": "error", "error": { "code", "message", "details?" } }` |

Limits: up to 25 rooms per connection (`ROOM_LIMIT_REACHED`); malformed frames return `INVALID_JSON` / `INVALID_MESSAGE`. Rooms are named `match:<matchId>`.

### Realtime fan-out pipeline

```
recordBall commits in PostgreSQL
  -> publishBallEvent(redis, ...) / simulator / relay worker
  -> Redis Pub/Sub channel krikbuzz:realtime
  -> every API instance (realtime bridge)
  -> WebSocket hub room match:<matchId>
  -> per-connection buffer/replay/dedupe -> socket
```

The durable event-bus path still exists for outbox events:

```
eventBus.publish('match-events', { key: matchId, type: 'match.event', data })
  -> Redis Stream  krikbuzz:events:match-events
  -> worker (consumer group krikbuzz-workers, XREADGROUP + XACK)
  -> Redis Pub/Sub channel krikbuzz:realtime (normalized by the bridge)
```

Publish a test event while the API and worker are running:

```js
import { redis } from './src/lib/redis.js'
import { createEventBus } from './src/lib/eventBus.js'
import { closeRedisClient } from './src/lib/redis.js'

const bus = createEventBus({ redis })
await bus.publish('match-events', { key: 'match_100', type: 'match.event', data: { kind: 'ball', runs: 1 } })
await closeRedisClient(redis)
```

A subscribed socket on `match_100` receives `{ "type": "match.event", "data": { "kind": "ball", "runs": 1, "matchId": "match_100" } }`.

### Kafka compatibility (`src/lib/eventBus.js`)

The event contract is transport-agnostic: **topic** (logical stream), **key** (ordering/partition key), **type**, **data**, **consumer group** (competing consumers). The current implementation uses Redis Streams (`XADD`/`XREADGROUP`/`XACK`, approximate max length 10,000) and leaves failed events pending instead of acking them. Replacing it with Kafka only requires a new implementation of `createEventBus`/`createEventConsumer`; workers and the realtime relay stay unchanged.

## Graceful shutdown

`SIGINT`/`SIGTERM` (or uncaught errors) trigger a sequential, logged shutdown bounded by `SHUTDOWN_TIMEOUT_MS` (default 10 s), after which the process force-exits with code 1:

1. Stop accepting HTTP connections, close WebSocket clients with code `1001 Server shutting down`, wait for the HTTP server to drain.
2. Unsubscribe and close the Redis realtime subscriber.
3. `QUIT` the main Redis client.
4. `prisma.$disconnect()` (closes the database pool).

A second signal exits immediately. The worker stops its `XREADGROUP` loop, acks in-flight events, closes its consumer Redis connection and then the main Redis client.

## Environment reference

| Variable | Default | Notes |
| -------- | ------- | ----- |
| `NODE_ENV` | `development` | `development` \| `test` \| `production` |
| `HOST` / `PORT` | `0.0.0.0` / `4000` | HTTP + WebSocket listener |
| `TRUST_PROXY_HOPS` | `0` | Express `trust proxy` hops (client IPs / rate limiting) |
| `LOG_LEVEL` | `info` | `debug` \| `info` \| `warn` \| `error` \| `silent` |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | Graceful shutdown bound |
| `DATABASE_URL` | — | Required PostgreSQL URL |
| `REDIS_URL` | — | Required Redis URL |
| `JWT_ACCESS_SECRET` | — | Required, >= 32 chars (`JWT_SECRET` legacy alias accepted) |
| `JWT_ISSUER` / `JWT_AUDIENCE` | `krikbuzz-api` / `krikbuzz-web` | Enforced on verify |
| `ACCESS_TOKEN_TTL` | `10m` | Access token lifetime (`JWT_ACCESS_TTL` legacy alias) |
| `REFRESH_TOKEN_TTL` | `7d` | Refresh token lifetime, validated max `30d` (`REFRESH_TOKEN_TTL_DAYS` legacy alias) |
| `SESSION_INACTIVITY_TTL` | `7d` | Idle sessions expire; must not exceed refresh TTL |
| `SESSION_CLEANUP_INTERVAL` | `1h` | Expired/inactive `AuthSession` sweep interval |
| `FRONTEND_URL` / `CORS_ORIGINS` | `http://localhost:3000` (non-prod) | Explicit allowlist; wildcards rejected; required in production |
| `ACCESS_COOKIE_NAME` / `REFRESH_COOKIE_NAME` / `CSRF_COOKIE_NAME` | `kb_access_token` / `kb_refresh_token` / `kb_csrf_token` | Cookie names |
| `CSRF_HEADER_NAME` | `x-csrf-token` | Lowercase header clients must send |
| `REFRESH_COOKIE_PATH` | `/api/auth` | Refresh cookie scope |
| `COOKIE_SAME_SITE` | `lax` | `lax` \| `strict` \| `none` |
| `COOKIE_SECURE` | `true` in production | `true` \| `false` |
| `COOKIE_DOMAIN` | host-only | Optional parent domain |
| `RATE_LIMIT_WINDOW` / `RATE_LIMIT_MAX` | `1m` / `300` | General `/api` limiter |
| `AUTH_RATE_LIMIT_WINDOW` / `AUTH_RATE_LIMIT_MAX` | `15m` / `20` | Signup/login/refresh rate limiters |
| `WS_PATH` | `/ws` | WebSocket upgrade path |
| `WS_HEARTBEAT_INTERVAL_MS` | `30000` | Ping/pong interval |
| `WS_TICKET_TTL_SECONDS` | `45` | Single-use WebSocket ticket lifetime (15–60s) |
| `WS_MAX_CONNECTIONS` | `2000` | Global WebSocket connection limit |
| `WS_MAX_CONNECTIONS_PER_IP` | `100` | Per-IP WebSocket connection limit |
| `WS_MAX_MESSAGE_BYTES` | `8192` | Max inbound WebSocket frame size |
| `WS_MAX_BUFFERED_BYTES` | `1048576` | Per-socket backpressure high-water / replay buffer byte cap |
| `WS_MAX_BUFFERED_EVENTS` | `5000` | Replay/out-of-order buffered event cap |
| `WS_REPLAY_PAGE_SIZE` | `500` | PostgreSQL ball history page size during replay |
| `WS_SLOW_CLIENT_CLOSE_MS` | `5000` | Grace period before a backpressured socket is closed with `1013` |
| `WS_MONITOR_INTERVAL_MS` | `30000` | Interval for `websocket monitor` stats logs |
| `REALTIME_CHANNEL` | `krikbuzz:realtime` | Redis Pub/Sub channel |
| `EVENT_BUS_STREAM_PREFIX` | `krikbuzz:events` | Stream key prefix (`<prefix>:<topic>`) |
| `EVENT_BUS_CONSUMER_GROUP` | `krikbuzz-workers` | Default consumer group |

`POSTGRES_*` and `REDIS_PASSWORD` / `REDIS_PORT` in `.env.example` are consumed only by `docker-compose.yml`.

## Notes for deployment

- Behind a reverse proxy, set `TRUST_PROXY_HOPS` to the number of trusted hops so rate limiting keys on the real client IP.
- Use `rediss://` for managed Redis with TLS and keep `COOKIE_SECURE=true` with HTTPS-only frontends.
- `/api/health` is the liveness probe; `/api/health/ready` is the readiness probe (checks PostgreSQL and Redis).
