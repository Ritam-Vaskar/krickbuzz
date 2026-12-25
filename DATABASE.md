# Krikbuzz Live — Database Schema & Data Model

Krikbuzz Live uses **PostgreSQL 16** with **Prisma (`6.19.3`)** (`prisma-client-js` generator, JavaScript-only). PostgreSQL is the authoritative source of truth for identity, matches, ball-by-ball history, predictions, chat, AI commentary, analytics, and the Kafka transactional outbox.

Schema directory: [services/api/prisma/schema](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/services/api/prisma/schema) (`base.prisma`, `identity.prisma`, `matches.prisma`, `scoring.prisma`, `engagement.prisma`, `events.prisma`)  
Migrations: [services/api/prisma/schema/migrations](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/services/api/prisma/schema/migrations)

---

## Core Models & Constraints

### Identity & Sessions
- **`User`** (`users`): `id`, `email` (unique), `name`, `passwordHash` (Argon2id), `role` (`FAN` | `ADMIN`), `status` (`ACTIVE` | `SUSPENDED` | `DISABLED`), `lastLoginAt`.
- **`AuthSession`** (`auth_sessions`): `userId`, `refreshTokenHash` (unique SHA-256 hex digest — plaintext refresh tokens are never stored), `familyId`, `expiresAt`, `lastUsedAt`, `revokedAt`, `revokedReason`, `replacedBySessionId`, `userAgent`, `ipAddress`. Indexed on `userId`, `familyId`, `expiresAt`, `lastUsedAt`.

### Cricket Domain
- **`Team`** (`teams`): `id`, `name` (unique), `shortName`, `code` (unique), `logoUrl`, `homeVenue`.
- **`Match`** (`matches`): `id`, `slug` (unique), `externalId`, `title`, `league`, `stage`, `format` (`T20` | `ODI` | `TEST` | `T10` | `THE_HUNDRED` | `CUSTOM`), `status` (`SCHEDULED` | `LIVE` | `COMPLETED` | `HISTORICAL` | `REPLAY`), `source` (`SIMULATOR` | `SCORER` | `EXTERNAL_PROVIDER` | `HISTORICAL`), `oversPerInnings`, `homeTeamId`, `awayTeamId`, `currentInningsNumber`, `winnerTeamId`, `resultSummary`, `lastBallSeq`, `lastEventSeq`.
  - DB `CHECK` constraints enforce `home_team_id <> away_team_id` and keep `HISTORICAL` records distinct from `LIVE` matches.
- **`Innings`** (`innings`): `matchId`, `inningsNumber` (`@@unique([matchId, inningsNumber])`), `battingTeamId`, `bowlingTeamId`, `runs`, `wickets`, `legalBalls`, `extrasTotal`, `target`, `status` (`IN_PROGRESS` | `COMPLETED`), `lastBallSeq`.
- **`Ball`** (`balls`): `matchId`, `inningsId`, `seq` (`@@unique([matchId, seq])` for gap-free replay), `overNumber` (0-based), `ballNumber`, `batterName`, `bowlerName`, `nonStrikerName`, `runsOffBat`, `extras`, `extraType`, `totalRuns`, `isWicket`, `legalDelivery`, `source`, `eventId` (unique idempotency key), `deliveredAt`.
- **`Wicket`** (`wickets`): 1-to-1 with `Ball` (`ballId` unique), `dismissalType`, `batterName`, `bowlerName`, `fielderName`, `description`.
- **`ScoreSnapshot`** (`score_snapshots`): versioned innings state per ball (`revision`, `lastBallSeq`, `runs`, `wickets`, `legalBalls`, `runRate`, `target`, `requiredRunRate`).

### Predictions, Chat, AI & Notifications
- **`Prediction`** (`predictions`): `userId`, `matchId`, `inningsId`, `overNumber`, `optionId` (`"0-5"` | `"6-10"` | `"11+"`), `status` (`OPEN` | `LOCKED` | `WON` | `LOST` | `VOID`), `pointsAwarded`. Enforces one prediction per user per `(inningsId, overNumber)`.
- **`OverScore`** (`over_scores`): records settled over totals and winning bucket (`@@unique([inningsId, overNumber])`).
- **`ChatMessage`** (`chat_messages`): `matchId`, `userId`, `body`, `moderationStatus` (`PENDING` | `APPROVED` | `FLAGGED` | `REJECTED`), `moderationReason`, `moderatedAt`, `moderatedById`.
- **`Commentary`** (`commentaries`): linked to `sourceBallId`, stores `text`, `source` (`HUMAN` | `AI` | `EXTERNAL_PROVIDER` | `SIMULATOR`), `aiStatus` (`NOT_REQUESTED` | `PENDING` | `COMPLETED` | `FAILED`), `aiModel`.
- **`PushSubscription`** & **`NotificationPreference`**: Web Push VAPID endpoints (`p256dh`, `auth`) and per-user preferences (`wickets`, `matchEvents`).

### Event Log, Analytics & Kafka Outbox
- **`MatchEvent`** (`match_events`): `@@unique([matchId, seq])`, audit log of match lifecycle events.
- **`OutboxEvent`** (`outbox_events`): written in the same PostgreSQL transaction as domain mutations (`Ball`, `ChatMessage`). Fields: `eventId` (unique), `topic`, `type`, `aggregateType`, `aggregateId`, `aggregateSequence`, `payload`, `status` (`PENDING` | `PROCESSING` | `PUBLISHED` | `FAILED` | `DEAD`), `retryCount`, `maxRetries`, `availableAt`, `lockedAt`, `lockedBy`.
- **`ProcessedKafkaEvent`** (`processed_kafka_events`): `@@id([consumerName, eventId])` for idempotent Kafka consumers.
- **`MatchAnalytics`** (`match_analytics`): persisted per-match over summaries, batter/bowler stats, and `lastBallSeq`.

---

## Migrations & Seeding

```powershell
cd services/api
npm run db:generate   # Generate Prisma Client (JavaScript)
npm run db:deploy     # Apply all 7 migrations
npm run db:seed       # Seed ADMIN, FAN, live match, historical archive, and demo match
```

For a clean reset in development:

```powershell
npm run db:reset      # Drops/recreates schema, applies migrations, and runs seed
```
