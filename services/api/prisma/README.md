# Krikbuzz Live — Database Schema

PostgreSQL + Prisma 6 (`prisma-client-js` → plain JavaScript, ES modules). The schema lives in [`schema.prisma`](./schema.prisma) and covers identity, cricket scoring, fan engagement and reliable event publication.

## Models at a glance

| Domain | Models |
| --- | --- |
| Identity & sessions | `User`, `AuthSession` |
| Matches & scoring | `Team`, `Match`, `Innings`, `Ball`, `Wicket`, `ScoreSnapshot`, `Commentary` |
| Fan engagement | `Prediction`, `ChatMessage`, `Notification` |
| Eventing | `MatchEvent`, `OutboxEvent` |

Enums: `Role (FAN, ADMIN)`, `AccountStatus`, `MatchStatus`, `EventSource`, `MatchFormat`, `TossDecision`, `InningsStatus`, `ExtraType`, `WicketType`, `PredictionStatus`, `ModerationStatus`, `CommentarySource`, `AiGenerationStatus`, `MatchEventType`, `OutboxStatus`, `NotificationType`.

## Authentication & sessions

- **`User`** — unique `email`, `name`, `passwordHash` (Argon2id, written by `src/utils/password.js`), `role` (`FAN` default, `ADMIN`), `status` (`ACTIVE`, `SUSPENDED`, `DISABLED`), `lastLoginAt`, `createdAt`, `updatedAt`.
- **`AuthSession`** — the single source of truth for refresh-token sessions. There is no second session store.
  - `refreshTokenHash` (unique, `VARCHAR(64)`) stores the SHA-256 hex digest from `hashOpaqueToken()`. Plaintext refresh tokens are never persisted.
  - `familyId` groups a rotation chain. `replacedBySessionId` (unique self-relation) links a rotated session to its replacement and `replacesSession` gives the reverse link.
  - `expiresAt`, `createdAt`, `lastUsedAt`, `revokedAt`, `revokedReason`, optional `userAgent` / `ipAddress`.
  - Indexes on `userId`, `familyId`, `(userId, revokedAt)`, `(familyId, revokedAt)` and `expiresAt`.
  - Multiple active sessions per user fall out of the design (no unique constraint on `userId`).
  - The existing access-token service already supports a `sid` claim (`src/config/tokens.js`), so `AuthSession.id` is the `sid`.
  - Rotation flow: create a replacement row in the same family → set the old row's `revokedAt`, `revokedReason = 'rotated'`, and `replacedBySessionId`. Presenting an already-revoked row is token reuse: revoke the whole `familyId` and reject the request. Logout/revoke-all sets `revokedAt` on active rows. Expired rows can be purged by `expiresAt`.

## Cricket relations

```
User 1 ─── * AuthSession                       (cascade delete)
Team 1 ─── * Match (home / away / toss winner / winner)   (restrict for home & away, set null for toss/winner)
Match 1 ── * Innings (unique: matchId + inningsNumber)    (cascade)
Innings 1 ─ * Ball      (matchId + seq is unique across the whole match)
Ball 1 ─── 0..1 Wicket   (unique ballId)
Ball 1 ─── * Commentary  (required sourceBallId)
Innings 1 ─ * ScoreSnapshot (unique: inningsId + revision, lastBallSeq checkpoint)
Innings 1 ─ * Prediction   (unique: userId + inningsId + overNumber)
Match 1 ── * ChatMessage / Notification / MatchEvent / Prediction
MatchEvent + OutboxEvent written in the same transaction as the ball
```

### Match states and historical separation

- `Match.status`: `SCHEDULED`, `LIVE`, `COMPLETED`, `HISTORICAL`, `REPLAY`.
- `Match.source` / `Ball.source` / `MatchEvent.source`: `SIMULATOR`, `SCORER`, `EXTERNAL_PROVIDER`, `HISTORICAL`.
- Historical archives are distinguishable at the row level. The migration enforces:
  - `status = 'HISTORICAL'` requires `source = 'HISTORICAL'`.
  - `source = 'HISTORICAL'` can never have `status = 'LIVE'`.
  - `RecordBall` rejects writes to historical matches (`HISTORICAL_MATCH_READ_ONLY`).
- `Ball.eventId` (nullable, unique) is an optional ingestion idempotency key for provider/simulator events.

### Ball & score reconstruction

- `Ball.seq` is a per-match, gapless delivery sequence; `@@unique([matchId, seq])` makes replay/ingestion idempotent and ordered. `overNumber` is 0-based, `ballNumber` is 1–6; wides/no-balls repeat the upcoming legal-ball slot and have `legalDelivery = false`.
- `Ball` stores `batterName`, `bowlerName`, `nonStrikerName`, `runsOffBat`, `extras`, `extraType`, `totalRuns`, `isWicket`, `legalDelivery`, `source`, `deliveredAt`.
- `Wicket` is one-to-one with `Ball` and carries `dismissalType`, `fielderName`, dismissed batter runs/balls and description.
- `ScoreSnapshot` is an immutable checkpoint: `revision` per innings, `lastBallSeq` + `lastBallId`, full totals and extras breakdown, `runRate`, `target`, `requiredRunRate`, optional `state` JSON. The latest revision always equals the innings aggregate, which the verification script proves by re-aggregating all balls.
- `Commentary` always points at `sourceBallId` (`ON DELETE CASCADE`) and stores `source`, `aiStatus` (`NOT_REQUESTED`, `PENDING`, `COMPLETED`, `FAILED`), `aiModel`, `generatedAt`, `publishedAt`.
- `Prediction` stores the prompt (`question`, `optionId`, `optionLabel`), `status`, `pointsAwarded`, and enforces one row per `(userId, inningsId, overNumber)`.
- `ChatMessage` stores `body` (240 chars) and `moderationStatus` (`PENDING`, `APPROVED`, `FLAGGED`, `REJECTED`) with moderator/reason/timestamps.
- `Notification` stores type, title, body, JSON data, read state and optional expiry.
- `MatchEvent` is the per-match event log (`seq` unique per match, typed payload JSON, actor, optional ball/innings links).
- `OutboxEvent` has a unique `eventId` (UUID default), `topic`, `type`, `aggregateType`, `aggregateId`, JSON `payload`/`headers`, `status` (`PENDING`, `PROCESSING`, `PUBLISHED`, `FAILED`, `DEAD`), `retryCount`, `maxRetries`, `lastError`, `availableAt`, `lockedAt`, `lockedBy`, `publishedAt`, `createdAt`, `updatedAt`, plus indexes for `(status, availableAt)` and `(status, lockedAt)` for safe polling/locking.

### Check constraints added in SQL

Prisma does not model `CHECK` constraints, so `20261222120000_cricket_domain/migration.sql` appends:

- `matches`: distinct home/away teams, positive overs, historical status/source rules.
- `innings`: non-negative runs/balls/wickets (≤10), extras sum equals breakdown.
- `balls`: `seq > 0`, `over_number ≥ 0`, `ball_number` 1–6, `total_runs = runs_off_bat + extras`, extras and `extra_type` must agree, only wides/no-balls are illegal deliveries.
- `wickets`: non-negative batting figures when present.
- `score_snapshots`: valid ranges and consistent extras breakdown.
- `commentary`: sequence bounds; AI-sourced commentary must have a real generation status.
- `predictions`, `match_events`, `outbox_events`: non-negative/bounded values.

## Deletion behavior

| Relation | Rule |
| --- | --- |
| `AuthSession.user`, `Prediction.user`, `ChatMessage.user`, `Notification.user` | `CASCADE` — user-owned data disappears with the account |
| `ChatMessage.moderatedBy`, `MatchEvent.actorUser` | `SET NULL` — audit trail survives moderator/actor removal |
| `Match.homeTeam` / `Match.awayTeam`, `Innings.battingTeam` / `bowlingTeam` | `RESTRICT` — teams with fixtures cannot be deleted |
| `Match.tossWinnerTeam` / `winnerTeam` | `SET NULL` |
| `Innings.match`, `Ball.match` / `innings`, `Wicket.*`, `ScoreSnapshot.*`, `Commentary.*`, `Prediction.*`, `ChatMessage.match`, `MatchEvent.match` | `CASCADE` — deleting a match removes its graph |
| `ScoreSnapshot.lastBall`, `MatchEvent.innings` / `ball`, `Notification.match` | `SET NULL` where the row should outlive the child |
| `AuthSession.replacedBySession` | `SET NULL` |

## Transactions

`src/services/scoring.service.js` exports `recordBall(input)`:

1. Locks the `matches` row with `SELECT … FOR UPDATE` to serialize writers per match.
2. Derives `seq = lastBallSeq + 1`, over/ball numbers from `innings.legalBalls`, and delivery legality.
3. If `eventId` was already recorded, returns the original ball (idempotent).
4. In one `prisma.$transaction`: inserts `Ball` (+ `Wicket`), updates `Innings` and `Match` aggregates/revisions, inserts `ScoreSnapshot`, `MatchEvent`, `OutboxEvent`, and optional `Commentary`.
5. Rejects non-`LIVE` matches and historical archives. Open innings are required.

Use the same pattern for score corrections (update/insert correction, recompute snapshot, add `SCORE_CORRECTED` match event + outbox event in one transaction).

## Commands

Run from `services/api`:

```bash
npm install                 # also runs prisma generate (postinstall)

# Development: create a new migration from schema changes
npx prisma migrate dev --name describe_change

# Apply committed migrations (CI / production / fresh database)
npm run db:deploy           # prisma migrate deploy
npm run db:status           # prisma migrate status
npm run db:generate         # prisma generate

# Seed admin + demo match + historical archive (idempotent)
npm run db:seed             # node prisma/seed.js (also `npx prisma db seed`)

# Run the 20-check schema verification, then restore pristine demo seed
npm run db:verify

# Destructive helpers
npm run db:reset            # prisma migrate reset (drops data)
npm run db:studio           # Prisma Studio
```

> Keep Prisma pinned to 6.x: `prisma-client-js` emits plain JavaScript. Prisma 7's `prisma-client` generator emits TypeScript only.

### Seed data

- Admin: `admin@krikbuzz.live` / `KrikbuzzAdmin2026!` (override with `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`).
- Fan: `fan@krikbuzz.live` / `KrikbuzzFan2026!` (override with `SEED_FAN_EMAIL`, `SEED_FAN_PASSWORD`).
- Teams: Mumbai Meteors, Delhi Dynamos, Bengaluru Blaze, Chennai Chargers.
- **Live simulator match** `match_demo_live_pnl_045`: Meteors vs Dynamos, `LIVE` / `SIMULATOR`, 234 deterministic deliveries (6 wickets in 20 overs for 196; chase 154/3 in 17.2), full ball-by-ball `Wicket`, `Commentary` (with `NOT_REQUESTED` / `COMPLETED` / `PENDING` AI statuses), 234 `ScoreSnapshot` checkpoints, `Prediction`, moderated `ChatMessage`s, `Notification`s, `MatchEvent`s and `OutboxEvent`s.
- **Historical archive** `match_demo_historical_2025_final`: Blaze vs Chargers, `HISTORICAL` / `HISTORICAL`, completed scorecards and final snapshots only.
- Re-running the seed deletes/recreates deterministic demo rows, so it is safe to repeat.

## API contract mapping

| API surface | Schema source |
| --- | --- |
| Register / login / me | `User` (+ `publicUserSelect` projection never selects `passwordHash`) |
| Access token `sid` | `AuthSession.id` |
| Login creates refresh session | `AuthSession` row with `refreshTokenHash = sha256(token)`, new `familyId`, `expiresAt`, `lastUsedAt`, `userAgent`, `ipAddress` |
| Refresh rotation | Lookup by unique `refreshTokenHash`; if revoked/expired reject (reuse → revoke family); otherwise create replacement in same `familyId`, revoke old with `replacedBySessionId` |
| Logout / revoke all | Set `revokedAt` on the session (or all active rows for `userId`) |
| `GET /matches/:id/centre` → `match` | `Match` with `homeTeam`, `awayTeam`, `status`, `format`, `league`, `stage`, `venue`, `startAt`, `tossText`, `resultSummary`, `revision` (`updatedAt` from `Match.updatedAt`) |
| → `scorecard` / innings totals | `Innings` (+ latest `ScoreSnapshot` per innings; overs derived from `legalBalls`) |
| → `commentary[]` | `Commentary` joined to `sourceBall` for `overNumber`, `ballNumber`, `totalRuns`, `isWicket`, `extraType`, batter/bowler |
| → `prediction` | `Prediction` for `(matchId, current innings, current over)`; votes via `groupBy(['optionId'])`; `userVote` from `userId` |
| → `chat[]` | `ChatMessage` where `matchId`, `moderationStatus = APPROVED`, `deletedAt IS NULL`, joined to `User` for author |
| → `leaderboard[]` | `Prediction.groupBy(['userId'], _sum: { pointsAwarded })` joined to `User`; rank/handle/initials derived |
| `POST /matches/:id/chat` | `ChatMessage` insert with `moderationStatus` (default `PENDING`, or `APPROVED` after moderation) |
| `POST /matches/:id/predictions` | `Prediction` insert — unique `(userId, inningsId, overNumber)` returns `409` on duplicate; lock by `status = OPEN` |
| `POST /matches/:id/ask` | Not persisted by the current schema (no required model); use `Commentary` for persisted ball text |
| WebSocket `match.event` / relay | `MatchEvent` is the durable log; `OutboxEvent` (`topic = 'match-events'`, `aggregateId = matchId`, payload JSON) is drained to the Redis stream → realtime channel as `{ key: matchId, type: 'match.event', data: payload }` |
| Ball replay / audit | `Ball` ordered by `seq` with unique `(matchId, seq)`; resume from `ScoreSnapshot.lastBallSeq`; historical matches isolated by `source = HISTORICAL` |

## Validation performed

- `npx prisma validate` and `npx prisma format` pass.
- Fresh database: `prisma migrate deploy` applies both migrations, `db:seed` succeeds twice (idempotent), `db:verify` reports **20 checks passed**.
- Upgrade path: a legacy `Role = USER` row is converted to `FAN` by the migration's `USING CASE` conversion.
- `npm test` (existing API unit tests) passes 9/9.
