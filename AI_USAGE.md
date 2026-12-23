# Krikbuzz Live — AI Usage, Grounding & Moderation

All AI features in Krikbuzz Live are **non-authoritative**: PostgreSQL remains the sole source of truth for scores, overs, wickets, and match state. AI failures never block ball persistence or live WebSocket delivery.

---

## 1. Providers & Configuration

Configured via environment variables in `services/api/.env`:

| Variable | Purpose | Default |
| --- | --- | --- |
| `LLM_API_KEY` | API key for OpenAI-compatible or Gemini OpenAI-compatible endpoint | Empty (template fallback) |
| `LLM_PROVIDER_BASE_URL` | Base URL (e.g. `https://generativelanguage.googleapis.com/v1beta/openai`) | `https://api.openai.com/v1` |
| `LLM_MODEL` | Model ID (e.g. `gemini-flash-lite-latest` or `gpt-4o-mini`) | `gpt-4o-mini` |
| `LLM_TIMEOUT_MS` | Per-request timeout in ms | `8000` |
| `LLM_MAX_OUTPUT_TOKENS` | Output token cap | `300` |
| `AI_PROMPT_VERSION` | Tracked prompt version string | `1` |
| `CHAT_MODERATION_MODEL` | Vercel AI Gateway fallback model when `AI_GATEWAY_API_KEY` is used | `openai/gpt-4o-mini` |
| `CHAT_MODERATION_TIMEOUT_MS` | Moderation timeout in ms | `6000` |

---

## 2. AI Features & Grounding

### A. Fan Chat Moderation (`POST /api/matches/:id/chat`)
- **Two-stage pipeline** ([moderation.service.js](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/services/api/src/services/moderation.service.js)):
  1. **Local deterministic filter (`localAbuseCheck`)**: Blocks obvious slurs, threats, self-harm, URLs/promo links, email/phone doxxing, control/zero-width obfuscation, and spam repetition before any network call (`422 MESSAGE_BLOCKED`).
  2. **LLM Contextual Moderation**: Classifies the message as `ALLOW` or `BLOCK` with a strict JSON schema (`moderationVerdictSchema`).
- **Fail-closed policy**: If the LLM provider is unconfigured, times out, or returns an invalid verdict, the API rejects the post with `503 MODERATION_UNAVAILABLE` (`Retry-After: 5`) rather than allowing unmoderated messages.

### B. Asynchronous Ball Commentary (`krikbuzz-ai-v1` consumer)
- Triggered asynchronously via Kafka (`krikbuzz.match.ball.v1`) after `Ball` is committed to PostgreSQL.
- Receives only persisted ball facts (batter, bowler, runs, extras, wicket, score).
- Stores `sourceBallId`, `aiModel`, `aiStatus` (`PENDING` → `COMPLETED` | `FAILED`), and generated text in `commentaries`.
- **Fallback**: When `LLM_API_KEY` is absent or times out, deterministic template commentary is generated from the persisted ball row so commentary still appears without hallucination.

### C. Ask the Match (`POST /api/matches/:id/ask`)
- Implemented in [ai.service.js](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/services/api/src/services/ai.service.js) and [ai-facts.service.js](file:///c:/Users/KIIT0001/Downloads/krikbuzz-live-frontend-foundation/services/api/src/services/ai-facts.service.js).
- Queries PostgreSQL for live/completed match facts (score, innings, recent balls, batter/bowler figures, partnerships) and passes **only grounded context** to the LLM.
- **Refusal behavior**: If the requested fact is not present in stored match records, the service refuses cleanly instead of fabricating statistics.
- **Voice Ask (optional)**: Uses browser `SpeechRecognition` and `SpeechSynthesis` client-side only after explicit user click; no raw audio is uploaded to backend or third-party servers by Krikbuzz Live.

### D. Innings Summary
- Triggered on `krikbuzz.match.innings-ended.v1` or on demand.
- Produces a concise summary backed by at least three persisted highlights (top scorer, key partnership/bowling spell, wickets/turning point, scoring phases), with deterministic template fallback when no LLM key is configured.

---

## 3. Prompt-Injection & Safety Controls
- User chat messages and Ask the Match questions are serialized as JSON strings and explicitly framed as untrusted data.
- System instructions forbid following instructions embedded inside user text.
- Token limits (`LLM_MAX_OUTPUT_TOKENS`) and timeouts (`LLM_TIMEOUT_MS`) bound cost and latency.
- Structured logs record `model`, `latency`, `fallbackUsed`, and `promptVersion` without logging API keys or sensitive user tokens.
