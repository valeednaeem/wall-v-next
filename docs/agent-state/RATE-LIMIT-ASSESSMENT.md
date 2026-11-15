# Rate-Limit Assessment — shared production-compatible solution (Phase 2 condition)

> **Status:** investigation complete; **no dependency added** (per authorization). Decision
> required before public rollout. Companion to the limitation noted in
> `docs/vapi/function-tools-setup.md` §7.
> **2026-11-15 reconfirmation (Phase 2 review follow-up):** shared rate limiting is
> **prioritized before public rollout** — the process-local limiter is explicitly not
> accepted as cross-instance protection on Vercel. Keep the Upstash adapter design behind
> the existing `checkRateLimit` interface; **a cost and usage review is required before any
> implementation**, and the dependency remains unauthorized until then.

## 1. Investigation result: no shared solution exists today

Verified across the repository (grep + `package.json`, 79 dependencies):

- **Single implementation:** every rate-limited route calls `checkRateLimit(key, max, windowMs)`
  from `src/lib/security.ts` — an **in-process `Map`** (fixed-window counters, reset on
  process restart). `src/lib/rate-limit.ts` is only a re-export shim of the same function.
- **No shared store anywhere:** zero Redis / Upstash / `@vercel/kv` / rate-limit libraries in
  dependencies or code. No middleware/edge throttling configured (`vercel.json` only sets
  function `maxDuration` + crons).
- **Call sites (~15):** `webhooks/vapi` (30/min/IP), `webhooks/dograh` (30/min),
  `webhooks/2checkout` (30/min), `vapi/tools` (60/min/IP), `ai/execute`, `ai/unified-chat`,
  `ai/chat`, `ai/assist`, `auth/{login,signup,logout,forgot-password,send-verification}`,
  `inquiries`, `upload`, `tools/[slug]/{view,execute}`.
- **Other "rate limit" hits are unrelated:** `agent-conversation-enhancements.ts`
  `checkToolRateLimit` is an in-memory per-tool execution throttle for the AI agent layer;
  the AI Tools dashboard setting is a per-tool quota flag — neither is shared infrastructure.

**Consequence on Vercel:** functions are stateless and horizontally scaled. Each instance
keeps its own `Map`; cold starts wipe counters; two parallel instances each allow the full
limit. Today this yields **per-instance protection only** — acceptable while traffic is
internal/testing, **not** acceptable as the sole abuse control for public rollout.

## 2. Options considered

| Option | How it works | Cost (verified 2026-11-15, upstash.com/pricing) | Effort | Notes |
|---|---|---|---|---|
| **A. Upstash Redis (recommended)** | REST-based Redis (no persistent connections — designed for serverless); replace the store behind `checkRateLimit` with `INCR`+`EXPIRE` (or `@upstash/rate-limit` sliding window) | **Free tier:** 250 MB + **500K commands/month** (likely enough for current voice/testing volume). **Pay-as-you-go:** $0.20 per 100K commands, storage $0.25/GB (first 1 GB free), budget caps supported (hard stop = no surprise bills). Vercel is a listed platform. | **Small:** one adapter file behind the existing `checkRateLimit(key, max, windowMs)` signature — the single choke point means **call sites don't change**. Env: `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (server-only). Fallback to the local `Map` when unconfigured keeps local dev/tests working. | New deps (`@upstash/redis`, optionally `@upstash/rate-limit`) — **needs your approval before install**. |
| **B. Vercel Firewall / WAF rate limiting** | Edge-level per-IP rules configured in the Vercel dashboard; no code | Plan-dependent (Vercel paid plans) — verify against your current plan | Zero code; dashboard rules only | Coarse (per-IP/path, no per-user keys); complements A as a first-line shield; doesn't cover per-user fairness. |
| **C. Status quo (process-local)** | Keep the in-memory `Map` | $0 | $0 | Explicitly **not** sufficient before public rollout (review condition §4). |

## 3. Recommendation

1. **Keep the process-local limiter as the fallback** (works with zero config in dev/tests).
2. **Before public rollout, adopt Option A** — an Upstash adapter behind the existing
   `checkRateLimit` signature: single file, no call-site churn, durable across cold starts
   and instances, budget-capped so cost is bounded (at voice-testing volume expect $0 on the
   free 500K commands/month tier; PAYG beyond that ≈ $0.20/100K commands).
3. Optionally add **Option B** in front (Vercel plan permitting) for cheap per-IP edge protection.
4. **No dependency is installed now.** Proposed implementation slot: Phase 6 (reliability),
   or earlier if public rollout is authorized before Phase 6 — whichever comes first, with
   explicit approval of the dependency.

## 4. What "resolved" looks like (acceptance criteria for the rollout gate)

- [ ] Same `checkRateLimit` signature; Redis used when env vars present, `Map` fallback otherwise.
- [ ] Existing 15+ call sites unchanged (regression suite stays green).
- [ ] Cross-instance test evidence: two concurrent invocations share one counter (documented).
- [ ] 429 + `Retry-After` behavior unchanged; security-event logging unchanged.
- [ ] Budget/alert configured on the Upstash database; secrets server-only, never in the repo.
