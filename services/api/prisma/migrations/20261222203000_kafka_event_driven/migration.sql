ALTER TABLE "outbox_events"
ADD COLUMN "aggregate_sequence" INTEGER;

WITH "sequenced_outbox" AS (
    SELECT
        "id",
        ROW_NUMBER() OVER (
            PARTITION BY "aggregate_type", "aggregate_id"
            ORDER BY "created_at", "id"
        )::INTEGER AS "sequence"
    FROM "outbox_events"
)
UPDATE "outbox_events" AS "event"
SET "aggregate_sequence" = "sequenced_outbox"."sequence"
FROM "sequenced_outbox"
WHERE "event"."id" = "sequenced_outbox"."id";

ALTER TABLE "matches"
ADD COLUMN "last_event_seq" INTEGER NOT NULL DEFAULT 0;

UPDATE "matches" AS "match"
SET "last_event_seq" = GREATEST(
    COALESCE((SELECT MAX("seq") FROM "match_events" WHERE "match_id" = "match"."id"), 0),
    COALESCE((SELECT MAX("aggregate_sequence") FROM "outbox_events"
              WHERE "aggregate_type" = 'match' AND "aggregate_id" = "match"."id"), 0)
);

CREATE INDEX "outbox_events_aggregate_sequence_idx"
ON "outbox_events"("aggregate_type", "aggregate_id", "aggregate_sequence");

CREATE TABLE "processed_kafka_events" (
    "consumer_name" VARCHAR(80) NOT NULL,
    "event_id" VARCHAR(128) NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_kafka_events_pkey" PRIMARY KEY ("consumer_name", "event_id")
);

CREATE INDEX "processed_kafka_events_processed_at_idx"
ON "processed_kafka_events"("processed_at");

CREATE TABLE "match_analytics" (
    "match_id" VARCHAR(64) NOT NULL,
    "last_ball_seq" INTEGER NOT NULL DEFAULT 0,
    "data" JSONB NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "match_analytics_pkey" PRIMARY KEY ("match_id")
);

CREATE INDEX "match_analytics_last_ball_seq_idx"
ON "match_analytics"("last_ball_seq");

ALTER TABLE "match_analytics"
ADD CONSTRAINT "match_analytics_match_id_fkey"
FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
