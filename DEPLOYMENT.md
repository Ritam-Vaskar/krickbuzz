# Krikbuzz Live — Deployment Guide

Krikbuzz Live requires hosting that supports **long-lived WebSocket connections** and **persistent background worker processes** (avoid serverless-only tiers that sleep or terminate WebSockets/workers).

---

## 1. Production Topology

| Component | Entrypoint / Build | Notes |
| --- | --- | --- |
| **Frontend (Next.js 16)** | `npm run build` / `npm start` | Set `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL` at build/runtime |
| **API + WebSocket Server** | `cd services/api && npm start` | Serves HTTP `/api/*` and native `ws` `/ws` on `PORT` |
| **Kafka & AI Worker** | `cd services/api && npm run worker` | Runs outbox publisher + 5 Kafka consumers |
| **Demo Simulator Worker** | `cd services/api && npm run worker:simulator` | Optional; keeps `demo` match live (`>= 1` ball every 3s) |
| **External Provider Worker** | `cd services/api && npm run worker:provider` | Optional; syncs & polls external cricket APIs |
| **PostgreSQL 16** | Managed Postgres (e.g. Render, RDS, Supabase) | Authoritative store; run `npm run db:deploy` on release |
| **Redis 7** | Managed Redis (`rediss://` TLS recommended) | Rate limits, WS tickets, distributed locks, Pub/Sub fan-out |
| **Apache Kafka** | Managed Kafka (MSK, Confluent, Aiven, etc.) | Durable event distribution (`replicationFactor >= 3` in prod) |

---

## 2. Production Environment Checklist

### Backend (`services/api`)
- `NODE_ENV=production`
- `DATABASE_URL`: PostgreSQL connection string (SSL enabled)
- `REDIS_URL`: Redis connection string (`rediss://...` for TLS)
- `KAFKA_BROKERS`: comma-separated `host:port` list; set `KAFKA_REPLICATION_FACTOR` to match cluster size
- `JWT_ACCESS_SECRET`: strong random secret (`openssl rand -base64 48`)
- `CORS_ORIGINS` & `FRONTEND_URL`: exact HTTPS frontend origin(s); wildcards (`*`) are rejected
- `COOKIE_SECURE=true`
- `COOKIE_SAME_SITE=none` (only if frontend and API are on different domains; otherwise `lax`)
- `TRUST_PROXY_HOPS=1` (or number of reverse-proxy hops for accurate rate-limit IPs)
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:ops@yourdomain.com` (for Web Push)
- `LLM_API_KEY`, `LLM_PROVIDER_BASE_URL`, `LLM_MODEL` (for AI moderation, Ask the Match, and commentary)

### Frontend (repo root)
- `NEXT_PUBLIC_API_URL=https://api.yourdomain.com/api`
- `NEXT_PUBLIC_WS_URL=wss://api.yourdomain.com/ws`

---

## 3. Release Steps

1. Apply database migrations:
   ```sh
   cd services/api
   npm run db:deploy
   ```
2. Seed initial admin/demo records (idempotent):
   ```sh
   npm run db:seed
   ```
3. Start the Kafka/outbox worker (`npm run worker`), API server (`npm start`), and optional simulator/provider workers.
4. Build and start the Next.js frontend (`npm run build && npm start`).
5. Verify health & readiness probes:
   - `GET https://api.yourdomain.com/api/health` → `{"status":"ok"}`
   - `GET https://api.yourdomain.com/api/health/ready` → `{"ready":true,"status":"ok","checks":{"database":"up","redis":"up"}}`
   - Open the frontend in an **incognito browser** and verify login, live `/ws` updates, chat, predictions, and Ask the Match.
