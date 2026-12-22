-- CreateTable
CREATE TABLE "over_scores" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "innings_id" TEXT NOT NULL,
    "over_number" INTEGER NOT NULL,
    "total_runs" INTEGER NOT NULL,
    "bucket" VARCHAR(10) NOT NULL,
    "scored_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "over_scores_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "over_scores_innings_id_over_number_key" ON "over_scores"("innings_id", "over_number");

-- CreateIndex
CREATE INDEX "over_scores_match_id_idx" ON "over_scores"("match_id");

-- AddForeignKey
ALTER TABLE "over_scores" ADD CONSTRAINT "over_scores_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "over_scores" ADD CONSTRAINT "over_scores_innings_id_fkey" FOREIGN KEY ("innings_id") REFERENCES "innings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
