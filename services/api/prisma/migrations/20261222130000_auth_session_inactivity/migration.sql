-- Supports expired/inactive session cleanup sweeps.
CREATE INDEX "auth_sessions_last_used_at_idx" ON "auth_sessions"("last_used_at");
