# Krikbuzz Live — Demo Walkthrough

## 1. Start the Stack
1. Ensure Docker services are healthy:
   ```powershell
   cd services/api
   docker compose up -d postgres redis kafka
   ```
2. Apply migrations and seed:
   ```powershell
   npm run db:deploy
   npm run db:seed
   ```
3. Start the processes in separate terminals:
   - `cd services/api && npm run dev` (API + WebSocket on `:4000`)
   - `cd services/api && npm run worker` (Kafka outbox + consumers)
   - `cd services/api && npm run worker:simulator` (Auto-emits balls on `demo` every 2s)
   - Repo root: `pnpm dev` (Frontend on `:3000`)

---

## 2. Walkthrough Steps (Incognito Browser)
1. **Home Page (`http://localhost:3000`)**:
   - View **Live now** (`demo` and `match_demo_live_pnl_045`), **Upcoming**, and **Final scores**.
2. **Sign Up / Login (`/login` or `/signup`)**:
   - Sign in as Fan (`fan@krikbuzz.live` / `KrikbuzzFan2026!`) or Admin (`admin@krikbuzz.live` / `KrikbuzzAdmin2026!`).
   - Verify access token is kept in memory only (no tokens in `localStorage` or `sessionStorage`; refresh token is in `HttpOnly` cookie `kb_refresh_token`).
3. **Live Match Centre (`/match/demo` or `/match/match_demo_live_pnl_045`)**:
   - **Live updates**: Watch the scoreboard, recent balls, momentum chart, and commentary update over `/ws?matchId=demo&since=<seq>&ticket=<ticket>`.
   - **Reconnect replay**: Temporarily disable network in DevTools, wait 6 seconds, re-enable network, and verify missed balls replay in order with zero gaps or duplicates.
   - **Predictions**: Open the **Predictions** tab, pick `0-5`, `6-10`, or `11+` for the next open over, and observe it lock when that over begins and score `+10`/`+3` on over completion.
   - **Fan Chat**: Post a cricket message (`201 Created`) and test posting an abusive message or link (`422 MESSAGE_BLOCKED`).
   - **Ask the Match**: Ask `"Who is batting?"` or `"What is the current score?"` (grounded answer) and `"Who will win the next World Cup?"` (refusal without hallucination).
4. **Admin Controls (`/admin`)**:
   - Verify `FAN` users cannot access `/admin` or `POST /api/matches/demo/simulate` (`403 FORBIDDEN`).
   - Sign in as `ADMIN` and test `start`, `stop`, and `reset` on the `demo` simulator.
