# Krikbuzz Live event architecture

## Event flow

```text
Demo simulator ─┐
Admin scorer ────┼─> recordBall validation/scoring
Historical replay┘          │
                             │ one PostgreSQL transaction
                             ├─ Ball + score snapshot + match event
                             └─ OutboxEvent
                                    │
                             outbox publisher
                                    │ keyed by matchId
                                    v
                                  Kafka
                  ┌─────────────────┼────────────────────┐
                  v                 v                    v
              Realtime            AI                  Analytics
                  │                 │                    │
             Redis Pub/Sub      commentary-ready     PostgreSQL
                  │              Kafka topic         MatchAnalytics
          each WS instance
            local match hub
                  │
          clients on /ws

Ball/innings events ─> notification router ─> notification topic
                                              │
                                      push delivery consumer
```

PostgreSQL is authoritative for scoring, snapshots, analytics facts, and REST/WebSocket replay. Redis Pub/Sub is only the low-latency fan-out between Kafka consumers and WebSocket instances; it is not used as a durable event store. The existing `/ws?matchId=<id>&since=<seq>` contract and PostgreSQL replay path are unchanged.

Every scoring producer must call `recordBall`. It validates the delivery and assigns the next sequence while holding the match row lock. The ball, score snapshot, match event, and Kafka outbox entry are committed together. Publishing to Kafka is asynchronous and is never part of the scoring request transaction. `historicalReplayService.replayDeliveries` is the ordered replay adapter; it calls the same scoring service and only writes to a live, writable match.

## Topics and partitioning

| Topic | Purpose | Default partitions |
| --- | --- | ---: |
| `krikbuzz.match.ball.v1` | Validated ball and wicket events | 12 |
| `krikbuzz.match.innings-ended.v1` | Innings completion | 6 |
| `krikbuzz.chat.message.v1` | Approved, persisted chat messages | 6 |
| `krikbuzz.notification.v1` | Notification requests and match notifications | 6 |
| `krikbuzz.match.commentary-ready.v1` | AI commentary and innings summaries | 6 |
| `krikbuzz.dead-letter.v1` | Permanently failed outbox or consumer events | 3 |

Ball, chat, notification, and commentary messages use the match ID as the Kafka key. The ball topic's key is essential: all deliveries for one match map to the same partition and retain their sequence order. The default partition count is configurable at topic creation. Do not increase an existing keyed topic's partition count casually; Kafka may map a key to a different partition after expansion. Review ordering and replay implications before changing it.

The local Compose broker is single-node development infrastructure with replication factor 1, not a production durability profile. Production should use a replicated Kafka cluster, suitable replication/minimum-ISR settings, authentication, TLS, and broker monitoring.

## Consumer groups

Each consumer has an independent group so work can proceed concurrently without stealing messages from another concern:

| Group | Subscribed topics | Responsibility |
| --- | --- | --- |
| `krikbuzz-realtime-v1` | ball, chat, commentary-ready | Publish normalized WebSocket events to Redis Pub/Sub |
| `krikbuzz-ai-v1` | ball, innings-ended | Generate and persist ball commentary and three-highlight summaries |
| `krikbuzz-analytics-v1` | ball | Recalculate persisted innings/over/player analytics |
| `krikbuzz-notification-router-v1` | ball, innings-ended | Convert wickets and innings completion into notification requests |
| `krikbuzz-notification-delivery-v1` | notification | Dispatch eligible push notifications |

The group prefix can be set with `KAFKA_GROUP_PREFIX`. Consumers track processed event IDs in PostgreSQL. AI and notification effects are persisted or dispatched independently from realtime and analytics.

## Delivery, retries, and recovery

1. Scoring writes the event to `outbox_events` in its scoring transaction.
2. The outbox worker claims rows using PostgreSQL row locks and `SKIP LOCKED`. It will not claim a later event for the same aggregate while an earlier one is unpublished.
3. The publisher sends with the aggregate ID as key and `acks=-1`, then marks the row published. A crash after Kafka accepted a send but before PostgreSQL records success can cause a duplicate; stable event IDs and consumer idempotency handle this at-least-once boundary.
4. Failed outbox sends use bounded exponential backoff. Once retries are exhausted, the event is moved to the dead-letter topic before its outbox row is marked `DEAD`. If dead-letter publishing is unavailable, the row remains retryable and continues blocking later events for that match.
5. Consumers retry processing with bounded exponential backoff. A successful handler is followed by an offset commit. A permanently failed event is written to the dead-letter topic before its offset is committed; if dead-letter publishing fails, the offset is not committed and Kafka will redeliver it.
6. Restarting the worker resumes from Kafka consumer offsets and eligible outbox rows. PostgreSQL remains the source for replay, so a WebSocket reconnect can recover missed balls even when Redis was unavailable.

The demo simulator's reset also writes an ordered `match.reset` outbox event and preserves existing outbox records. A separate monotonic match event sequence is not reset when the demo score sequence returns to zero, so delayed pre-reset events cannot be silently deleted or reordered behind the next innings' balls.

Consumer groups use separate processing markers. Consumers that update PostgreSQL write the marker atomically with their database effects. Realtime delivery uses an idempotency marker to suppress ordinary duplicate deliveries; as with any external Pub/Sub side effect, a process crash between publishing and recording the marker can still cause a duplicate, and clients continue to deduplicate ball frames by sequence.

## Local development

From the API directory:

```powershell
docker compose up -d postgres redis kafka
npm run worker
```

Run the API and simulator separately with their existing scripts. The API package's `.env` uses `KAFKA_BROKERS=localhost:29092` for the host-published Compose listener. Containers on the Compose network should use `kafka:9092`. Topic creation is performed by the Kafka worker after the broker becomes reachable.
