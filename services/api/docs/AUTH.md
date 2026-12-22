# Krikbuzz Live — Authentication & Authorization

Production-oriented two-token authentication for the Express + Prisma + PostgreSQL + Redis API, plus the Next.js in-memory client. JavaScript ES modules only — no TypeScript.

## 1. Architecture

### Access token

- JWT (HS256) signed with `JWT_ACCESS_SECRET` (legacy alias: `JWT_SECRET`), minimum 32 characters.
- Lifetime: `ACCESS_TOKEN_TTL`, default **10 minutes**.
- Claims: `sub` (user id), `role`, `sid` (AuthSession id), `iss`, `aud`, `iat`, `exp`.
- Sent on every protected request as `Authorization: Bearer <token>`.
- On every request `authenticate` verifies the signature, issuer, audience and expiry, then loads the `AuthSession` and `User` from PostgreSQL. Session revocation, account status and the **database role** are authoritative; a role claim supplied by the client or an old token can never elevate a FAN to ADMIN.

### Refresh token

- Opaque token from Node `crypto.randomBytes(48)` → 384 bits of entropy (minimum required: 256).
- Only its SHA-256 hex digest is stored in `AuthSession.refreshTokenHash`. Plaintext refresh tokens never touch PostgreSQL, Redis or logs.
- Lifetime: `REFRESH_TOKEN_TTL`, default **7 days**, validated to a maximum of **30 days**.
- Rotated on every successful refresh: the old row is conditionally moved to `revokedAt` / `revokedReason = 'rotated'`, a replacement row is created in the same `familyId`, and `replacedBySessionId` links them. The response sets the new refresh cookie.
- `SESSION_INACTIVITY_TTL` (default 7 days) rejects and revokes idle sessions.
- Refresh cookie: `HttpOnly`, `Secure` in production (`COOKIE_SECURE`), `SameSite` from `COOKIE_SAME_SITE` (default `Lax`), explicit `Path=/api/auth`, `Max-Age` = refresh TTL, and **no `Domain` attribute** unless `COOKIE_DOMAIN` is explicitly configured.

### Reuse detection and concurrency

`POST /api/auth/refresh` runs in a PostgreSQL transaction that locks the `auth_sessions` row (`SELECT … FOR UPDATE`) and uses a conditional `UPDATE … WHERE revoked_at IS NULL` to claim the old token. That means only one concurrent request can rotate a given token.

When an already-rotated or revoked token is presented:

1. The token hash finds its existing `AuthSession` row, which identifies the `familyId`.
2. Every active session in that family is revoked with `revokedReason = 'reuse_detected'`.
3. The transaction commits and the request is rejected with `401 REFRESH_TOKEN_REUSED`.
4. A structured security event (`securityEvent: "refresh_token_reuse_detected"`) logs user/session/family identifiers and request context — never token values or hashes.

Because rotated rows are kept until expiry (cleanup only removes expired/inactive rows), replays are always mapped back to their family. Concurrent duplicate refreshes are **fail-closed**: the first request rotates, and the racing requests are treated as reuse and revoke the family. The frontend prevents legitimate duplicate refreshes with a shared refresh promise.

### Password security

- Argon2id (`argon2` package) with OWASP baseline parameters: 19 MiB memory, t=2, p=1, 32-byte hash.
- Zod validation on email, name and password (10–128 chars, at least one letter and one number).
- Login failures return the same generic `401 INVALID_CREDENTIALS` message (`Invalid email or password.`) for unknown email, wrong password and inactive accounts. A dummy Argon2id verification equalizes timing for unknown emails.
- Redis-backed auth rate limiters run on `/auth/signup`, `/auth/login` and `/auth/refresh`.
- Signup ignores/forbids any extra fields (including `role`) via `.strict()` schemas and always creates `role = FAN`.

## 2. API endpoints

All routes are under `/api`. Cookie-authenticated state-changing requests require the CSRF header. Responses from `/api/auth/*` carry `Cache-Control: no-store`.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/api/auth/signup` | CSRF | `{ name, email, password }` → `201 { token, user, accessTokenExpiresIn }`; sets refresh cookie; creates FAN + session |
| POST | `/api/auth/login` | CSRF | `{ email, password }` → `200 { token, user, accessTokenExpiresIn }`; sets refresh cookie; never returns the refresh token |
| POST | `/api/auth/refresh` | Refresh cookie + CSRF | Rotates the refresh token, returns `200 { token, user, accessTokenExpiresIn }`, sets the new cookie; revokes family on reuse |
| POST | `/api/auth/logout` | Refresh cookie + CSRF | Revokes the current session, clears the refresh cookie → `200 { success: true }` |
| POST | `/api/auth/logout-all` | Bearer + CSRF when cookie-auth | Revokes all active sessions for the user, clears the refresh cookie → `200 { success: true, revokedSessions }` |
| GET | `/api/auth/me` | Bearer | Safe profile `{ user }` (id, email, name, role, timestamps) |
| GET | `/api/auth/sessions` | Bearer | `{ sessions: [...] }` with metadata (`userAgent`, `ipAddress`, `createdAt`, `lastUsedAt`, `expiresAt`, `current`) |
| DELETE | `/api/auth/sessions/:id` | Bearer (+ CSRF if cookie-auth) | Revokes one session owned by the authenticated user |
| POST | `/api/auth/change-password` | Bearer (+ CSRF if cookie-auth) | `{ currentPassword, newPassword }`; revokes **all** sessions and clears the refresh cookie |
| POST | `/api/auth/ws-ticket` | Bearer (+ CSRF if cookie-auth) | `201 { ticket, expiresInSeconds, expiresAt }` — single-use WebSocket ticket |

Admin demonstration routes (all require `authenticate` + `requireAdmin`):

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/admin/overview` | Counts of active users, active sessions and live matches |
| GET | `/api/admin/users` | Safe user projections (max 50) |
| POST | `/api/admin/simulator/controls` | `{ action: 'start' \| 'pause' \| 'resume' \| 'reset' }` → `202` |

### Authorization matrix

- `authenticate` — verifies the Bearer access token, loads the session and user, attaches `req.auth = { userId, role, sessionId, familyId, user }`.
- `authorizeRole(...roles)` — returns `403 FORBIDDEN` unless `req.auth.role` (from PostgreSQL) is allowed. Exported as `authorize` as well.
- `requireAdmin` — `authorizeRole(ROLES.ADMIN)`.
- FAN users can use fan features (predictions, chat, Ask the Match) when those routers are mounted with `authenticate, authorizeRole(ROLES.FAN, ROLES.ADMIN)`. Admin/simulator routes use `authenticate, requireAdmin`.
- A FAN cannot self-register as ADMIN (`registerSchema` is strict and the service hardcodes `role: 'FAN'`), and a forged/tampered token role claim is ignored because authorization reads the DB role.

## 3. Cookies, CSRF and CORS

- Credentialed CORS uses an explicit allowlist built from `FRONTEND_URL` and/or `CORS_ORIGINS`. Wildcards are rejected by env validation; unknown origins receive `403 ORIGIN_NOT_ALLOWED`. `Access-Control-Allow-Credentials: true` is only returned for allowlisted origins.
- CSRF uses a double-submit cookie: `GET /api/csrf-token` sets the readable `kb_csrf_token` cookie and returns `{ data: { csrfToken, headerName } }`. Every state-changing `/api` request must echo the value in `x-csrf-token`; comparison is timing-safe, and the `Origin` header (when present) must be allowlisted.
- Pure Bearer requests with no auth cookies are exempt because browsers never attach `Authorization` automatically. Cookie-authenticated mutations (`refresh`, `logout`, `logout-all`, `ws-ticket`, etc.) always require CSRF.
- Default deployment is same-site (`SameSite=Lax`). If the frontend and API are on different sites, set `COOKIE_SAME_SITE=none` **and** `COOKIE_SECURE=true` (env validation enforces the pair), keep HTTPS everywhere, keep the explicit origin allowlist and send the CSRF header. `SameSite=None` is never allowed without `Secure`.

## 4. WebSocket authentication tickets

- `POST /api/auth/ws-ticket` issues a 32-byte random ticket (43+ base64url chars) valid for `WS_TICKET_TTL_SECONDS` (15–60, default 45).
- Redis stores `ws:ticket:<sha256(ticket)>` → `{ userId, role, sessionId }` with a matching TTL. Ticket values are never logged.
- During the WebSocket upgrade the gateway reads `?ticket=...` (or `Authorization: Bearer` for non-browser clients), consumes the ticket atomically with a Lua `GET`+`DEL` script, then re-checks that the `AuthSession` is active and the user is `ACTIVE`.
- Missing, invalid, expired, already-used and revoked-session tickets are rejected with `401`. Origin is still checked against the allowlist (`403`). Long-lived JWTs are never accepted in the URL.

## 5. Session management

- Multiple devices: each login creates a new `AuthSession` with its own `familyId`, `userAgent`, `ipAddress`, `createdAt`, `lastUsedAt`, `expiresAt`.
- Individual revocation: `DELETE /api/auth/sessions/:id` (ownership enforced via `userId`).
- Logout from all devices: `POST /api/auth/logout-all`.
- Password change: revokes all sessions and clears the current refresh cookie.
- Inactivity expiry: refresh rejects sessions idle past `SESSION_INACTIVITY_TTL`.
- Expired-session cleanup: `cleanupExpiredSessions` deletes expired rows and inactive active rows; the server runs a periodic scheduler (`SESSION_CLEANUP_INTERVAL`, default 1h) started in `src/server.js`.

## 6. Frontend

- `services/auth-session.js` keeps the access token **in memory only** (no `localStorage`/`sessionStorage`), owns the CSRF token and collapses refresh calls into one shared promise.
- `services/http.js` adds `Authorization: Bearer <token>`, attaches the CSRF header to mutations, and on `401` performs one shared refresh then retries the original request **once**.
- Refresh failure clears auth state and notifies `components/auth/auth-provider.jsx`, which wraps the app in `app/layout.jsx`.
- `components/auth/protected-route.jsx` redirects unauthenticated users to `/login` and blocks non-ADMIN users from `/admin`.
- Profile (`/profile`) shows account details, active sessions, per-session revoke, logout-all and change-password. Login/signup forms keep the `{ token, user }` contract and redirect to `/profile`.
- WebSocket clients should call `createWebSocketTicket()` and connect to `${WS_BASE}?ticket=<ticket>`; never put the access JWT in the URL.

## 7. Environment variables

See [`.env.example`](../.env.example). Required/canonical keys:

- `DATABASE_URL`, `REDIS_URL`, `NODE_ENV`
- `JWT_ACCESS_SECRET` (or legacy `JWT_SECRET`), `JWT_ISSUER`, `JWT_AUDIENCE`
- `ACCESS_TOKEN_TTL` (default `10m`), `REFRESH_TOKEN_TTL` (default `7d`, max `30d`)
- `SESSION_INACTIVITY_TTL`, `SESSION_CLEANUP_INTERVAL`
- `FRONTEND_URL` and/or `CORS_ORIGINS`
- `COOKIE_SECURE`, `COOKIE_SAME_SITE`, `COOKIE_DOMAIN` (optional), `REFRESH_COOKIE_PATH`
- `WS_TICKET_TTL_SECONDS` (15–60)
- `AUTH_RATE_LIMIT_WINDOW`, `AUTH_RATE_LIMIT_MAX`

No real credentials belong in `.env.example`.

## 8. Migration and local setup

Prerequisites: Node.js 20+, PostgreSQL 16, Redis 6.2+ (or Docker Compose).

```bash
cd services/api
cp .env.example .env
# Set JWT_ACCESS_SECRET / DATABASE_URL / REDIS_URL in .env
openssl rand -base64 48

npm install                 # postinstall runs prisma generate
docker compose up -d        # or point DATABASE_URL/REDIS_URL at existing servers
npm run db:deploy           # applies all migrations, including auth_sessions + inactivity index
npm run db:seed             # optional demo admin/fan + match data
npm run dev                 # API + WebSocket on http://localhost:4000
```

Migrations relevant to auth:

- `20261221220708_init` — users
- `20261222120000_cricket_domain` — `Role` enum FAN/ADMIN, `AccountStatus`, `auth_sessions` (hash, family, rotation link, metadata, indexes)
- `20261222130000_auth_session_inactivity` — index on `auth_sessions.last_used_at` for cleanup sweeps

For the frontend, set `NEXT_PUBLIC_API_URL` in the project root `.env.local` to the API base including `/api`, e.g. `http://localhost:4000/api`. Ensure `FRONTEND_URL`/`CORS_ORIGINS` in the API `.env` matches the frontend origin (`http://localhost:3000` in development).

## 9. Automated security tests

```bash
cd services/api
npm test
```

`test/run-tests.js` uses `krikbuzz_test` on PostgreSQL and Redis database 1 (override with `TEST_DATABASE_URL` / `TEST_REDIS_URL`), runs `prisma migrate deploy`, then `node --test --test-concurrency=1`. Tests need real PostgreSQL and Redis; they reset only the test database/Redis DB between cases.

Coverage in `test/auth.integration.test.js`:

- Signup, duplicate email, FAN-only role, Argon2id hash + verification, refresh cookie flags.
- Login `{token,user}` contract, 10-minute JWT claims, generic bad-credential failures.
- Missing/malformed bearer tokens, invalid signature, wrong issuer, expired access token.
- Refresh rotation, hash-only storage, replay detection, family revocation, expired/revoked/inactive refresh tokens.
- Concurrent refresh requests (one winner, fail-closed family revocation).
- Logout, per-session revoke, logout-all, password change invalidation, cleanup sweep.
- FAN denied admin routes, forged ADMIN role claim ignored, real ADMIN allowed.
- WebSocket ticket issuance, single-use consumption, replay/invalid/expired/origin rejection.
- CSRF double-submit rejection, credentialed CORS allowlist and preflight rejection.
- Environment validation (token TTL caps, wildcard origin rejection, SameSite=None requires Secure).

Existing unit tests (`utils.test.js`, `validators.test.js`) cover duration parsing, Argon2id, JWT verification and Zod schemas.

## 10. Threat model and remaining limitations

**Protected against**

- Credential stuffing/brute force: Argon2id, generic login errors, per-IP auth rate limits, password length bounds.
- Token theft from persistent browser storage: access token is memory-only; refresh token is HttpOnly/Secure cookie with narrow `Path`.
- Refresh token replay: only hashes are stored; rotation + family reuse detection revokes all descendant sessions transactionally; concurrent races cannot mint two sessions.
- CSRF against cookie-authenticated endpoints: double-submit token + origin allowlist; credentialed CORS never uses `*`.
- Privilege escalation: roles come from the database, signup is strict FAN-only, admin routes require `requireAdmin`.
- Stolen/forged access tokens: signature/issuer/audience/expiry verified and session/user status rechecked per request; logout/revocation/password change blocks access immediately.
- WebSocket credential leakage/replay: short-lived single-use Redis tickets consumed atomically; no JWT in URLs; ticket values not logged.
- Session hygiene: inactivity expiry, per-device revocation, logout-all, periodic cleanup.

**Limitations / operational notes**

- **XSS is still the main residual risk**: any script running in the page can use the in-memory access token while the tab is open and read the non-HttpOnly CSRF token. Strong CSP, output encoding and dependency hygiene remain essential.
- **Concurrent duplicate refreshes fail closed**: two simultaneous requests with the same token cause reuse detection and revoke the family. The SPA dedupes refreshes with a shared promise, but multi-tab race windows can still log a user out. A grace-window/idempotent-rotation scheme would trade a small replay window for smoother multi-tab behavior.
- **Revoked `auth_sessions` rows are retained until expiry** so replay can map to a family; cleanup removes expired rows only. Storage therefore scales with logins per refresh TTL.
- **Single-process/Redis dependency**: rate limiting and WebSocket tickets require Redis. If Redis is unavailable, ticket issuance/consumption and auth limits fail closed rather than bypassing.
- **Rate limits are per IP**, not per account/device; distributed botnets or shared NATs can hit limits differently than intended. Add account-based throttling/alerts if abuse appears.
- **No MFA, email verification, password reset, breach-password checks or explicit token denylist outside the DB session check** are included. Password change and logout rely on the `AuthSession` row, not a separate access-token blocklist.
- **Security events are structured logs**, not a tamper-evident audit store. Ship logs to a protected sink and add alerting on `refresh_token_reuse_detected`.
- **Cross-site deployments** need `SameSite=None; Secure`, HTTPS termination, the exact frontend origin allowlist and CSRF header forwarding; misconfiguration fails closed via env validation/CORS, but should be covered by deployment smoke tests.
- **HTTPS is mandatory in production** (`COOKIE_SECURE=true`, HSTS); cookies and bearer tokens must never traverse plaintext HTTP.
