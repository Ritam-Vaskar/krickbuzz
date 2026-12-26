CREATE TABLE "friend_rooms" (
    "id" TEXT NOT NULL,
    "match_id" TEXT NOT NULL,
    "creator_id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "code" VARCHAR(16) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "friend_rooms_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "friend_room_members" (
    "id" TEXT NOT NULL,
    "room_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "friend_room_members_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "friend_messages" (
    "id" TEXT NOT NULL,
    "room_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "ciphertext" VARCHAR(4096) NOT NULL,
    "iv" VARCHAR(64) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "friend_messages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "friend_rooms_code_key" ON "friend_rooms"("code");
CREATE INDEX "friend_rooms_match_id_created_at_idx" ON "friend_rooms"("match_id", "created_at");
CREATE INDEX "friend_rooms_creator_id_idx" ON "friend_rooms"("creator_id");

CREATE UNIQUE INDEX "friend_room_members_room_id_user_id_key" ON "friend_room_members"("room_id", "user_id");
CREATE INDEX "friend_room_members_user_id_idx" ON "friend_room_members"("user_id");

CREATE INDEX "friend_messages_room_id_created_at_idx" ON "friend_messages"("room_id", "created_at");
CREATE INDEX "friend_messages_user_id_idx" ON "friend_messages"("user_id");

ALTER TABLE "friend_rooms" ADD CONSTRAINT "friend_rooms_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "friend_rooms" ADD CONSTRAINT "friend_rooms_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "friend_room_members" ADD CONSTRAINT "friend_room_members_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "friend_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "friend_room_members" ADD CONSTRAINT "friend_room_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "friend_messages" ADD CONSTRAINT "friend_messages_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "friend_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "friend_messages" ADD CONSTRAINT "friend_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
