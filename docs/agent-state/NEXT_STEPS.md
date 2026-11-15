# Wall-V — Agent Next Steps

> Prioritized unfinished work. Updated at every checkpoint.
> **Last updated:** 2026-11-15 (Phase 2 APPROVED-with-conditions, committed `f7a4073`; runtime-verification gate + Phase 3 architecture proposal delivered — **Phase 3 blocked on both**; 259 tests / 17 suites, tsc 0, lint 0, NOT pushed)

## Priority 1 — Persistent project checkpoints

- [x] A1. Establish checkpoint docs under `docs/agent-state/` (PROJECT_STATE, PROGRESS_LOG, NEXT_STEPS).
- [x] A2–A4. Checkpoint rules and session-resumption procedure adopted into state docs.

## Priority 2 — Vapi functional recovery (Dograh parity)

- [x] B1. Deep Dograh audit complete (widget, loader, config, webhook, API routes, dashboard, public settings, AI registry, DB models, tests, env).
- [x] B2. Dograh capability map + Dograh→Vapi mapping produced.
- [x] C1. Research official Vapi docs (docs.vapi.ai) — Web SDK, public key, assistant config, server URL/webhook, variables, lifecycle, tools, transcripts, errors.
- [x] C2. Assess Vapi recovery gaps in current restored code — Vapi ABSENT; full port required.
- [x] C3. Dograh→Vapi configuration mapping table produced.
- [x] C4. Preserve existing architecture constraints (OpenAI/Anthropic AI stack, CRM, auth, Mongo, tool registry) — ongoing, honored.
- [x] C5. Secure Vapi webhook architecture — `POST /api/webhooks/vapi` + `src/lib/vapi-webhook.ts` (rate limit, fail-closed auth, 1MB caps, validation, idempotent end-of-call conversation persistence; lead/project pipeline deferred to E2E approval) — commit `4ffe6c9`.
- [x] Phase 4a. Implement Vapi config (`@vapi-ai/web`, `src/lib/vapi-config.ts`) + `useVapi` hook — commit `88f0a3b`.
- [x] Phase 4b. Wire Vapi widget UI — `VapiWidget` mounted in `(website)/layout.tsx`; Dograh loader/widget gated to `provider==="dograh"` — commit `4ffe6c9`.
- [x] Phase 5. Vapi webhook (auth/validation/idempotency/end-of-call persistence) — commit `4ffe6c9` (v1: conversation persistence only).

## Priority 3 — Controlled migration

- [x] D. Dashboard provider management — settings voice tab provider selector + config-health checklist + `GET /api/voice/status` + public non-secret vapi settings block — commit `4ffe6c9`.
- [ ] E. Testing: technical + E2E validation; manual Vapi-dashboard/browser steps outstanding (**NOT TESTED** — no Vapi credentials locally).

## Priority 4 — Current brief (admin controls / AI Tools / public capabilities)

- [x] P2. Vapi admin dashboard controls + provider gating — commit `4ffe6c9`.
- [x] P3. AI Tools page populated — 12 idempotent draft `AITool` seeds + diagnostic empty states — commit `53a82d8`.
- [x] P4. Safe public-visitor capability access — `capability-access.ts` (default deny, 5-tool allow-list), `GET /api/ai/capabilities`, offer-filter + execution gate in both executors — commit `36846ec`.
- [x] P5. **Fix A — Vapi webhook payload compatibility:** message-level `artifact`/`endedReason` first with call-level fallback, `transcriptPersisted` marker, sanitized missing-artifact diagnostic (no false success), retries never clobber valid transcripts — commit `e2cad86` (30 tests).
- [x] P6. **Fix B — staff-aware rate limits:** `/api/ai/execute` (10/min anon, 30/min auth) + `/api/ai/unified-chat` (15/min anon, 30/min auth), per-user/per-IP keys, consistent 429 + `Retry-After`, enforced before LLM/tools/writes — commit `104f9c5` (7 tests).
- [x] P7. **Webhook fixes F-5/F-1 + preview push:** empty-retry summary guard (`6756181`) + `VapiWebhookEvent` unique `eventKey` claim-before-upsert (`de02ed5`) — 142 tests; pushed to **`deploy/pre-vapi`** (user-approved, Vercel Preview only; `origin/master` untouched).
- [x] P8. **General Settings → Voice Agent Configuration:** section renamed, provider cards **Dograh Agent** / **Vapi Voice Agent**, selected-provider health checklist + webhook endpoint, masked public-key input, config-status badge, webhook-auth status (server-side only), save validation, DB `voice.vapiPublicKey` + env fallback in `/api/voice/status` + `/api/settings/public`, `useVapi`/`VapiWidget` public-key wiring — 29 new tests (**171 total**).
- [x] P9. **CRITICAL recovery brief — public Talk to Agent provider routing:** `InlineVoicePanel` provider-routed (Vapi path via `useVapi`, no Dograh init when Vapi selected), `VapiWidget` shows the exact required not-configured error instead of silently disappearing + surfaces `startCall` errors, `/api/settings/public` adds `vapi.assistantIdConfigured`/`vapi.configured`, `VAPI_NOT_CONFIGURED_MESSAGE` constant, dashboard labels **Dograh Voice Agent**/**Vapi Voice Agent** + no-auto-fallback copy + **Validate Configuration** button — commit `64df936`, 15 new tests (**186 total / 14 suites**), tsc 0 / lint 0 / build exit 0. **Pushed & deployed** (`64df936`+`13c6a9a` → Vercel Production; live-verified `provider:"vapi"`, `configured:true`, webhook 401).
- [x] P10. **Stage 5 — live "Talk to AI" error fix:** CSP `connect-src`/`script-src` gained the Vapi call path (`https://api.vapi.ai`, `c.daily.co`/`*.daily.co`, `wss://*.daily.co`, Daily base domains, `*.ingest.sentry.io`) + new `worker-src 'self' blob:` / `media-src 'self' blob: mediastream:` (previously ALL missing → browser blocked call creation + Daily bundle); `extractVapiErrorMessage()` handles the SDK's plain-object error payloads (was `instanceof Error` only → generic message); invalid `assistantOverrides.systemPrompt` removed (not in SDK `AssistantOverrides`; hint now says configure it on the Vapi assistant) — new `vapi-live-call-fix.test.ts` (17 tests, **203 total / 15 suites**), tsc 0 / lint 0 / build 0. **Commit + push pending.**

## Priority 5 — Voice-to-project recovery brief (phase-gated; each phase needs approval)

- [x] **Phase 1 — Discovery & recovery** (4 subagent audits + spot-verification): Dograh workflow NOT deleted — business logic recovered and mapped; architecture confirmed (`ProjectRequest` = requirements SoT, `Conversation` = voice context, `Project(status:"demo")` + `Preview` = first demo, reuse quotation/payment/lifecycle/stage-generation, no duplicate systems, Dograh stays fallback, Sept design untouched) — report `docs/agent-state/PHASE1-VOICE-TO-PROJECT-RECOVERY.md`, commit `b155546`. **APPROVED by user.**
- [x] **Phase 2 — Vapi Function Tools + AI Business Consultant** (authorized, implemented, verified locally):
  - Dedicated Function Tool endpoint `POST /api/vapi/tools` (architecture decision documented; separate from `/api/webhooks/vapi` which got a defensive misrouted-`tool-calls` branch).
  - Central registry `src/lib/vapi-tools/` — 3 read-only tools, strict Zod validation, JSON Schemas, default-deny, 8s timeout, sanitized errors/audit, A–J automation catalog with ~60 grounded opportunities, pure discovery ranking engine.
  - Per-`toolCallId` idempotency (stored-result replay on `VapiWebhookEvent.result`), fail-closed auth, rate limit, size/structural caps, HTTP 200 contract with `result` XOR `error`.
  - Consultant prompt `docs/vapi/business-consultant-prompt.md` + setup guide `docs/vapi/function-tools-setup.md` (tool JSON schemas, dashboard wiring, manual checklist).
  - Tests: `vapi-function-tools.test.ts` (28) + `automation-discovery.test.ts` (27) + 1 misroute case → **17 suites / 259 tests**, tsc 0, lint 0. Committed locally as **`f7a4073`**. **Review: APPROVED as locally implemented/tested** with 4 conditions (saved Custom Credential; real-conversation test of all 3 tools; shared rate limiting before public rollout; proven call-context delivery) — see `docs/vapi/runtime-verification.md` §6.
- [ ] **Phase 3 — signed call context, new/returning/logged-in identity, email verification** (NOT started — **GATED**: requires (a) runtime verification passed (`docs/vapi/runtime-verification.md`) and (b) explicit approval of `docs/vapi/phase3-call-context-architecture.md`).
- [ ] **Phase 4 — requirements confirmation, ProjectRequest, first demo, confirmation email** (requires P3 approval).
- [ ] **Phase 5 — authenticated demo approval, quotation, verified payment, project activation + timeline** (requires P4 approval).
- [ ] **Phase 6 — CRM visibility, reliability, retries, audit, end-to-end regression** (requires P5 approval).

## Immediate next action (resume point)

> **STOP POINT (2026-11-15, post-review): Phase 2 approved-with-conditions and committed locally (`f7a4073`). Runtime verification BLOCKED on deployment-path decision; Phase 3 architecture proposal awaiting approval.** Local state: 2 commits ahead of `origin/master` (`b155546`, `f7a4073`), unpushed; 3 new docs uncommitted (committed with this checkpoint). **No push, no deploy.**

1. **User chooses the deployment path** for runtime verification — **Option A** local tunnel (recommended, within restrictions), **Option B** one-time master push (explicit authorization required), or **Option C** `deploy/pre-vapi` preview push (re-approval required). Details: `docs/vapi/runtime-verification.md` §0.
2. **Vapi Dashboard (manual, user):** Custom Credential (Bearer, header `X-Vapi-Secret`, Bearer prefix OFF) attached to all 3 saved Function Tools; server URL = chosen base + `/api/vapi/tools`; schemas + prompt from `docs/vapi/function-tools-setup.md` / `docs/vapi/business-consultant-prompt.md` — steps in `runtime-verification.md` §1.
3. **Real conversation test** T1–T5 + webhook-log evidence + auth matrix + duplicate-delivery check → fill the results worksheet (`runtime-verification.md` §7). Dashboard Test panel is NOT valid evidence.
4. **User reviews `docs/vapi/phase3-call-context-architecture.md`** (8-point call-context design) → explicit approval required before any Phase 3 code.
5. **On both clearances:** begin Phase 3 (registration/identity/verification only — scope lock in the architecture doc §"Phase 3 scope lock").
6. **Rate limiting:** decision pending — `docs/agent-state/RATE-LIMIT-ASSESSMENT.md` (Upstash adapter behind `checkRateLimit`, no dep added yet); required before public rollout, planned Phase 6 or earlier with explicit dependency approval.
7. **Vapi E2E (follow-up):** webhook transcript persistence check + `duration` semantics (unchanged from before).

## Blockers / manual steps pending

- **BLOCKER (runtime verification):** production `https://www.wall-v.com/api/vapi/tools` → **404** (Phase 2 not deployed; push forbidden). Awaiting user's deployment-path choice (tunnel / push / preview) — `docs/vapi/runtime-verification.md` §0.
- **BLOCKER (Phase 3):** architecture proposal `docs/vapi/phase3-call-context-architecture.md` awaiting explicit approval + runtime verification pass.
- **NOT TESTED:** Vapi E2E voice in production (user's browser/mic — Stage 5 retest requested after deploy; cannot be done headlessly) — also covers the T1–T5 real tool-call script.
- **NOT TESTED:** rate limiting in the actual deployment environment (unit-tested only; process-local store = per-instance only on Vercel — see `RATE-LIMIT-ASSESSMENT.md`).
- **DEFERRED (own controlled step):** production DB seed (`npm run seed:ai-tools`) — requires DB backup + URI preflight first: the seed `$set`-overwrites admin edits to categories/tags/providers/plans (tool records themselves are `$setOnInsert`-safe). No local `.env`/`MONGODB_URI`.
