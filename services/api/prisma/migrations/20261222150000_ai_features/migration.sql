CREATE TABLE "innings_summaries" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "innings_id" TEXT NOT NULL,
    "text" VARCHAR(1500) NOT NULL,
    "highlights" JSONB NOT NULL,
    "source" "CommentarySource" NOT NULL DEFAULT 'AI',
    "ai_status" "AiGenerationStatus" NOT NULL DEFAULT 'PENDING',
    "ai_model" VARCHAR(80),
    "prompt_version" VARCHAR(40) NOT NULL DEFAULT '1',
    "fallback_used" BOOLEAN NOT NULL DEFAULT false,
    "generated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "innings_summaries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "innings_summaries_innings_id_key" ON "innings_summaries"("innings_id");
CREATE INDEX "innings_summaries_match_id_idx" ON "innings_summaries"("match_id");
CREATE INDEX "innings_summaries_ai_status_idx" ON "innings_summaries"("ai_status");

ALTER TABLE "innings_summaries"
ADD CONSTRAINT "innings_summaries_match_id_fkey"
FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "innings_summaries"
ADD CONSTRAINT "innings_summaries_innings_id_fkey"
FOREIGN KEY ("innings_id") REFERENCES "innings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
