# Wall-V — Agent Next Steps

> Prioritized unfinished work. Updated at every checkpoint.
> **Last updated:** 2026-11-15 (review round 3: HTTP-level accepted; **spoken T1–T5 + T6 static-precedence probe = outstanding gate**; Phase 3 architecture conditionally approved, coding NOT authorized; 259 tests / 17 suites, tsc 0, lint 0, NOT pushed)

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

> **STOP POINT (2026-11-15, after spoken-test prep):** HTTP-level verification passed (acknowledged in review); **spoken T1–T5 + T6 static-precedence probe outstanding** — these, plus evidence review, gate runtime sign-off. Approval boundaries (review 2026-11-15): Phase 2 implementation accepted for local verification; Phase 2 runtime HTTP-passed/spoken-outstanding; Phase 3 architecture **conditionally approved**; **Phase 3 coding NOT authorized**; push/deploy/production-DB NOT authorized. Local state: unpushed local commits (`b51ba52` latest); dev server + cloudflared tunnel running. **No push, no deploy.**

1. **Vapi Dashboard (manual, user) — tunnel is up; URL: see session chat / regenerate with `cloudflared tunnel --url http://localhost:3000 --no-autoupdate` and copy the printed `https://*.trycloudflare.com` address** (ephemeral, never committed). Order per review: (1) Custom Credential — token = `VAPI_WEBHOOK_SECRET` **read from `.env.local` yourself, never chat** (Bearer, header `X-Vapi-Secret`, Bearer prefix OFF); (2) three saved Function Tools with schemas from `function-tools-setup.md`, credential attached to each; (3) tool Server URL = tunnel URL + `/api/vapi/tools`; (4) consultant prompt pasted on the assistant + tools attached + tool calls enabled; also fill `NEXT_PUBLIC_VAPI_PUBLIC_KEY` + `VAPI_ASSISTANT_ID` in `.env.local` for the widget.
2. **Spoken tests T1–T5** (acceptance table `runtime-verification.md` §2) + **T6 static-precedence probe** (§8.1 — required for architecture sign-off) + optional T7 regulated refusal; capture evidence with the §2 template (no credentials/PII/binding codes).
3. **Vapi server logs** — confirm tool-call events + webhook deliveries (§3), cross-check against local `[Vapi Tools]` audit lines (I can read the dev console on request).
4. **Restore** tool Server URLs to production `https://www.wall-v.com/api/vapi/tools` after testing (§7 restore-after-test).
5. **Report results here** → review → next narrowly scoped Phase 3 authorization prompt. **Phase 3 coding waits for that explicit authorization.**
6. **Rate limiting:** prioritized pre-rollout (reconfirmed) — Upstash adapter behind `checkRateLimit`; **cost & usage review required before implementation**; dependency still unauthorized (`RATE-LIMIT-ASSESSMENT.md`).

## Blockers / manual steps pending

- **RESOLVED:** deployment-path blocker → **Option A local tunnel executed** (HTTP-level verification complete, `runtime-verification.md` §8).
- **PENDING (user, manual):** Vapi Dashboard configuration at tunnel URL (credential, 3 tools, prompt, assistant) + spoken T1–T5 conversation + Vapi webhook-log evidence + restore tool URLs to production — worksheet `runtime-verification.md` §7.
- **PENDING (user):** explicit Phase 3 implementation approval on the updated `docs/vapi/phase3-call-context-architecture.md` (conditional design approval given; 8 requirements addressed).
- **NOT TESTED:** Vapi-originated traffic end-to-end (needs conversation; cannot be done headlessly).
- **NOT TESTED:** rate limiting in the actual deployment environment (unit-tested only; process-local store = per-instance only on Vercel — see `RATE-LIMIT-ASSESSMENT.md`).
- **DEFERRED (own controlled step):** production DB seed (`npm run seed:ai-tools`) — requires DB backup + URI preflight first: the seed `$set`-overwrites admin edits to categories/tags/providers/plans (tool records themselves are `$setOnInsert`-safe). No local `.env`/`MONGODB_URI`.
