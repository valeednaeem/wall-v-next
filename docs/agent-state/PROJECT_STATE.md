# Wall-V — Agent Project State (Authoritative Checkpoint)

> **Last updated:** 2026-11-15 (review round 3)
> **Session context:** Voice-to-project recovery brief — Phase 1 APPROVED; Phase 2 implementation accepted for local verification; **HTTP-level runtime verification PASSED (acknowledged); spoken T1–T5 + T6 static-precedence probe outstanding**; Phase 3 architecture conditionally approved (8 requirements addressed, SDK 3.1.0 confirmed) but **Phase 3 coding NOT authorized**; push/deploy/production-DB not authorized. Rate limiting: Upstash prioritized pre-rollout, cost/usage review required before implementation.
> **Domain:** https://www.wall-v.com

## 1. Project Snapshot

- **Name:** Wall-V — AI-powered software agency platform
- **Stack:** Next.js 15.3.4 App Router, React 19, TypeScript 5.8 (strict), Tailwind CSS v4, MongoDB (Mongoose 9.7.4), NextAuth v5 (beta), tiptap, framer-motion, recharts, zod, Jest.
- **Production:** Vercel (`valeednaeems-projects/wall-v-next`), production alias `https://www.wall-v.com`.

## 2. Git State (verified 2026-11-15)

- **Branch:** `master` (canonical work line, unpushed). `deploy/pre-vapi` = preview snapshot branch (pushed, user-approved) at `de02ed5`.
- **HEAD:** `f7a4073` (Phase 2 Function Tools, local) on top of `b155546` (Phase 1 discovery docs, local) on top of `45d0428` (Stage 5 live-call CSP/error fix, pushed), `13c6a9a`/`64df936` (Stage 4), `0ec7430`/`d0e71c4` (Stage 3), `de02ed5`/`6756181` (F-1/F-5).
- **Ahead of origin:** local `master` = **2 commits ahead of `origin/master`** (`45d0428`) — **NOT pushed** (push to `master` auto-deploys Vercel; current authorization forbids push/deploy).
- **Uncommitted docs (3 files):** `docs/vapi/runtime-verification.md`, `docs/vapi/phase3-call-context-architecture.md`, `docs/agent-state/RATE-LIMIT-ASSESSMENT.md` (+ agent-state doc edits) — committed locally with this checkpoint.
- **Production fact (verified 2026-11-15):** `GET https://www.wall-v.com/api/vapi/tools` → **404** (route not deployed — Phase 2 is local-only). **Resolution chosen: Option A local tunnel (user-approved)** — HTTP-level runtime verification executed through cloudflared quick tunnel → local dev server; Vapi-originated conversation tests pending user dashboard configuration (`docs/vapi/runtime-verification.md` §0/§8).
- **Isolation fix (local commit):** `src/lib/mongodb.ts` now reads `MONGODB_DB_NAME` (default unchanged `wallvnext`) so local testing uses `wallv_vapi_test` on the local mongod — production Atlas untouched; 5 stray pre-fix test rows deleted from local `wallvnext`.
- **Preview branch:** `deploy/pre-vapi` pushed (user-approved) → `origin/deploy/pre-vapi` = `de02ed5` — Vercel Preview only; does NOT yet contain the General Settings/provider-routing/Stage 5 commits (re-push needs approval).
- **Ancestry:** `origin/master` = `45d0428` = merge-base → clean fast-forward (no merge, no unrelated histories).
- **Origin:** `https://github.com/valeednaeem/wall-v-next.git` (plain HTTPS, no embedded credentials; default branch `master`).
- **Note:** Repository was **not** a git repo at session start; git was initialized locally during the deployment task on 2026-11-11.

## 3. Implementation Status

- **Restored version:** OLD DESIGN (user replaced working folder with older version on 2026-11-11 because design had changed).
- **Deployment:** OLD-design build deployed to Vercel production → **Ready** (deployment `dpl_7aKsVpgBmRF6VDsDFJPxqw7sYr2y`, later re-verified via `dpl_BL1M4gzUQ5FHAhx6mmLoiUYSGqLW`). Live at `https://www.wall-v.com` (verified via fetch).
- **Voice provider in restored code:** **Dograh** (active/complete). Vapi: **ABSENT** in restored source (no `@vapi-ai/web` dep, no `src/lib/vapi-config.ts`, no Vapi refs); historical Vapi artifacts exist only in prior-design history.

## 4. Completed Features / Integrations

- Old-design restore + Git init → commit `ea4c093` → push (forced) → Vercel auto-deploy → Ready.
- Live-site verification via webfetch.
- Lint: warnings only (pre-existing patterns). TypeScript: clean.
- Project state tracker created at repo root (`PROJECT_STATE.md`) and committed as `2fcfb88`; consolidated into `docs/agent-state/` per recovery spec (root copy removed).

## 5. Active Development Tasks

All four phases of the current brief are **COMPLETE (local commits, unpushed)**:

1. **Part A — Persistent project-state checkpoints:** `docs/agent-state/{PROJECT_STATE,PROGRESS_LOG,NEXT_STEPS}.md` — **DONE** (`247a2c8`).
2. **Vapi config + hook:** `src/lib/vapi-config.ts`, `src/hooks/useVapi.ts`, `@vapi-ai/web` installed — **DONE** (`88f0a3b`).
3. **Vapi admin dashboard controls (Phase 2):** provider selector, config-health, `/api/voice/status`, provider-gated Dograh widgets, new `VapiWidget`, `/api/webhooks/vapi` (conversation persistence only) — **DONE** (`4ffe6c9`).
4. **AI Tools page populated (Phase 3):** 12 idempotent draft `AITool` seeds (`$setOnInsert`, never auto-published) + diagnostic empty states — **DONE** (`53a82d8`); **production seed run pending** (manual).
5. **Public visitor capability access (Phase 4):** `capability-access.ts` policy (default deny, 5-tool public allow-list), `GET /api/ai/capabilities`, offer-filter + execution gate in both executors — **DONE** (`36846ec`).
6. **Pre-deployment Fix A — Vapi webhook payload compatibility:** message-level `artifact`/`endedReason`/`transcript`/`messages`/`summary` first with call-level fallback, `transcriptPersisted` marker, sanitized missing-artifact diagnostic (never claims success), retry/idempotency preserved — **DONE** (`e2cad86`, 30 tests).
7. **Pre-deployment Fix B — staff-aware rate limits:** `/api/ai/execute` 10/min anon + 30/min auth, `/api/ai/unified-chat` 15/min anon + 30/min auth, keyed per user/IP, consistent 429 + `Retry-After`, enforced before LLM/tools/writes — **DONE** (`104f9c5`, 7 tests). Store is process-local (per-instance only on Vercel — no shared store configured).
8. **Webhook fixes F-5/F-1 + preview push:** empty-retry summary guard (`6756181`) + `VapiWebhookEvent` unique `eventKey` claim-before-upsert (`de02ed5`) — **DONE** (142 tests); pushed to `deploy/pre-vapi` (user-approved Vercel **Preview**; `origin/master` untouched).
9. **General Settings → Voice Agent Configuration:** section renamed with **Dograh Agent** / **Vapi Voice Agent** cards, masked public-key input, config-status badge, read-only webhook endpoint, webhook-auth status (boolean only — secret server-side), selected-provider health checklist, save validation, DB `voice.vapiPublicKey` + env fallback in `/api/voice/status` and `/api/settings/public`, `useVapi`/`VapiWidget` public-key pass-through — **DONE** (171 tests / 13 suites); pushed with Stage 4 (`13c6a9a`).
10. **Stage 4 — public Talk to Agent provider routing (CRITICAL recovery brief):** `InlineVoicePanel` (/voice-agent) now resolves the provider from `/api/settings/public` and initialises ONLY that runtime (Dograh path unchanged; Vapi path via `useVapi` with loading/connecting/connected/error states); `VapiWidget` renders the exact required error — "Vapi Voice Agent is selected but not configured. Please contact the administrator." — when selected-but-unconfigured instead of silently disappearing, and surfaces `startCall` failures in-UI; `/api/settings/public` adds non-secret `vapi.assistantIdConfigured` + `vapi.configured`; shared `VAPI_NOT_CONFIGURED_MESSAGE` in `vapi-config.ts`; dashboard labels renamed to **Dograh Voice Agent** / **Vapi Voice Agent**, no-auto-fallback copy, **Validate Configuration** button; new `voice-provider-routing` test suite (12 tests) — **DONE** (`64df936`, 186 tests / 14 suites); **pushed & deployed** (`2fcfb88..13c6a9a` → Vercel Production, live-verified: `provider:"vapi"`, `configured:true`, webhook 401).
11. **Stage 5 — live "Talk to AI" error fix:** CSP in `next.config.ts` now allows the Vapi call path (`https://api.vapi.ai` in connect-src; `c.daily.co`/`*.daily.co` + Daily base domains in script-src/connect-src incl. `wss://`; new `worker-src 'self' blob:` + `media-src 'self' blob: mediastream:`) — the SDK's `start()` POST and Daily's call-machine bundle were previously blocked outright; `extractVapiErrorMessage()` exported from `useVapi.ts` recovers real messages from the SDK's plain-object error payloads (Error / string / `{message}` / nested `{error:{message}}` / stage-only) and is wired into `handleError`, `handleCallStartFailed`, and both component catches; invalid `assistantOverrides.systemPrompt` removed (field does not exist in the SDK's `AssistantOverrides` — prompt is configured on the Vapi assistant; dashboard hint corrected); every Dograh entry retained — **DONE, PUSHED** (`45d0428` → `origin/master`).
12. **Voice-to-project brief — Phase 1 (discovery/recovery):** 4 subagent audits + spot-verification; Dograh business logic recovered (not deleted); architecture confirmed (`ProjectRequest` = requirements SoT, `Conversation` = voice context, `Project(status:"demo")` + `Preview` = first demo, reuse quotation/payment/lifecycle/stage-generation, no duplicates, Dograh fallback, Sept design untouched) — report `docs/agent-state/PHASE1-VOICE-TO-PROJECT-RECOVERY.md`, commit `b155546` (local). **APPROVED.**
13. **Voice-to-project brief — Phase 2 (Vapi Function Tools + AI Business Consultant), implemented & locally verified, UNCOMMITTED:** dedicated `POST /api/vapi/tools` endpoint (documented architecture decision: separate from the end-of-call webhook — different response contract `{results}` vs `{success}`, own `vapi:tool:<toolCallId>` idempotency key, own rate-limit key; main webhook gained a defensive misrouted-`tool-calls` branch that answers per-call config errors and never executes tools); central `src/lib/vapi-tools/` registry with **3 read-only tools** (`list_automation_categories`, `discover_automation`, `get_capability_status`), strict Zod validation + matching JSON Schemas, default-deny, 8s timeout, 8000-char cap, sanitized errors/audit (no args/ids/secrets logged or returned); A–J automation catalog (~60 grounded opportunities, 6 availability states incl. honest `unsupported-restricted` for regulated decisions); pure discovery ranking engine; per-`toolCallId` idempotency with stored-result replay (`VapiWebhookEvent.result`) — replay, in-flight "already in progress", reclaim of failed/stale rows; fail-closed auth (503/401), 1MB caps, structural validation (max 8 entries, dup-id reject), **HTTP 200 always** with flat-string `result` XOR `error`; consultant prompt `docs/vapi/business-consultant-prompt.md`; setup guide `docs/vapi/function-tools-setup.md` (exact tool JSON schemas, assistant wiring, `X-Vapi-Secret` notes, manual checklist, limitations). Registry freeze test-enforced: no write tools exist (no registration/demo/quotation/payment/project in Phase 2). **Rate-limit store remains process-local (documented; no new dependency).** Verification: tsc 0, lint 0, **17 suites / 259 tests** (+56 new). **Committed locally as `f7a4073` (17 files, +2867/−27, staged-diff secrets scan clean); NOT pushed.** Review outcome: **APPROVED as locally implemented/tested** — conditions: (1) saved Vapi Custom Credential on each Function Tool, (2) all three tools verified through a real Vapi conversation (Dashboard Test panel invalid), (3) shared rate limiting resolved before public rollout, (4) signed call-context delivery proven without model-controlled arguments.
14. **Voice-to-project brief — Phase 2 review gate deliverables (2026-11-15):** (a) `docs/vapi/runtime-verification.md` — blocker (production 404; options: A local tunnel / B one-time master push / C preview push), Vapi Dashboard Custom-Credential config steps, real-call test script T1–T5, webhook-log evidence checklist, auth (401/503/200) + idempotency curl verification, results worksheet; (b) `docs/vapi/phase3-call-context-architecture.md` — **PROPOSAL, not approved**, answers all 8 required questions using Vapi's three-tier trust model + static parameters (server-merged, model-invisible, override-on-collision) as the trusted delivery channel; `CallSession` keyed by Vapi callId, one-time 256-bit binding code (hash-only, 5-min TTL), identity binds only via existing `src/lib/mail.ts` email verification or cookie-authenticated step-up, identity ops fail closed / discovery fails open as unclaimed, rejected-context matrix (expired/duplicate/replay/mismatch); scope lock: registration + identity + verification only — no demos/quotations/payments/activation; (c) `docs/agent-state/RATE-LIMIT-ASSESSMENT.md` — investigation confirmed NO shared solution (single in-process `checkRateLimit` Map, ~15 call sites, zero Redis/Upstash/KV in 79 deps), recommendation = Upstash Redis adapter behind the existing `checkRateLimit` signature (free tier 250MB + 500K cmds/mo; PAYG $0.20/100K; budget caps; `Map` fallback when unconfigured), implement Phase 6 or pre-rollout with explicit dependency approval — **no dependency added**. **STOPPED: Phase 3 waits for runtime verification + explicit architecture approval.**
15. **Option A runtime verification executed (2026-11-15):** user approved local-tunnel testing (no push/deploy). Environment: local Next.js dev server + cloudflared quick tunnel (ephemeral URL, never committed), `.env.local` gitignored with locally generated `VAPI_WEBHOOK_SECRET`, inert SMTP, dedicated `wallv_vapi_test` DB (via new `MONGODB_DB_NAME` override in `src/lib/mongodb.ts`, default unchanged). **HTTP-level results (all pass, `runtime-verification.md` §8):** auth 401/401/200 matrix; contract shape (flat-string `result` XOR `error`, toolCallId correlation, multi-call request, unknown-tool 200+error); duplicate delivery → byte-identical replay, exactly 1 DB row per id, no second audit line (idempotency proven at HTTP + DB + log level); all 3 tools executed live — `list_automation_categories` (A–J), `discover_automation` (dentist → Appointment Booking custom-development + Healthcare coordination requires-human top-ranked), `get_capability_status` (honest found:false); no secret leakage. **SDK verification (conditional-approval req. 1):** `@vapi-ai/web@3.1.0` `AssistantOverrides.variableValues` confirmed (api.d.ts L4901/L5101, vapi.d.ts L209) and already used by `useVapi.ts` L198–208 — Phase 3 reuses the existing call-start path. **Phase 3 doc:** all 8 conditional-approval requirements addressed (static-params confirmation, trusted injection chain, no-independent-authorization, never-in-logs/results rules, call-session CSRF/abuse/replay protections, browser/logged-in/anonymous/phone behavior matrix, email-alone-claims-nothing). Verification: tsc 0, lint 0, 17 suites / 259 tests green (post mongodb.ts change). **Remaining for sign-off:** user's Vapi Dashboard config (credential/tools/prompt/assistant at tunnel URL) + spoken T1–T5 conversation + Vapi webhook-log entries, then restore tool URLs to production value.

**Remaining (not code):** production `npm run seed:ai-tools` run (backup + preflight first — see §8), Vapi E2E verification (webhook transcript persistence + duration semantics), rate-limit behaviour on Vercel, **Stage 5 commit/push** (live "Talk to AI" CSP fix — authorized). **Production provider is now Vapi** (switched by the user after Stage 4 deploy; Dograh config retained and never removed).

## 6. Voice Integration State (verified 2026-11-12)

- **Dograh implementation files (present in restored code):**
  - `src/components/ai/voice-agent.tsx` (Dograh widget global types, `waitForDograhWidget`, `loadDograhScript`, `useDograh`)
  - `src/components/ai/voice-widget.tsx` (mounts `useDograh`, call-ended handling)
  - `src/components/ai/dograh-widget-loader.tsx`
  - `src/components/ai/inline-voice-panel.tsx`
  - `src/lib/dograh-widget.ts` (`resolveDograhWidgetUrl`, `validateDograhWidgetUrl`)
  - `src/lib/dograh-webhook.ts` (`authenticateDograhWebhook`, `validateDograhWebhookBody`)
  - `src/app/api/webhooks/dograh/route.ts` (webhook endpoint)
  - `src/models/dograh-webhook-event.ts`
  - `src/app/api/voice-agent/*` routes
  - `src/app/(website)/voice-agent/page.tsx`
  - `src/__tests__/dograh-widget.test.ts`, `src/scripts/test-voice-normalization.ts`
  - Dashboard voice settings: `src/app/dashboard/settings/page.tsx` (Dograh widget URL config)
- **Vapi state (verified 2026-11-12):** **NOT PRESENT** in restored source. `@vapi-ai/web` not in `package.json`; `src/lib/vapi-config.ts` absent; no Vapi components/hooks/routes/env refs in `src`.
- **Historical Vapi references (from replaced design era, commits on 2026-10-20/21):** `@vapi-ai/web@3.0.0`, `src/lib/vapi-config.ts`, `useVapi`, `NEXT_PUBLIC_VAPI_PUBLIC_KEY`, `VAPI_ASSISTANT_ID`, `VAPI_WEBHOOK_SECRET`.

## 7. Environment Variables (NAMES ONLY — never values)

- Core: `MONGODB_URI`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `JWT_SECRET`, `NEXT_PUBLIC_APP_URL`
- OAuth: `GOOGLE_CLIENT_ID/SECRET`, `FACEBOOK_CLIENT_ID/SECRET`, `GITHUB_CLIENT_ID/SECRET`, `LINKEDIN_CLIENT_ID/SECRET`
- Email: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`
- AI: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`
- Payments: `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`
- Cron: `CRON_SECRET`
- Analytics: `GA4_MEASUREMENT_ID`, `GA4_API_SECRET`, `GA4_PROPERTY_ID`, `GOOGLE_SERVICE_ACCOUNT_KEY`
- Voice: `DOGRAH_WEBHOOK_SECRET`, widget URL via DB settings (`voice.widgetUrl`); Vapi: `NEXT_PUBLIC_VAPI_PUBLIC_KEY` (**public** — inlined into browser bundle), `VAPI_ASSISTANT_ID`, `VAPI_WEBHOOK_SECRET`, `VAPI_WEBHOOK_HEADER` (optional, default `X-Vapi-Secret`), `VAPI_SERVER_URL` (optional) — **all server-only except the public key**; names documented in `.env.example`. `VAPI_API_KEY`/`VAPI_ORGANIZATION_ID` exist as getters but are unused by runtime code (deliberately not in `.env.example`).

## 8. Known Bugs / Unresolved Issues

- Vapi E2E untested: no Vapi credentials/env locally; webhook conversation-persistence scope is v1 (transcript only — no lead/inquiry/project pipeline until E2E approval). Webhook auth matches Vapi **only** with credential Header Name `X-Vapi-Secret`, Bearer prefix OFF, token = `VAPI_WEBHOOK_SECRET` (standard `Authorization: Bearer` form is NOT compatible as written).
- No local `.env` / `.env.local` present (only `.env.example`) — production DB seeding/verification requires administrator action.
- `call.duration` semantics (units/existence) unverified — do not rely on `durationSeconds` until E2E confirms it.
- **Seed hazard (deferred by decision):** `npm run seed:ai-tools` uses `$setOnInsert` for the 12 tool records (safe) but `$set` for categories/tags/providers/plans — a re-run overwrites admin edits and re-activates deactivated reference records; no dry-run; DB selection silently falls back to localhost when `MONGODB_URI` is unset. Requires its own controlled backup + URI preflight before any run.
- **Rate-limit store is process-local** (`Map` in `src/lib/security.ts`) — `checkRateLimit` gives per-instance protection only on Vercel (cold starts reset state); no Redis/Upstash/KV is configured anywhere in the project. Smallest safe next step (needs approval): Vercel middleware/edge throttling or an Upstash Redis limiter. Do NOT claim cross-instance protection until then.
- Pre-existing (not introduced): `runAgentWithTools` management-tool role filter is reset by the agentId DB-tool merge (affects authenticated staff flows only; visitor gate applied after the merge so it is unaffected).

## 9. Test / Build / Deploy Status

- `npx tsc --noEmit`: **clean** (exit 0, verified after Phase 2). `npm run lint`: exit 0 (warnings only, all pre-existing; none in changed files). `npm test`: **17 suites / 259 tests passing** (Phase 2 added `vapi-function-tools.test.ts` 28 + `automation-discovery.test.ts` 27 + 1 misroute case in `vapi-webhook-route.test.ts`; baseline before Phase 2 was 15/203). `npm run build`: **exit 0** (last run pre-Phase 2; robots/sitemap `MONGODB_URI` warnings are the known local no-`.env` condition).
- Vercel deployment: **Ready** (production) — unchanged; **no push/deploy** for Phase 1 docs or Phase 2 code. `origin/master` = `45d0428` (Stage 5 fix, pushed & deployed earlier under its own authorization); local `master` = `b155546` + uncommitted Phase 2.
- Live site: `https://www.wall-v.com` — responding (untouched).
- **NOT runtime-verified:** Phase 2 tool endpoint against a real Vapi `tool-calls` delivery (requires manual Vapi Dashboard tool creation + a real test call — see `docs/vapi/function-tools-setup.md` §6); webhook transcript persistence E2E; rate limiting in the actual Vercel deployment; Stage 5 browser retest.

## 10. Architectural Decisions / Constraints

- `next.config.ts`: security headers (CSP etc.), redirects, `eslint.ignoreDuringBuilds: true`.
- `vercel.json`: function maxDuration 30; crons.
- Never remove Dograh, delete its config, change production voice provider, push, or deploy without explicit approval.
- Preserve OpenRouter AI integration, CRM/inquiry workflows, auth/roles, MongoDB models, Socket.IO/notifications, capability/tool registry; no duplicates.
- Visitor capability access: default deny via `src/lib/capability-access.ts`; public allow-list = `get_service_info`, `get_company_info`, `create_inquiry`, `create_lead`, `create_project_request`; seeded AI tools are `draft` until an admin publishes (`ai-tools:publish`).
- Existing `GET /api/ai/request` (public service-catalog feed for the restored `/ai-capabilities` page) deliberately untouched; new `GET /api/ai/capabilities` is the audience-gated authorization view (distinct purpose, not a duplicate).
- Vapi public key is browser-visible by design: stored as `voice.vapiPublicKey` in `SiteSettings`, resolved DB → env (`NEXT_PUBLIC_VAPI_PUBLIC_KEY`), exposed only as `vapi.publicKey` in `/api/settings/public`. The webhook secret (`VAPI_WEBHOOK_SECRET`) is server-side env ONLY — never stored in DB, never an input in the dashboard, never returned by any API.

## 11. Exact Next Action Required to Resume

- **Current stop point (2026-11-15): Phase 2 complete → report delivered → STOPPED, awaiting user review + explicit approval before Phase 3.**
- Phase 2 state: implemented + locally tested (tsc 0, lint 0, 17 suites / 259 tests), **uncommitted**; Phase 1 report committed locally as `b155546`; `origin/master` = `45d0428` (Stage 5 fix). **No push, no deploy** (Phase 2 authorization forbids both).
- Resume sequence:
  1. User reviews the Phase 2 report against the authorization checklist (§6) → explicit approval.
  2. On approval: commit Phase 2 locally (source + tests + `docs/vapi/` + agent-state docs), then begin Phase 3 (signed call context, new/returning/logged-in identity handling, email verification) — never before.
  3. Manual Vapi Dashboard config (user): create the 3 Function tools per `docs/vapi/function-tools-setup.md` (Server URL, JSON schemas, `X-Vapi-Secret` credential), paste `docs/vapi/business-consultant-prompt.md` into the assistant, attach tools, run the manual verification checklist (real test call required — the Dashboard Test panel sends raw params, so a 400 there is expected).
- Phase-gated plan (each phase needs approval of the prior report): **P2 Function Tools (done, awaiting review)** → P3 identity/verification → P4 requirements + ProjectRequest + first demo → P5 authenticated approval/quotation/verified payment/activation + timeline → P6 CRM visibility/reliability/retries/audit/E2E regression.
- Unchanged earlier items: Vapi E2E transcript persistence + `duration` semantics; rate-limit behaviour on Vercel (process-local store — assess before public rollout, no unapproved dependency); provider stays Vapi per user's own switch (Dograh retained, never removed).
- Deferred (own controlled steps): production `npm run seed:ai-tools` — requires DB backup + URI preflight first (`$set` reference-collection overwrite hazard, §8).

---

# Wall-V — Project State Management + Dograh-to-Vapi Recovery (v1.0)

> **Classification:** Internal / Development
> **Status:** IN PROGRESS — Part A checkpoints being established; Part B audit in progress.
