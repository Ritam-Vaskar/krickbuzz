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

---

## 4. AWS Deployment

Krikbuzz Live is fully Dockerized for AWS with [services/api/Dockerfile](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/services/api/Dockerfile), root [Dockerfile](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/Dockerfile), and [docker-compose.aws.yml](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/docker-compose.aws.yml).

### Option A: AWS EC2 + Docker Compose (Simplest)
1. **Launch an EC2 instance**: Ubuntu 24.04 (`t3.medium` or `t3.large` recommended when running Kafka + Postgres + Redis + Node containers together). Open inbound ports `22`, `80`, and `443` in the Security Group.
2. **Install Docker & Compose**:
   ```sh
   sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2
   sudo usermod -aG docker $USER
   ```
3. **Configure environment** (`services/api/.env`):
   - Set `NODE_ENV=production`, `DATABASE_URL` (RDS or local `postgres` container), `JWT_ACCESS_SECRET`, `FRONTEND_URL`, `CORS_ORIGINS`, `COOKIE_SECURE=true`, `TRUST_PROXY_HOPS=1`, and optional `LLM_API_KEY` / `CRICKET_PROVIDER_*`.
4. **Migrate, seed, and start all containers**:
   ```sh
   docker compose -f docker-compose.aws.yml up -d --build
   docker compose -f docker-compose.aws.yml exec api npm run db:deploy
   docker compose -f docker-compose.aws.yml exec api npm run db:seed
   ```
5. **HTTPS + WebSockets**: Put **Nginx** or an **AWS Application Load Balancer (ALB)** in front of port `3000` (frontend) and port `4000` (`/api/*` and `/ws` with `Upgrade` / `Connection` headers enabled).

### Option B: AWS ECR + ECS Fargate (Managed & Scalable)
1. **Provision managed data services**:
   - **Amazon RDS for PostgreSQL 16** (or keep Render PostgreSQL).
   - **Amazon ElastiCache for Redis 7** (TLS `rediss://...`).
   - **Amazon MSK** (Apache Kafka) with replication factor `>= 2`.
2. **Push images to Amazon ECR**:
   ```sh
   aws ecr get-login-password --region <region> | docker login --username AWS --password-stdin <account>.dkr.ecr.<region>.amazonaws.com
   docker build -t krikbuzz-api ./services/api
   docker tag krikbuzz-api:latest <account>.dkr.ecr.<region>.amazonaws.com/krikbuzz-api:latest
   docker push <account>.dkr.ecr.<region>.amazonaws.com/krikbuzz-api:latest
   ```
3. **Create ECS Fargate Services** from the same `krikbuzz-api` image (secrets injected via **AWS Secrets Manager**):
   - `krikbuzz-api-service`: command `["npm", "start"]`, port `4000`, behind an **ALB** with health check `/api/health` and idle timeout `>= 60s` for `/ws`.
   - `krikbuzz-worker-service`: command `["npm", "run", "worker"]` (Kafka outbox + 5 consumers).
   - `krikbuzz-simulator-service`: command `["npm", "run", "worker:simulator"]` (desired count `1`; Redis lease lock prevents duplicates).
