-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'DISABLED');

-- CreateEnum
CREATE TYPE "MatchStatus" AS ENUM ('SCHEDULED', 'LIVE', 'COMPLETED', 'HISTORICAL', 'REPLAY');

-- CreateEnum
CREATE TYPE "EventSource" AS ENUM ('SIMULATOR', 'SCORER', 'EXTERNAL_PROVIDER', 'HISTORICAL');

-- CreateEnum
CREATE TYPE "MatchFormat" AS ENUM ('T20', 'ODI', 'TEST', 'T10', 'THE_HUNDRED', 'CUSTOM');

-- CreateEnum
CREATE TYPE "TossDecision" AS ENUM ('BAT', 'BOWL');

-- CreateEnum
CREATE TYPE "InningsStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "ExtraType" AS ENUM ('WIDE', 'NO_BALL', 'BYE', 'LEG_BYE', 'PENALTY');

-- CreateEnum
CREATE TYPE "WicketType" AS ENUM ('BOWLED', 'CAUGHT', 'LBW', 'RUN_OUT', 'STUMPED', 'HIT_WICKET', 'CAUGHT_AND_BOWLED', 'RETIRED_HURT', 'OBSTRUCTING_THE_FIELD', 'TIMED_OUT', 'OTHER');

-- CreateEnum
CREATE TYPE "PredictionStatus" AS ENUM ('OPEN', 'LOCKED', 'WON', 'LOST', 'VOID');

-- CreateEnum
CREATE TYPE "ModerationStatus" AS ENUM ('PENDING', 'APPROVED', 'FLAGGED', 'REJECTED');

-- CreateEnum
CREATE TYPE "CommentarySource" AS ENUM ('HUMAN', 'AI', 'EXTERNAL_PROVIDER', 'SIMULATOR');

-- CreateEnum
CREATE TYPE "AiGenerationStatus" AS ENUM ('NOT_REQUESTED', 'PENDING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "MatchEventType" AS ENUM ('MATCH_CREATED', 'MATCH_STARTED', 'TOSS_RECORDED', 'INNINGS_STARTED', 'BALL_RECORDED', 'WICKET_RECORDED', 'SCORE_CORRECTED', 'INNINGS_COMPLETED', 'MATCH_COMPLETED', 'STATUS_CHANGED', 'COMMENTARY_PUBLISHED');

-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'PROCESSING', 'PUBLISHED', 'FAILED', 'DEAD');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('MATCH_STARTED', 'WICKET', 'INNINGS_COMPLETED', 'MATCH_RESULT', 'PREDICTION_RESULT', 'SYSTEM');

-- AlterEnum
BEGIN;
CREATE TYPE "Role_new" AS ENUM ('FAN', 'ADMIN');
ALTER TABLE "public"."users" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "users" ALTER COLUMN "role" TYPE "Role_new" USING (CASE WHEN "role"::text = 'USER' THEN 'FAN' ELSE "role"::text END)::"Role_new";
ALTER TYPE "Role" RENAME TO "Role_old";
ALTER TYPE "Role_new" RENAME TO "Role";
DROP TYPE "public"."Role_old";
ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'FAN';
COMMIT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "last_login_at" TIMESTAMP(3),
ADD COLUMN     "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
ALTER COLUMN "role" SET DEFAULT 'FAN';

-- CreateTable
CREATE TABLE "auth_sessions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "refresh_token_hash" VARCHAR(64) NOT NULL,
    "family_id" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "revoked_reason" VARCHAR(64),
    "replaced_by_session_id" TEXT,
    "user_agent" VARCHAR(512),
    "ip_address" VARCHAR(45),

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teams" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "short_name" VARCHAR(40) NOT NULL,
    "code" VARCHAR(10) NOT NULL,
    "logo_url" VARCHAR(512),
    "home_venue" VARCHAR(160),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "matches" (
    "id" TEXT NOT NULL,
    "slug" VARCHAR(120),
    "external_id" VARCHAR(120),
    "title" VARCHAR(160) NOT NULL,
    "league" VARCHAR(120),
    "stage" VARCHAR(80),
    "format" "MatchFormat" NOT NULL DEFAULT 'T20',
    "status" "MatchStatus" NOT NULL DEFAULT 'SCHEDULED',
    "source" "EventSource" NOT NULL DEFAULT 'SIMULATOR',
    "venue" VARCHAR(160),
    "start_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "overs_per_innings" INTEGER NOT NULL DEFAULT 20,
    "home_team_id" TEXT NOT NULL,
    "away_team_id" TEXT NOT NULL,
    "toss_winner_team_id" TEXT,
    "toss_decision" "TossDecision",
    "toss_text" VARCHAR(240),
    "current_innings_number" INTEGER,
    "winner_team_id" TEXT,
    "result_summary" VARCHAR(240),
    "revision" INTEGER NOT NULL DEFAULT 0,
    "last_ball_seq" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "innings" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "batting_team_id" TEXT NOT NULL,
    "bowling_team_id" TEXT NOT NULL,
    "innings_number" INTEGER NOT NULL,
    "label" VARCHAR(40),
    "status" "InningsStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "runs" INTEGER NOT NULL DEFAULT 0,
    "wickets" INTEGER NOT NULL DEFAULT 0,
    "legal_balls" INTEGER NOT NULL DEFAULT 0,
    "extras_total" INTEGER NOT NULL DEFAULT 0,
    "extras_byes" INTEGER NOT NULL DEFAULT 0,
    "extras_leg_byes" INTEGER NOT NULL DEFAULT 0,
    "extras_wides" INTEGER NOT NULL DEFAULT 0,
    "extras_no_balls" INTEGER NOT NULL DEFAULT 0,
    "extras_penalty" INTEGER NOT NULL DEFAULT 0,
    "target" INTEGER,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "last_ball_seq" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "innings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "balls" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "innings_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "over_number" INTEGER NOT NULL,
    "ball_number" INTEGER NOT NULL,
    "batter_name" VARCHAR(80) NOT NULL,
    "bowler_name" VARCHAR(80) NOT NULL,
    "non_striker_name" VARCHAR(80),
    "runs_off_bat" INTEGER NOT NULL DEFAULT 0,
    "extras" INTEGER NOT NULL DEFAULT 0,
    "extra_type" "ExtraType",
    "total_runs" INTEGER NOT NULL,
    "is_wicket" BOOLEAN NOT NULL DEFAULT false,
    "legal_delivery" BOOLEAN NOT NULL DEFAULT true,
    "source" "EventSource" NOT NULL DEFAULT 'SIMULATOR',
    "event_id" VARCHAR(128),
    "delivered_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "balls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wickets" (
    "id" TEXT NOT NULL,
    "ball_id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "innings_id" TEXT NOT NULL,
    "batter_name" VARCHAR(80) NOT NULL,
    "bowler_name" VARCHAR(80) NOT NULL,
    "dismissal_type" "WicketType" NOT NULL,
    "fielder_name" VARCHAR(80),
    "dismissed_batter_runs" INTEGER,
    "dismissed_batter_balls" INTEGER,
    "description" VARCHAR(240),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "score_snapshots" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "innings_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "last_ball_seq" INTEGER NOT NULL,
    "last_ball_id" TEXT,
    "runs" INTEGER NOT NULL,
    "wickets" INTEGER NOT NULL,
    "legal_balls" INTEGER NOT NULL,
    "extras_total" INTEGER NOT NULL,
    "extras_byes" INTEGER NOT NULL DEFAULT 0,
    "extras_leg_byes" INTEGER NOT NULL DEFAULT 0,
    "extras_wides" INTEGER NOT NULL DEFAULT 0,
    "extras_no_balls" INTEGER NOT NULL DEFAULT 0,
    "extras_penalty" INTEGER NOT NULL DEFAULT 0,
    "run_rate" DECIMAL(6,2) NOT NULL,
    "target" INTEGER,
    "required_run_rate" DECIMAL(6,2),
    "state" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "score_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commentary" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "innings_id" TEXT NOT NULL,
    "source_ball_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "over_number" INTEGER NOT NULL,
    "ball_number" INTEGER NOT NULL,
    "text" VARCHAR(1000) NOT NULL,
    "source" "CommentarySource" NOT NULL DEFAULT 'SIMULATOR',
    "ai_status" "AiGenerationStatus" NOT NULL DEFAULT 'NOT_REQUESTED',
    "ai_model" VARCHAR(80),
    "generated_at" TIMESTAMP(3),
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commentary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "predictions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "innings_id" TEXT NOT NULL,
    "over_number" INTEGER NOT NULL,
    "question" VARCHAR(240) NOT NULL,
    "option_id" VARCHAR(64) NOT NULL,
    "option_label" VARCHAR(120),
    "status" "PredictionStatus" NOT NULL DEFAULT 'OPEN',
    "points_awarded" INTEGER,
    "settled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "predictions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_messages" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "body" VARCHAR(240) NOT NULL,
    "moderation_status" "ModerationStatus" NOT NULL DEFAULT 'PENDING',
    "moderation_reason" VARCHAR(240),
    "moderated_at" TIMESTAMP(3),
    "moderated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "match_id" TEXT,
    "type" "NotificationType" NOT NULL DEFAULT 'SYSTEM',
    "title" VARCHAR(160) NOT NULL,
    "body" VARCHAR(500) NOT NULL,
    "data" JSONB,
    "read_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_events" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "innings_id" TEXT,
    "ball_id" TEXT,
    "actor_user_id" TEXT,
    "seq" INTEGER NOT NULL,
    "type" "MatchEventType" NOT NULL,
    "source" "EventSource" NOT NULL DEFAULT 'SIMULATOR',
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "topic" VARCHAR(100) NOT NULL,
    "type" VARCHAR(100) NOT NULL,
    "aggregate_type" VARCHAR(60) NOT NULL,
    "aggregate_id" VARCHAR(64) NOT NULL,
    "payload" JSONB NOT NULL,
    "headers" JSONB,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "max_retries" INTEGER NOT NULL DEFAULT 10,
    "last_error" TEXT,
    "available_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_at" TIMESTAMP(3),
    "locked_by" VARCHAR(120),
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_refresh_token_hash_key" ON "auth_sessions"("refresh_token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_replaced_by_session_id_key" ON "auth_sessions"("replaced_by_session_id");

-- CreateIndex
CREATE INDEX "auth_sessions_user_id_idx" ON "auth_sessions"("user_id");

-- CreateIndex
CREATE INDEX "auth_sessions_family_id_idx" ON "auth_sessions"("family_id");

-- CreateIndex
CREATE INDEX "auth_sessions_user_id_revoked_at_idx" ON "auth_sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "auth_sessions_family_id_revoked_at_idx" ON "auth_sessions"("family_id", "revoked_at");

-- CreateIndex
CREATE INDEX "auth_sessions_expires_at_idx" ON "auth_sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "teams_name_key" ON "teams"("name");

-- CreateIndex
CREATE UNIQUE INDEX "teams_code_key" ON "teams"("code");

-- CreateIndex
CREATE INDEX "teams_name_idx" ON "teams"("name");

-- CreateIndex
CREATE UNIQUE INDEX "matches_slug_key" ON "matches"("slug");

-- CreateIndex
CREATE INDEX "matches_status_start_at_idx" ON "matches"("status", "start_at");

-- CreateIndex
CREATE INDEX "matches_start_at_idx" ON "matches"("start_at");

-- CreateIndex
CREATE INDEX "matches_home_team_id_idx" ON "matches"("home_team_id");

-- CreateIndex
CREATE INDEX "matches_away_team_id_idx" ON "matches"("away_team_id");

-- CreateIndex
CREATE UNIQUE INDEX "matches_source_external_id_key" ON "matches"("source", "external_id");

-- CreateIndex
CREATE INDEX "innings_match_id_idx" ON "innings"("match_id");

-- CreateIndex
CREATE INDEX "innings_batting_team_id_idx" ON "innings"("batting_team_id");

-- CreateIndex
CREATE INDEX "innings_bowling_team_id_idx" ON "innings"("bowling_team_id");

-- CreateIndex
CREATE UNIQUE INDEX "innings_match_id_innings_number_key" ON "innings"("match_id", "innings_number");

-- CreateIndex
CREATE UNIQUE INDEX "balls_event_id_key" ON "balls"("event_id");

-- CreateIndex
CREATE INDEX "balls_innings_id_seq_idx" ON "balls"("innings_id", "seq");

-- CreateIndex
CREATE INDEX "balls_match_id_delivered_at_idx" ON "balls"("match_id", "delivered_at");

-- CreateIndex
CREATE INDEX "balls_innings_id_over_number_idx" ON "balls"("innings_id", "over_number");

-- CreateIndex
CREATE UNIQUE INDEX "balls_match_id_seq_key" ON "balls"("match_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "wickets_ball_id_key" ON "wickets"("ball_id");

-- CreateIndex
CREATE INDEX "wickets_match_id_idx" ON "wickets"("match_id");

-- CreateIndex
CREATE INDEX "wickets_innings_id_idx" ON "wickets"("innings_id");

-- CreateIndex
CREATE INDEX "score_snapshots_match_id_created_at_idx" ON "score_snapshots"("match_id", "created_at");

-- CreateIndex
CREATE INDEX "score_snapshots_innings_id_last_ball_seq_idx" ON "score_snapshots"("innings_id", "last_ball_seq");

-- CreateIndex
CREATE UNIQUE INDEX "score_snapshots_innings_id_revision_key" ON "score_snapshots"("innings_id", "revision");

-- CreateIndex
CREATE INDEX "commentary_match_id_created_at_idx" ON "commentary"("match_id", "created_at");

-- CreateIndex
CREATE INDEX "commentary_source_ball_id_idx" ON "commentary"("source_ball_id");

-- CreateIndex
CREATE INDEX "commentary_ai_status_idx" ON "commentary"("ai_status");

-- CreateIndex
CREATE UNIQUE INDEX "commentary_match_id_seq_key" ON "commentary"("match_id", "seq");

-- CreateIndex
CREATE INDEX "predictions_match_id_innings_id_over_number_idx" ON "predictions"("match_id", "innings_id", "over_number");

-- CreateIndex
CREATE INDEX "predictions_user_id_match_id_idx" ON "predictions"("user_id", "match_id");

-- CreateIndex
CREATE UNIQUE INDEX "predictions_user_id_innings_id_over_number_key" ON "predictions"("user_id", "innings_id", "over_number");

-- CreateIndex
CREATE INDEX "chat_messages_match_id_created_at_idx" ON "chat_messages"("match_id", "created_at");

-- CreateIndex
CREATE INDEX "chat_messages_match_id_moderation_status_idx" ON "chat_messages"("match_id", "moderation_status");

-- CreateIndex
CREATE INDEX "chat_messages_user_id_created_at_idx" ON "chat_messages"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "notifications_user_id_read_at_created_at_idx" ON "notifications"("user_id", "read_at", "created_at");

-- CreateIndex
CREATE INDEX "notifications_match_id_idx" ON "notifications"("match_id");

-- CreateIndex
CREATE INDEX "notifications_expires_at_idx" ON "notifications"("expires_at");

-- CreateIndex
CREATE INDEX "match_events_match_id_created_at_idx" ON "match_events"("match_id", "created_at");

-- CreateIndex
CREATE INDEX "match_events_type_idx" ON "match_events"("type");

-- CreateIndex
CREATE UNIQUE INDEX "match_events_match_id_seq_key" ON "match_events"("match_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_events_event_id_key" ON "outbox_events"("event_id");

-- CreateIndex
CREATE INDEX "outbox_events_status_available_at_idx" ON "outbox_events"("status", "available_at");

-- CreateIndex
CREATE INDEX "outbox_events_aggregate_type_aggregate_id_idx" ON "outbox_events"("aggregate_type", "aggregate_id");

-- CreateIndex
CREATE INDEX "outbox_events_topic_created_at_idx" ON "outbox_events"("topic", "created_at");

-- CreateIndex
CREATE INDEX "outbox_events_status_locked_at_idx" ON "outbox_events"("status", "locked_at");

-- CreateIndex
CREATE INDEX "users_role_idx" ON "users"("role");

-- CreateIndex
CREATE INDEX "users_status_idx" ON "users"("status");

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_replaced_by_session_id_fkey" FOREIGN KEY ("replaced_by_session_id") REFERENCES "auth_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_home_team_id_fkey" FOREIGN KEY ("home_team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_away_team_id_fkey" FOREIGN KEY ("away_team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_toss_winner_team_id_fkey" FOREIGN KEY ("toss_winner_team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_winner_team_id_fkey" FOREIGN KEY ("winner_team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "innings" ADD CONSTRAINT "innings_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "innings" ADD CONSTRAINT "innings_batting_team_id_fkey" FOREIGN KEY ("batting_team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "innings" ADD CONSTRAINT "innings_bowling_team_id_fkey" FOREIGN KEY ("bowling_team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "balls" ADD CONSTRAINT "balls_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "balls" ADD CONSTRAINT "balls_innings_id_fkey" FOREIGN KEY ("innings_id") REFERENCES "innings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wickets" ADD CONSTRAINT "wickets_ball_id_fkey" FOREIGN KEY ("ball_id") REFERENCES "balls"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wickets" ADD CONSTRAINT "wickets_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wickets" ADD CONSTRAINT "wickets_innings_id_fkey" FOREIGN KEY ("innings_id") REFERENCES "innings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "score_snapshots" ADD CONSTRAINT "score_snapshots_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "score_snapshots" ADD CONSTRAINT "score_snapshots_innings_id_fkey" FOREIGN KEY ("innings_id") REFERENCES "innings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "score_snapshots" ADD CONSTRAINT "score_snapshots_last_ball_id_fkey" FOREIGN KEY ("last_ball_id") REFERENCES "balls"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commentary" ADD CONSTRAINT "commentary_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commentary" ADD CONSTRAINT "commentary_innings_id_fkey" FOREIGN KEY ("innings_id") REFERENCES "innings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commentary" ADD CONSTRAINT "commentary_source_ball_id_fkey" FOREIGN KEY ("source_ball_id") REFERENCES "balls"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_innings_id_fkey" FOREIGN KEY ("innings_id") REFERENCES "innings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_moderated_by_id_fkey" FOREIGN KEY ("moderated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_events" ADD CONSTRAINT "match_events_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_events" ADD CONSTRAINT "match_events_innings_id_fkey" FOREIGN KEY ("innings_id") REFERENCES "innings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_events" ADD CONSTRAINT "match_events_ball_id_fkey" FOREIGN KEY ("ball_id") REFERENCES "balls"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_events" ADD CONSTRAINT "match_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Domain integrity checks (not expressible in the Prisma schema)

-- Matches: distinct teams, valid overs, and strict separation of historical
-- archives from live/simulator records.
ALTER TABLE "matches"
  ADD CONSTRAINT "matches_distinct_teams_check" CHECK ("home_team_id" <> "away_team_id");
ALTER TABLE "matches"
  ADD CONSTRAINT "matches_overs_per_innings_check" CHECK ("overs_per_innings" > 0);
ALTER TABLE "matches"
  ADD CONSTRAINT "matches_historical_status_source_check" CHECK (("status" <> 'HISTORICAL') OR ("source" = 'HISTORICAL'));
ALTER TABLE "matches"
  ADD CONSTRAINT "matches_historical_source_not_live_check" CHECK (("source" <> 'HISTORICAL') OR ("status" <> 'LIVE'));

-- Innings: non-negative, consistent totals.
ALTER TABLE "innings"
  ADD CONSTRAINT "innings_score_range_check" CHECK ("runs" >= 0 AND "legal_balls" >= 0 AND "wickets" >= 0 AND "wickets" <= 10);
ALTER TABLE "innings"
  ADD CONSTRAINT "innings_extras_check" CHECK (
    "extras_total" >= 0
    AND "extras_byes" >= 0
    AND "extras_leg_byes" >= 0
    AND "extras_wides" >= 0
    AND "extras_no_balls" >= 0
    AND "extras_penalty" >= 0
    AND "extras_total" = "extras_byes" + "extras_leg_byes" + "extras_wides" + "extras_no_balls" + "extras_penalty"
  );

-- Balls: consistent arithmetic and delivery classification.
ALTER TABLE "balls"
  ADD CONSTRAINT "balls_sequence_check" CHECK ("seq" > 0 AND "over_number" >= 0 AND "ball_number" BETWEEN 1 AND 6);
ALTER TABLE "balls"
  ADD CONSTRAINT "balls_totals_check" CHECK ("runs_off_bat" >= 0 AND "extras" >= 0 AND "total_runs" = "runs_off_bat" + "extras");
ALTER TABLE "balls"
  ADD CONSTRAINT "balls_extra_type_check" CHECK (("extras" = 0) = ("extra_type" IS NULL));
ALTER TABLE "balls"
  ADD CONSTRAINT "balls_legal_delivery_check" CHECK (("legal_delivery" = FALSE) = COALESCE("extra_type" IN ('WIDE', 'NO_BALL'), FALSE));

-- Wickets: non-negative batting figures where recorded.
ALTER TABLE "wickets"
  ADD CONSTRAINT "wickets_ranges_check" CHECK (
    ("dismissed_batter_runs" IS NULL OR "dismissed_batter_runs" >= 0)
    AND ("dismissed_batter_balls" IS NULL OR "dismissed_batter_balls" >= 0)
  );

-- Score snapshots: reconstruction checkpoints must be internally consistent.
ALTER TABLE "score_snapshots"
  ADD CONSTRAINT "score_snapshots_consistency_check" CHECK (
    "revision" > 0
    AND "last_ball_seq" >= 0
    AND "runs" >= 0
    AND "wickets" >= 0
    AND "wickets" <= 10
    AND "legal_balls" >= 0
    AND "run_rate" >= 0
    AND ("required_run_rate" IS NULL OR "required_run_rate" >= 0)
  );
ALTER TABLE "score_snapshots"
  ADD CONSTRAINT "score_snapshots_extras_check" CHECK (
    "extras_total" >= 0
    AND "extras_total" = "extras_byes" + "extras_leg_byes" + "extras_wides" + "extras_no_balls" + "extras_penalty"
  );

-- Commentary: AI-sourced rows must carry a real generation status.
ALTER TABLE "commentary"
  ADD CONSTRAINT "commentary_sequence_check" CHECK ("seq" > 0 AND "over_number" >= 0 AND "ball_number" BETWEEN 1 AND 6);
ALTER TABLE "commentary"
  ADD CONSTRAINT "commentary_ai_status_check" CHECK ("source" <> 'AI' OR "ai_status" IN ('PENDING', 'COMPLETED', 'FAILED'));

-- Predictions and events: bounded values.
ALTER TABLE "predictions"
  ADD CONSTRAINT "predictions_values_check" CHECK ("over_number" >= 0 AND ("points_awarded" IS NULL OR "points_awarded" >= 0));
ALTER TABLE "match_events"
  ADD CONSTRAINT "match_events_seq_check" CHECK ("seq" > 0);
ALTER TABLE "outbox_events"
  ADD CONSTRAINT "outbox_events_retry_check" CHECK ("retry_count" >= 0 AND "max_retries" >= 0);
