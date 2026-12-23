# Krikbuzz Live — Architecture & Event-Driven Design

## 1. System Architecture Diagram

```text
Next.js Frontend (App Router, JS/JSX)
  ├── REST (in-memory JWT + HttpOnly refresh cookie + CSRF) ──> Express 5 API
  └── Native WebSocket (/ws?matchId=<id>&since=<seq>&ticket=...) ──> ws Gateway (N instances)
                                                                          ^
                                                                          | Redis Pub/Sub (krikbuzz:realtime)
Demo Simulator ─────┐                                                     |
Admin Scorer ───────┼─> recordBall() ──> PostgreSQL TX:               Realtime Consumer
Historical Replay ──┤   (FOR UPDATE)     ├─ Ball + Wicket             (krikbuzz-realtime-v1)
External Provider ──┘                    ├─ ScoreSnapshot                 ^
                                         ├─ MatchEvent                    |
                                         └─ OutboxEvent ──> Outbox Pub ──> Apache Kafka (key: matchId)
                                                                          ├──> AI Consumer (krikbuzz-ai-v1) ──> Commentary
                                                                          ├──> Analytics Consumer (krikbuzz-analytics-v1) ──> MatchAnalytics
                                                                          └──> Notification Router + Delivery ──> Web Push
```

---

## 2. Data Flow for Every Ball

1. **Producer validation**: Every producer (demo simulator, admin `POST /api/matches/:id/balls`, historical replay `POST /api/matches/:id/replay`, external provider poller) calls `recordBall()` in [scoring.service.js](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/services/api/src/services/scoring.service.js).
2. **Authoritative PostgreSQL transaction**:
   - Locks the `matches` row (`SELECT ... FOR UPDATE`).
   - Checks `eventId` idempotency.
   - Assigns strictly increasing `seq = lastBallSeq + 1`.
   - Inserts `Ball` (and optional `Wicket`), updates `Innings` and `Match` totals, locks over predictions on the first delivery of an over, scores completed overs on the 6th legal ball, creates `ScoreSnapshot`, `MatchEvent`, and `OutboxEvent` (`topic: krikbuzz.match.ball.v1`).
3. **Outbox publisher** ([outbox.service.js](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/services/api/src/services/outbox.service.js)):
   - Claims eligible `OutboxEvent` rows using `FOR UPDATE SKIP LOCKED` while blocking later `aggregate_sequence` rows for the same `matchId`.
   - Publishes to Kafka keyed by `matchId` with `acks=-1` and marks `PUBLISHED` only after broker acknowledgment.
   - Retries transient failures with exponential backoff; routes exhausted events to `krikbuzz.dead-letter.v1` before marking `DEAD`.

---

## 3. WebSocket Reconnect & Replay Algorithm

Implemented in [gateway.js](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/services/api/src/websocket/gateway.js) and [connection.js](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/services/api/src/websocket/connection.js):

1. **Single-use ticket auth**: Client calls `POST /api/auth/ws-ticket` (Bearer JWT) to get a 45s opaque ticket stored in Redis (`ws:ticket:<sha256>`). On upgrade to `/ws?matchId=<id>&since=<seq>&ticket=<ticket>`, the gateway atomically consumes the ticket in Redis (`GETDEL` / Lua).
2. **Subscribe before replay**: Socket joins room `match:<matchId>` (already subscribed to Redis Pub/Sub `krikbuzz:realtime`) in `CATCHING_UP` state. Any live events arriving during replay are buffered in memory.
3. **PostgreSQL catch-up**: Gateway queries `Ball` rows where `matchId = <id>` and `seq > since` in ascending `seq` order (`WS_REPLAY_PAGE_SIZE=500`).
4. **Flush & deduplicate**: Sends replayed balls ascending, then flushes buffered live events ascending while dropping any `seq <= lastSentSeq` (duplicate protection across the replay-to-live boundary).
5. **Live transition**: Emits `replay.complete` and switches the connection to `LIVE` delivery.

---

## 4. Redis Pub/Sub & Two-Instance Deployment

- **Redis Pub/Sub role**: Low-latency transport (`krikbuzz:realtime`) between the Kafka `realtimeConsumer` and every API/WebSocket instance. Redis is **not** permanent history; PostgreSQL handles all `since` catch-up.
- **Two-instance deployment**:
  - Instance A and Instance B each run `createRealtimeBridge()` subscribed to `krikbuzz:realtime`.
  - When a ball or approved chat message arrives from Kafka → `realtimeConsumer` → Redis `PUBLISH`, both Instance A and Instance B receive it and fan it out to their local `ws` clients in `match:<matchId>`.
  - Shared Redis state also coordinates chat rate limits (`rl:chat:user:<userId>`), WebSocket tickets (`ws:ticket:*`), and simulator distributed lease locks.

---

## 5. Database Model

PostgreSQL 16 + Prisma (`6.19.3`) models:
- **Identity**: `User`, `AuthSession` (hashed rotating refresh tokens + `familyId` reuse detection).
- **Cricket**: `Team`, `Match` (with `CHECK` constraints isolating `HISTORICAL` from `LIVE`), `Innings`, `Ball` (`@@unique([matchId, seq])`, `eventId` unique), `Wicket`, `ScoreSnapshot`.
- **Engagement**: `Prediction`, `OverScore`, `ChatMessage`, `Commentary`, `PushSubscription`, `NotificationPreference`.
- **Events & Analytics**: `MatchEvent`, `OutboxEvent`, `ProcessedKafkaEvent`, `MatchAnalytics`.

See [DATABASE.md](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/DATABASE.md) for full details.

---

## 6. Kafka Topics & Consumer Groups

| Topic | Partitions | Purpose |
| --- | ---: | --- |
| `krikbuzz.match.ball.v1` | 12 | Validated ball & wicket events (keyed by `matchId`) |
| `krikbuzz.match.innings-ended.v1` | 6 | Innings completion |
| `krikbuzz.chat.message.v1` | 6 | Approved fan chat messages |
| `krikbuzz.notification.v1` | 6 | Notification requests & match milestones |
| `krikbuzz.match.commentary-ready.v1` | 6 | Async AI commentary & innings summaries |
| `krikbuzz.dead-letter.v1` | 3 | Permanently failed outbox or consumer events |

| Consumer Group | Topics | Responsibility |
| --- | --- | --- |
| `krikbuzz-realtime-v1` | ball, chat, commentary-ready | Publish normalized frames to Redis Pub/Sub |
| `krikbuzz-ai-v1` | ball, innings-ended | Generate & persist AI commentary and innings summaries |
| `krikbuzz-analytics-v1` | ball | Recompute persisted `MatchAnalytics` |
| `krikbuzz-notification-router-v1` | ball, innings-ended | Route wickets & innings completion to notification topic |
| `krikbuzz-notification-delivery-v1` | notification | Dispatch eligible Web Push notifications |

---

## 7. AI Worker Design

- `krikbuzz-ai-v1` consumes `krikbuzz.match.ball.v1` and `krikbuzz.match.innings-ended.v1` asynchronously—never blocking `recordBall()` or `krikbuzz-realtime-v1`.
- Uses `ProcessedKafkaEvent` (`(consumerName, eventId)`) for idempotency and retries with backoff before routing failures to `krikbuzz.dead-letter.v1`.
- Falls back to deterministic template commentary/summaries if `LLM_API_KEY` is absent or the provider fails.

---

## 8. Scaling Limitations & Trade-offs

- **PostgreSQL `FOR UPDATE` per match**: Serializing writes per `matchId` guarantees strict `seq` monotonicity and atomic prediction locking, but caps write throughput for a single match to one transaction at a time (more than enough for cricket's delivery rate, while allowing different matches to scale concurrently).
- **Operational complexity**: Running Kafka + Outbox + Worker alongside PostgreSQL and Redis adds moving parts and ~500ms outbox polling latency (`KAFKA_OUTBOX_POLL_MS=500`).
- **Single-node local Kafka**: Compose uses 1 broker with `replicationFactor=1`; production requires multi-broker replication and `min.insync.replicas >= 2`.
- **WebSocket backpressure**: Slow clients exceeding `WS_MAX_BUFFERED_BYTES` beyond `WS_SLOW_CLIENT_CLOSE_MS` are closed with `1013` and recover cleanly via `since` replay on reconnect.
