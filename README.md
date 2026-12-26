# Krikbuzz Live

A mobile-first, real-time cricket match centre with AI commentary, grounded match Q&A, over-by-over fan predictions, and moderated fan chat. Built in **JavaScript / JSX only** (no TypeScript/TSX) across a Next.js App Router frontend and an Express + PostgreSQL + Redis + Apache Kafka + native WebSocket (`ws`) backend.

---

## Features

### 1. Live Match Centre & Scoreboard
- Real-time scoreboard with runs, wickets, overs, current run rate, target, required run rate, and innings state.
- Full batting and bowling scorecards, fall of wickets, recent overs chips, and ball-by-ball timeline derived from PostgreSQL `Ball` and `ScoreSnapshot` records.
- Over-by-over **Match Momentum** visualization computed strictly from persisted delivery records.

### 2. Native WebSocket (`ws`) Streaming & Zero-Gap Reconnect Replay
- Authenticates upgrades via short-lived, single-use Redis tickets (`POST /api/auth/ws-ticket`), never exposing long-lived JWTs in WebSocket URLs.
- Subscribes to Redis Pub/Sub before querying PostgreSQL for `seq > since`, replays missed balls in ascending order, flushes buffered live frames, and deduplicates by `(matchId, seq)` so reconnects never miss or duplicate deliveries.

### 3. Always-Live `demo` Simulator & Historical Replay
- Dedicated `demo` match simulator (`npm run worker:simulator`) emits at least one delivery every 2 seconds (`SIMULATOR_INTERVAL_MS=2000`), coordinated across instances with a Redis distributed lease lock.
- Admin controls (`POST /api/matches/:id/simulate` for `start`, `stop`, `reset`), manual scorer (`POST /api/matches/:id/balls`), and historical replay (`POST /api/matches/:id/replay`) all share the same transactional `recordBall()` domain service.

### 4.(Bonus) Encrypted Private Friend Chat Rooms (E2EE)
- Watch-party rooms per match (`/api/rooms`) where users create a room, copy an invite link (`/match/:id?room=KB-XXXXXX#key=...`) or room code + secret key, and chat privately while watching live scores.
- Messages are encrypted client-side using WebCrypto **AES-256-GCM** before leaving the browser; the server stores and broadcasts only `{ ciphertext, iv, version }` without ever seeing the plaintext or `#key` fragment.
- Unauthenticated invite links automatically redirect to `/login?next=...` and return directly to the room after sign-in.

### 5. Over-by-Over Predictions & Match Leaderboard
- Fans predict runs per over (`0-5`, `6-10`, `11+`) with one prediction per user per `(innings, over)`.
- Server-side locking prevents edits once the first delivery of an over is bowled; settled overs award `+10` points for an exact bucket and `+3` points for an adjacent bucket, updating the match leaderboard.

### 6. Moderated Fan Chat
- Match-specific live fan chat (`POST /api/matches/:id/chat`) enforced by a Redis sliding-window rate limit (**5 messages per 10 seconds per user** across instances).
- Two-stage moderation combines fast deterministic abuse/spam/PII checks with LLM contextual classification, returning `422 MESSAGE_BLOCKED` on violations and failing closed (`503 MODERATION_UNAVAILABLE`) if the moderation provider is unreachable.

### 7. Grounded AI Commentary, Ask the Match & Innings Summary
- **Asynchronous Ball Commentary**: Triggered via Kafka (`krikbuzz-ai-v1`) without blocking ball persistence or live WebSocket delivery.
- **Ask the Match** (`POST /api/matches/:id/ask`): Answers questions strictly from persisted PostgreSQL match facts and refuses unsupported queries, with optional browser **Voice Ask** (Speech-to-Text + Text-to-Speech).
- **Innings Summary**: Generates three data-backed highlights on innings completion, with deterministic template fallbacks when `LLM_API_KEY` is unset.

### 8. Security, Authentication & Role-Based Access Control
- 10-minute `HS256` access JWT held in frontend memory only + rotating opaque refresh tokens stored as SHA-256 hashes in `AuthSession` and delivered in `HttpOnly` cookies.
- Token-family reuse detection, Argon2id password hashing, double-submit CSRF protection, strict CORS allowlists, and `FAN` / `ADMIN` RBAC.

### 9. Kafka Event-Driven Outbox & External Cricket Provider
- Every ball and approved chat message writes an `OutboxEvent` in the same PostgreSQL transaction, drained by a `SKIP LOCKED` outbox publisher to Apache Kafka (`krikbuzz.match.ball.v1`, `krikbuzz.chat.message.v1`, etc.) with retries and dead-letter handling.
- Optional **External Cricket Provider** (`worker:provider`) syncs real-world fixtures and polls live matches from CricAPI or custom REST feeds into `recordBall()`.

### 10. PWA, Offline Scorecard Cache & Web Push Notifications
- Installable web app (`public/sw.js`) that caches static assets and read-only scorecard snapshots with clear offline/stale indicators.
- Opt-in VAPID Web Push alerts (`POST /api/notifications/push/subscribe`) for wickets and innings/match milestones.

## Features & Status

| Feature | Status | Notes |
| --- | --- | --- |
| Live Scoreboard, Batting/Bowling Scorecard, Fall of Wickets | Implemented | Derived from PostgreSQL `Ball` & `ScoreSnapshot` rows |
| Always-Live `demo` Match Simulator | Implemented | Emits `>= 1` ball every 3s (`SIMULATOR_INTERVAL_MS=2000`), Redis lease-locked |
| Native WebSocket (`ws`) Live Feed & Reconnect Replay | Implemented | Single-use Redis ticket auth, PostgreSQL `seq > since` replay + live buffer dedupe |
| Sequence-Based Ball API (`GET /api/matches/:id/balls?since=<seq>`) | Implemented | Ascending `seq`, optional `limit` pagination |
| Encrypted Private Friend Chat Rooms | Implemented | Client-side WebCrypto AES-256-GCM, invite links/codes, auto-redirect after login |
| Over Predictions & Match Leaderboard | Implemented | Buckets `0-5`, `6-10`, `11+`; server-side over-start lock; `+10` exact / `+3` adjacent |
| Fan Chat with Rate Limiting & AI Moderation | Implemented | Redis 5 msg / 10s sliding window, local filter + LLM moderation (`422` / fail-closed `503`) |
| AI Commentary, Ask the Match & Innings Summary | Implemented | Grounded in PostgreSQL match facts; deterministic template fallback when `LLM_API_KEY` is unset |
| External Live Cricket Provider Adapter | Implemented | Optional CricAPI / custom REST fixture sync & live ball poller (`worker:provider`) |
| Kafka Event-Driven Outbox & Consumers | Implemented | Transactional `OutboxEvent` (`FOR UPDATE SKIP LOCKED`) + 5 independent consumer groups |
| PWA, Offline Scorecard Cache & Web Push | Implemented | Manifest, service worker (`public/sw.js`), VAPID push notifications |
| Voice Ask the Match & Match Momentum Chart | Implemented | Browser `SpeechRecognition`/`SpeechSynthesis` + over-by-over runs/wickets chart |

---

## Tech Stack

- **Frontend**: Next.js 16 (App Router, JavaScript/JSX), React 19, Tailwind CSS v4, `lucide-react`
- **Backend API & Workers**: Node.js 20+, Express 5 (ESM), native `ws` WebSocket server, `argon2`, `jsonwebtoken`, `zod`, `kafkajs`, `web-push`
- **Database**: PostgreSQL 16 + Prisma `6.19.3` (`prisma-client-js` JavaScript client)
- **Cache, Coordination & Fan-out**: Redis 7 (`ioredis`)
- **Event Backbone**: Apache Kafka (`apache/kafka:3.9.1`, KRaft mode in Docker Compose)
- **AI Integration**: OpenAI-compatible & Gemini OpenAI-compatible HTTP endpoint (`LLM_API_KEY`) + Vercel AI SDK (`ai`)

---

## Architecture Overview

1. **Producers** (Demo Simulator, Admin Scorer `POST /api/matches/:id/balls`, Historical Replay `POST /api/matches/:id/replay`, External Provider Poller) all call `recordBall()` in [scoring.service.js](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/services/api/src/services/scoring.service.js).
2. `recordBall()` locks the `Match` row (`FOR UPDATE`) and commits `Ball`, `ScoreSnapshot`, `MatchEvent`, and `OutboxEvent` in **one PostgreSQL transaction**.
3. The Kafka outbox publisher drains `OutboxEvent` rows to Kafka (`krikbuzz.match.ball.v1`, etc.).
4. Independent Kafka consumers process events idempotently (`ProcessedKafkaEvent`):
   - **Realtime consumer** → Redis Pub/Sub (`krikbuzz:realtime`) → all WebSocket (`ws`) instances → subscribed browsers.
   - **AI consumer** → generates async ball commentary & innings summaries in PostgreSQL.
   - **Analytics consumer** → updates `MatchAnalytics`.
   - **Notification router & delivery consumers** → dispatches Web Push notifications.

See [ARCHITECTURE.md](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/ARCHITECTURE.md), [API.md](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/API.md), and [DATABASE.md](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/DATABASE.md) for full details.

---

## Prerequisites

- **Node.js** 20+ (verified on Node 22) and **pnpm** (`npm` works in `services/api`)
- **Docker** with Compose v2 (for local PostgreSQL 16, Redis 7, and Apache Kafka)

---

## Installation & Environment Configuration

1. **Install dependencies**:
   ```powershell
   # Frontend (repo root)
   pnpm install

   # Backend (services/api)
   cd services/api
   npm install
   ```

2. **Configure environment files** (never commit `.env` or `.env.local`):
   ```powershell
   # Root frontend
   cp .env.example .env.local

   # Backend API
   cd services/api
   cp .env.example .env
   ```
   In `services/api/.env`:
   - Set `JWT_ACCESS_SECRET` to a random >= 32-character secret (`openssl rand -base64 48`).
   - Verify `DATABASE_URL`, `REDIS_URL` (port `6380` in Docker Compose), and `KAFKA_BROKERS=localhost:29092`.
   - Optional: set `LLM_API_KEY`, `LLM_PROVIDER_BASE_URL`, `LLM_MODEL` for AI moderation, Ask the Match, and AI commentary.
   - Optional: set `CRICKET_PROVIDER=cricapi` and `CRICKET_PROVIDER_API_KEY` for real-world fixture/score syncing.

### Example Environment Files (`.env.example`)

**Frontend root (`.env.example` → `.env.local`):**
```dotenv
NEXT_PUBLIC_API_URL=http://localhost:4000/api
# Optional override when the WebSocket server is hosted separately.
# NEXT_PUBLIC_WS_URL=wss://api.example.com/ws
```

**Backend API (`services/api/.env.example` → `services/api/.env`):**
```dotenv
NODE_ENV=development
HOST=0.0.0.0
PORT=4000
TRUST_PROXY_HOPS=0
LOG_LEVEL=info
SHUTDOWN_TIMEOUT_MS=10000

# Docker Compose local defaults
POSTGRES_USER=krikbuzz
POSTGRES_PASSWORD=krikbuzz_dev_password
POSTGRES_DB=krikbuzz
POSTGRES_PORT=5432
REDIS_PASSWORD=krikbuzz_dev_password
REDIS_PORT=6380
KAFKA_PORT=29092

DATABASE_URL=postgresql://krikbuzz@127.0.0.1:5432/krikbuzz?sslmode=disable
REDIS_URL=redis://:krikbuzz_dev_password@127.0.0.1:6380/0

JWT_ACCESS_SECRET=replace-with-at-least-32-random-development-characters
JWT_ISSUER=krikbuzz-api
JWT_AUDIENCE=krikbuzz-web
ACCESS_TOKEN_TTL=10m
REFRESH_TOKEN_TTL=7d
SESSION_INACTIVITY_TTL=7d
SESSION_CLEANUP_INTERVAL=1h

FRONTEND_URL=http://localhost:3000
CORS_ORIGINS=http://localhost:3000
ACCESS_COOKIE_NAME=kb_access_token
REFRESH_COOKIE_NAME=kb_refresh_token
CSRF_COOKIE_NAME=kb_csrf_token
CSRF_HEADER_NAME=x-csrf-token
REFRESH_COOKIE_PATH=/api/auth
COOKIE_SAME_SITE=lax
COOKIE_SECURE=false

RATE_LIMIT_WINDOW=1m
RATE_LIMIT_MAX=300
AUTH_RATE_LIMIT_WINDOW=15m
AUTH_RATE_LIMIT_MAX=20
CHAT_RATE_LIMIT_WINDOW=10s
CHAT_RATE_LIMIT_MAX=5
CHAT_MODERATION_MODEL=openai/gpt-4o-mini
CHAT_MODERATION_TIMEOUT_MS=6000

WS_PATH=/ws
WS_HEARTBEAT_INTERVAL_MS=30000
WS_TICKET_TTL_SECONDS=45
REALTIME_CHANNEL=krikbuzz:realtime
EVENT_BUS_STREAM_PREFIX=krikbuzz:events
EVENT_BUS_CONSUMER_GROUP=krikbuzz-workers

# Kafka event pipeline (Kafka is started by docker compose).
KAFKA_BROKERS=localhost:29092
KAFKA_CLIENT_ID=krikbuzz-api
KAFKA_RETRIES=5
KAFKA_RETRY_INITIAL_MS=300
KAFKA_OUTBOX_POLL_MS=500
KAFKA_OUTBOX_BATCH_SIZE=50
KAFKA_OUTBOX_LEASE_MS=30000
KAFKA_CONSUMER_RETRIES=5
KAFKA_TOPIC_PARTITIONS=12
KAFKA_REPLICATION_FACTOR=1
KAFKA_GROUP_PREFIX=krikbuzz

SIMULATOR_INTERVAL_MS=2000
SIMULATOR_LOCK_TTL_MS=10000

# Optional AI provider (e.g. free Gemini OpenAI-compatible endpoint). Leave empty for template fallbacks.
LLM_API_KEY=
LLM_PROVIDER_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
LLM_MODEL=gemini-flash-lite-latest
LLM_TIMEOUT_MS=8000
LLM_MAX_OUTPUT_TOKENS=300
AI_PROMPT_VERSION=1

# Optional live external cricket data provider (disabled | cricapi | custom).
CRICKET_PROVIDER=disabled
CRICKET_PROVIDER_BASE_URL=https://api.cricapi.com/v1
CRICKET_PROVIDER_API_KEY=
CRICKET_PROVIDER_TIMEOUT_MS=8000
CRICKET_PROVIDER_FIXTURE_SYNC_MS=300000
CRICKET_PROVIDER_POLL_MS=5000
```

---

## Local Development Setup

### 1. Start Infrastructure (PostgreSQL, Redis, Kafka)
```powershell
cd services/api
docker compose up -d postgres redis kafka
```

### 2. Migrate & Seed Database
```powershell
cd services/api
npm run db:generate
npm run db:deploy
npm run db:seed
```

### 3. Start Backend, Workers, Simulator & Frontend
Run each process in its own terminal:

```powershell
# Terminal 1: API + WebSocket server (http://localhost:4000, ws://localhost:4000/ws)
cd services/api
npm run dev

# Terminal 2: Kafka Outbox Publisher + Consumers
cd services/api
npm run worker

# Terminal 3 (optional): Always-live `demo` simulator (>= 1 ball every 2s)
cd services/api
npm run worker:simulator

# Terminal 4 (optional): External live cricket provider poller
cd services/api
npm run worker:provider

# Terminal 5: Next.js Frontend (http://localhost:3000)
pnpm dev
```

Verify health:
- `GET http://localhost:4000/api/health` → `{"status":"ok"}`
- `GET http://localhost:4000/api/health/ready` → `{"ready":true,"status":"ok","checks":{"database":"up","redis":"up"}}`

---

## Seeded Test Accounts & Demo Match

`npm run db:seed` creates:

| Role | Email | Default Password |
| --- | --- | --- |
| `ADMIN` | `admin@krikbuzz.live` | `KrikbuzzAdmin2026!` |
| `FAN` | `fan@krikbuzz.live` | `KrikbuzzFan2026!` |

*(Override via `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_FAN_EMAIL`, `SEED_FAN_PASSWORD` before seeding.)*

Seeded matches:
- `demo` (`LIVE`, `SIMULATOR`) — always-live simulator target (`POST /api/matches/demo/simulate` with `{"action":"start"|"stop"|"reset"}`).
- `match_demo_live_pnl_045` (`LIVE`, `SIMULATOR`) — 234 pre-seeded balls and snapshots for instant scorecard, momentum, and replay testing.
- `match_demo_historical_2025_final` (`HISTORICAL`) — read-only historical archive match.

---

## Test Commands

### Backend Unit Tests (no database required)
```powershell
cd services/api
node --test test/utils.test.js test/validators.test.js test/websocket.unit.test.js test/push.service.test.js test/ai-features.test.js test/kafka-event-driven.test.js test/external-provider.test.js
```

### Backend Full Integration Tests (requires PostgreSQL + Redis)
```powershell
cd services/api
$env:TEST_DATABASE_URL="postgresql://krikbuzz:krikbuzz_dev_password@localhost:5432/krikbuzz_test?schema=public"
$env:TEST_REDIS_URL="redis://:krikbuzz_dev_password@127.0.0.1:6380/1"
node --test --test-concurrency=1 test/*.test.js
```

### Frontend Tests & Build
```powershell
node --experimental-default-type=module --test services/match-momentum.test.mjs
pnpm build
```

See [TEST_REPORT.md](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/TEST_REPORT.md) for executed results and [DEMO.md](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/DEMO.md) for the end-to-end demo walkthrough.

---

## AI Provider & Usage Summary

- **Moderation**: Local deterministic filter + LLM classifier (`POST /api/matches/:id/chat`). Fails closed (`503 MODERATION_UNAVAILABLE`) if the LLM provider is unreachable.
- **Commentary & Innings Summary**: Asynchronous Kafka consumer (`krikbuzz-ai-v1`), grounded in persisted `Ball` rows with deterministic template fallback when `LLM_API_KEY` is unset.
- **Ask the Match**: Grounded in PostgreSQL match facts; refuses unsupported questions.

See [AI_USAGE.md](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/AI_USAGE.md) for full details.

---

## Known Limitations

- **External Cricket API**: Free tiers (e.g. CricAPI) often set `bbbEnabled: false` on minor/completed matches, providing innings summaries without ball-by-ball deliveries. Ball-by-ball momentum and commentary remain empty unless deliveries are supplied or a `SIMULATOR`/`SCORER` match is used.
- **Local Docker Compose Kafka**: Single-node KRaft broker (`replicationFactor=1`) is for local development only; production requires a replicated Kafka cluster.
- **Chat Moderation**: Intentionally fails closed (`503`) if no `LLM_API_KEY` / `AI_GATEWAY_API_KEY` is configured or if the provider times out.
- **50-Client Load Benchmark**: Not yet executed in this environment; see [TEST_REPORT.md](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/TEST_REPORT.md).
