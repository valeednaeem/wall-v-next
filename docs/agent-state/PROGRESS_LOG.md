# Wall-V — Agent Progress Log

> Chronological log of meaningful development events. Updated at every logical milestone.

## 2026-11-11 — Deployment of restored old-design version

- **Task:** User replaced working folder with older version (old design); requested GitHub + Vercel deployment to restore old looks.
- **Work:** Verified git (none), Vercel CLI (logged in as `valeednaeem`), gh CLI (logged in). Found GitHub repo `valeednaeem/wall-v-next`; Vercel project `wall-v-next` (prod `https://www.wall-v.com`).
- **Actions:** `git init -b master`; `git add .`; commit `ea4c093`; remote add origin; push (forced update) → OK. Vercel auto-deploy triggered → deployment `dpl_7aKsVpgBmRF6VDsDFJPxqw7sYr2y` → status **Ready**, build 5m 9s, aliases incl. `https://www.wall-v.com`.
- **Verification:** webfetch of `https://www.wall-v.com` → content OK (old-design UI).
- **Actions:** lint (warnings only), `tsc --noEmit` (clean).
- **State file:** created root `PROJECT_STATE.md`.

## 2026-11-12 — Recovery project kickoff (Part A + Part B)

- **Task:** Two-part controlled recovery: (1) persistent project-state checkpoints; (2) restore & configure Vapi to reproduce Dograh experience without replacing existing AI/CRM/inquiry/project workflows.
- **Work:** Verified `docs/` contains only `plans/` and `qa/` (no existing agent-state system). Created authoritative checkpoint docs under `docs/agent-state/`.
- **Audit discovery:** Restored old-design source contains **Dograh** implementation; **no Vapi references** in restored source (`src/**`). `@vapi-ai/web` absent from `package.json`; `src/lib/vapi-config.ts` absent; no `useVapi`; no Vapi env refs.
- **Historical Vapi refs** (from replaced-design commits `db0926a8`…`04099b07`, 2026-10-20/21): `@vapi-ai/web@3.0.0`, `src/lib/vapi-config.ts`, `useVapi`, `NEXT_PUBLIC_VAPI_PUBLIC_KEY`, `VAPI_ASSISTANT_ID`, `VAPI_WEBHOOK_SECRET`, `/api/webhooks/dograh`.

## 2026-11-12 — Checkpoint consolidation

- **Task:** Adopt `docs/agent-state/` structure per recovery spec; avoid duplicate state files.
- **Actions:** Created `docs/agent-state/PROJECT_STATE.md` (authoritative snapshot). Created `docs/agent-state/PROGRESS_LOG.md` and `docs/agent-state/NEXT_STEPS.md`.

## 2026-11-12 — Part A/B audit completion (voice recovery discovery)

- **Task:** Deep audit of Dograh implementation + Vapi recovery state.
- **Dograh audit (subagent, very thorough):**
  - Active restored voice stack = **Dograh** (widget, loader, inline panel, floating widget headless, webhook, voice API routes, settings, models, AI orchestrator).
  - Key files identified: `src/components/ai/{voice-agent,voice-widget,dograh-widget-loader,inline-voice-panel}.tsx`, `src/lib/{dograh-widget,dograh-webhook}.ts`, `src/app/api/webhooks/dograh/*`, `src/app/api/voice-agent/*`, `src/models/{dograh-webhook-event,conversation,agent,site-settings}.ts`, `src/app/dashboard/settings/page.tsx`, `src/app/api/settings/public/route.ts`, `src/lib/agent-tools.ts`, `src/lib/conversation-agent/*`, `src/lib/ai-execution-engine.ts`, `src/lib/capability-registry.ts`, `src/lib/agent-registry.ts`, `src/lib/ai-provider-adapter.ts`, `src/services/ai.ts`.
  - Webhook pipeline: rate limit (30/min/IP), fail-closed auth (`DOGRAH_WEBHOOK_SECRET`, header override `DOGRAH_WEBHOOK_HEADER` default `X-API-Key`, timing-safe compare), size cap 1MB, payload validation, dedup via `DograhWebhookEvent` (eventKey `workflow:<id>|session:<id>`), idempotency, conversation upsert, caller-info merge (callerInfo/context_variables + transcript regex), Lead/Inquiry/Client/ServicePrice/Budget/Project/Demo/Quote flow, `outcome:"project-created"`, preview email.
  - Voice APIs: `/api/voice-agent/{pre-call,call-ended,generate-demo,billing,check-account}`.
  - Welcome popup/suggestions, greeting, context (`setContext` client vars + `system_prompt`/`instructions`), status machine, mic delegated to Dograh widget.
- **Vapi audit (subagent, very thorough):**
  - **Vapi is ABSENT** in restored source; Dograh is the complete active provider.
  - No `@vapi-ai/*` deps, no `src/lib/vapi-config.ts`, no `useVapi`, no Vapi env/deps/config; `.env.example`, `vercel.json`, `next.config.ts` (CSP/CORS), `package-lock.json` all free of Vapi.
  - Historical artifacts (from replaced design era, commits `db0926a8…04099b07`): `@vapi-ai/web@3.0.0`, `src/lib/vapi-config.ts`, `useVapi`, envs `NEXT_PUBLIC_VAPI_PUBLIC_KEY`, `VAPI_ASSISTANT_ID`, `VAPI_WEBHOOK_SECRET`.
  - Those commits are **not resolvable** in current clone (history squashed during restore); only 2 commits exist locally (`ea4c093`, `2fcfb88`).
  - Official Vapi docs (docs.vapi.ai) key facts: `@vapi-ai/web` Web SDK (`new Vapi(key)`, `start(assistantId)`, events call-start/call-end/message/speech-*/error); HTML script `https://cdn.jsdelivr.net/gh/VapiAI/html-script-tag@latest/dist/assets/index.js` with `window.vapiSDK.run({apiKey, assistant, config})`; assistant `{firstMessage, model{provider,model,messages}, voice{provider,voiceId}}` (publish required); server URL protocol `{message:{type,call...}}`, `assistant-request` <7.5s, tool-calls respond `{results:[{name,toolCallId,result}]}`, end-of-call-report `artifact{recording,transcript,messages}` + structured outputs, transcripts final via `transcript[transcriptType="final"]`, dynamic vars `{{var}}`/`assistantOverrides.variableValues`, personalization via phone→server→assistant-request→variableValues, server auth via credentialId (Bearer/`X-Vapi-Secret`/HMAC/OAuth2).

## 2026-11-12 — Phase 1–3 status

- Phase 1 (checkpoints): DONE (docs/agent-state created; root PROJECT_STATE.md migrated/removed).
- Phase 2 (audit): DONE (Dograh deep audit + Vapi recovery assessment).
- Phase 3 (Vapi docs research + mapping): DONE (official-docs facts gathered; mapping table produced).
- Phase 4 (Vapi implementation): IN PROGRESS — Vapi config layer + useVapi hook implemented (see entries below).

## 2026-11-12 — Phase 4 implementation start (Vapi config + hook)

- Task: Phase 4 — recover Vapi configuration and browser integration.
- Actions:
  - Installed `@vapi-ai/web@^3.1.0` (npm resolved `^3.0.0` → `3.1.0`; latest published version; SDK engine node>=22.14.0 satisfied by node v24).
  - Created `src/lib/vapi-config.ts`: Vapi env names (`NEXT_PUBLIC_VAPI_PUBLIC_KEY`, `VAPI_ASSISTANT_ID`, `VAPI_WEBHOOK_SECRET`, `VAPI_API_KEY`, `VAPI_ORGANIZATION_ID`, `VAPI_SERVER_URL`), `resolveVapiConfig`, getters, `createVapiClient`, `isVapiConfigured`.
  - Created `src/hooks/useVapi.ts`: `useVapi` hook mirroring `useDograh` surface (status/duration/error/isConfigured/startCall/endCall + callbacks); subscribes to Vapi SDK events (`call-start`, `call-start-success`, `call-start-failed`, `call-end`, `error`); status machine idle→connecting→connected→failed; `startCall(context)` maps context → `assistantOverrides` (`systemPrompt`, `firstMessage`, `variableValues`) and calls `client.start(assistantId, assistantOverrides)`; module-level Vapi client singleton.
- Verification: `npx tsc --noEmit` clean; `npm run lint` warnings only (pre-existing).

## 2026-11-12 — Phase 4 fix

- Fixed TS2353: `client.start(assistantId, assistantOverrides)` — overrides passed directly as the second parameter (not wrapped).

## 2026-11-12 — Phase 4 status

- Phase 4 (Vapi config + browser hook): IMPLEMENTED; typecheck + lint clean. Widget UI wiring (floating/inline Vapi widgets) remains for Phase 6 (dashboard/provider management) and later phases.
- Production provider remains **Dograh** (no switch performed — migration approval pending).

## 2026-11-12 — Phase 2 (new brief): Vapi admin dashboard controls — commit `4ffe6c9`

- **Task:** Admin can see/configure Vapi + provider management without disturbing Dograh.
- **Actions (10 files):**
  - Settings voice tab: Dograh/Vapi provider selector, configuration-health checklist (public key, assistant ID, webhook secret, server URL), Vapi config card (assistant ID, first message, system prompt) persisted as key-value `SiteSettings` (`voice.*` keys — no migration needed).
  - New `GET /api/voice/status` (admin-only): non-secret health for both providers (Dograh widget URL, Vapi env/config presence).
  - `GET /api/settings/public` exposes `voice.provider` + non-secret `vapi` block (`assistantId`, `publicKeyConfigured`, `firstMessage`).
  - **Provider gating:** `DograhWidgetLoader` never loads the Dograh script when `provider==="vapi"`; `FloatingVoiceWidget` only initializes `useDograh` when settings confirm `provider==="dograh"` (also waits for settings load — no premature init) and returns null for Vapi; new `VapiWidget` (`src/components/ai/vapi-widget.tsx`, uses `useVapi`) mounted in `(website)/layout.tsx`, renders only when provider=vapi + enabled + publicKey configured.
  - New `POST /api/webhooks/vapi` (+ `src/lib/vapi-webhook.ts`): mirrors Dograh security posture (30/min/IP rate limit, fail-closed secret auth — Bearer/X-Vapi-Secret/HMAC, 1MB size caps, payload validation, event extraction, idempotent by call ID). **v1 scope:** persists `end-of-call-report` transcripts/summaries to `Conversation` (sessionId `vapi_<callId>`); transient events acknowledged. Dograh's lead/inquiry/client/project auto-creation pipeline deliberately NOT mirrored — activates only after Vapi E2E approval.
  - `Conversation.voiceAgent` gains additive optional `vapiCallId`/`vapiAssistantId` (interface + schema; strict mode requires both).
- **Verification:** `npx tsc --noEmit` clean; `npm run lint` warnings only (pre-existing: img/alt in settings logo section, unused `getStatusLabel`).
- **Constraint honored:** production voice provider stays Dograh; selecting Vapi never initializes Dograh scripts; no push.

## 2026-11-12 — Phase 3 (new brief): AI Tools page populated — commit `53a82d8`

- **Task:** Dashboard `/dashboard/ai-tools/tools` empty in production (likely missing seed) — populate without duplicating records or auto-publishing.
- **Root cause:** `src/scripts/seed-ai-tools.ts` seeded categories/tags/providers/plans but **never created `AITool` records**.
- **Actions:**
  - Seed extended with 12 curated `AITool` starter records (Content Writer, Blog Outline Generator, Image Prompt Studio, Code Assistant, SEO Meta Optimizer, Document Summarizer, Email Campaign Writer, Social Post Generator, Voice Script Writer, Workflow Automation Planner, Business Name Brainstorm, Research Synthesizer) — `updateOne({slug}, {$setOnInsert}, {upsert:true})`: re-runs never duplicate (slug unique) and **never overwrite admin edits**; `status:"draft"` so nothing appears publicly (`/api/tools` filters `status:"published"`); publish remains a permission-gated admin action (`ai-tools:publish` bulk gate); categories/tags/providers linked by slug lookup with warnings when missing; aiConfig references provider doc + model name only — **no secrets**.
  - Tools list page diagnostics: distinguishes 401 (session expired) / 403 (missing `ai-tools:view`) / API unreachable (Retry) from genuinely-empty (seed guidance + "Add your first tool" + Refresh) and filtered-empty (clear-filters hint) — previously all showed a misleading "No tools found."
- **Verification:** tsc clean; lint warnings pre-existing only.

## 2026-11-12 — Phase 4 (new brief): public visitor capability access — commit `36846ec`

- **Task:** Visitors may use only explicitly approved public capabilities; internal tools/private data protected.
- **Security findings (pre-fix):**
  - `/api/ai/execute` (public sales chatbot) → orchestrator offered **all** tools to the model regardless of role; `TOOL_MAP` handlers (`lookup_user`, `create_user`, `create_invoice`, `create_notification`, `delegate_to_agent`, …) executed **with no role check** — anonymous callers could probe user accounts (other users' data), create invoices, spam notifications.
  - `/api/ai/unified-chat` (also anonymous-allowed) → `runAgentWithTools` only filtered management tools `if (userRole)` — **visitors got the full internal toolset** (`get_projects`, `get_clients`, `get_invoices`, `get_quotes`, `update_project`, content tools, …) and the agentId DB-tool merge even reset the filtered list.
  - Management tools (blog/product/SEO/security/logging) enforce RBAC internally — safe; `admin-master-chat` route is cookie-auth + ADMIN_ROLES gated — safe.
- **Actions:**
  - New `src/lib/capability-access.ts` — central public/client/staff policy, **default deny** for anonymous; explicit `PUBLIC_ASSISTANT_TOOLS` allow-list spanning BOTH executors: `get_service_info`, `get_company_info`, `create_inquiry`, `create_lead`, `create_project_request` (read-only public info + contact intake; reads no other user's data). Registry audience derives from existing `capability-registry` `requiresAuth`/`minUserRole` (no duplicate registry); `toPublicCapabilityView` omits `requiredTools`/`requiredSkills`/`minUserRole`/`requestTypes`.
  - New `GET /api/ai/capabilities` — audience-filtered discovery (anonymous → only `requiresAuth:false` registry entries `sales`/`support`; authenticated → role-appropriate). Distinct purpose from existing `GET /api/ai/request` (the restored public *service catalog* page feed — deliberately untouched).
  - Defense in depth, both layers: tools **never offered** to the model for visitors (orchestrator filter after DB-tool assembly; `runAgentWithTools` filter after the agentId merge) AND execution re-checked centrally at the top of `executeConversationTool` and `executeTool` (covers LLM tool-calls, deterministic plan steps, content/management fallbacks, all entry points). Adapter safely omits `tools` when empty.
  - Authenticated callers keep existing behavior (management RBAC internal) — no staff/dashboard regression.
- **Verification:** `npx tsc --noEmit` clean; `npm run lint` warnings only (all pre-existing); **`npm test` → 7 suites / 81 tests all passing**.

## 2026-11-12 — Milestone checkpoint (all four brief phases complete, local only)

- Commits on local `master` (NOT pushed — push to `master` auto-deploys Vercel): `247a2c8` (checkpoints), `88f0a3b` (Vapi config+hook), `4ffe6c9` (Phase 2 admin controls), `53a82d8` (Phase 3 AI Tools), `36846ec` (Phase 4 capability access) — **5 ahead of `origin/master`**.
- Working tree clean. Production DB seed + Vapi env/E2E remain manual (no local `.env`/`MONGODB_URI`).

## 2026-11-12 — State docs + policy regression suite (commits `b5ec2dd`, `ae9ea13`)

- `b5ec2dd` docs(agent-state): checkpoint Phases 2-4 completion and resume point.
- `ae9ea13` test(ai): 13-test capability access policy suite (`src/__tests__/capability-access.test.ts`).
- Local `master` reached **7 ahead of `origin/master`**, clean fast-forward, working tree clean.

## 2026-11-12 — Read-only pre-production safety audit (user-ordered)

- **Mode:** STRICT READ-ONLY (no writes, no seed, no push, no deploy). Verified facts:
  - **Git:** `master` @ `ae9ea13`, 7 local commits; `origin/master` = `2fcfb88` = merge-base → **0 behind / 7 ahead, clean fast-forward**; remote `https://github.com/valeednaeem/wall-v-next.git` (no credentials embedded), default branch `master`; single author; push auto-deploys Vercel (documented + historically observed).
  - **AI Tools architecture:** no generic `Tool` model exists. **AITool** = visitor-facing marketplace catalogue with its OWN guarded execute pipeline (`/api/tools/[slug]/execute`: published-only, zod input cap, 5/min per IP, plan/credit checks, `AIToolExecution` persistence). **AgentTool** = DB tool registry for agents (RBAC'd `/api/agents/tools`), plus hardcoded conversation tools and `CAPABILITY_REGISTRY` (routing, not a tool store). **Intentionally separated layers — no duplicate registry**, no misleading dashboard UI (zero assistant-execution claims on the AI Tools page).
  - **Capability trace:** public `sales` capability requires exactly `create_inquiry`+`create_lead` (⊆ allow-list); `support` requires none; `GET /api/ai/request` omits `requiredTools`/`minUserRole`; `validateToolArgs` enforces required fields + 1000-char caps; `create_project_request` creates `ProjectRequest` (status `collecting`), never an active Project.
  - **Seed safety:** tool records use `$setOnInsert` (never overwrite, never duplicate, always draft) BUT categories/tags/providers/plans use `$set` — a re-run overwrites admin edits (names, provider model lists, plan prices) and re-activates deactivated reference records. No dry-run; DB selection = `MONGODB_URI` else silent localhost fallback (host not echoed). **Backup + preflight required before any run** (deferred by user decision).
  - **Vapi config:** browser gets only `NEXT_PUBLIC_VAPI_PUBLIC_KEY` (+ assistantId/firstMessage via `/api/settings/public`); `/api/voice/status` admin-gated booleans only; webhook auth matches Vapi credentials **only when configured as Header Name `X-Vapi-Secret`, Bearer prefix OFF, token = `VAPI_WEBHOOK_SECRET`** (standard `Authorization: Bearer` form NOT compatible as written). No phone number needed for the browser Web SDK test.
- **Gaps found (→ approved as fixes a/b):**
  1. Extractor read only `message.call.artifact`, but official Vapi docs place `artifact`/`endedReason` at the **message level** → transcripts could persist **empty** (silent data loss).
  2. `/api/ai/execute` and `/api/ai/unified-chat` had **no rate limits** (siblings: chat 20/min, assist 30/min) → anonymous LLM cost + inquiry/email spam exposure (pre-existing in production, not introduced by the 7 commits).
  3. `checkRateLimit` store = **process-local `Map`** (no Redis/Upstash/KV anywhere in the project) → per-instance protection only on Vercel.
- **User decision table:** fix (a) webhook payload = Required; fix (b) rate limits = Required before promotion; seed `$set` = Defer (own backup+preflight); `.env.example` = include if convenient; seed host logging = Defer; duration semantics = verify during E2E.

## 2026-11-12 — Fix A: Vapi webhook payload compatibility — commit `e2cad86`

- **Changes:** `src/lib/vapi-webhook.ts` (extractor reads `message.artifact`/`message.transcript`/`message.endedReason` FIRST with `call.artifact`/`call.endedReason` fallback; new `artifactPresent` flag), `src/app/api/webhooks/vapi/route.ts` (content check + `voiceAgent.transcriptPersisted` marker; missing-artifact deliveries persist call metadata but respond `success:false, incomplete:true, diagnostic:"missing_transcript_artifact"` — never claim success — plus sanitized console + SecurityEvent diagnostic containing only event key/reason/artifact presence), `src/models/conversation.ts` (additive `voiceAgent.transcriptPersisted?: boolean`), `.env.example` (Vapi env names, public vs server-only; unused `VAPI_API_KEY`/`VAPI_ORGANIZATION_ID` deliberately NOT listed).
- **Preserved:** auth (fail-closed 503/401), 30/min/IP rate limit, 1MB size caps, payload validation, idempotency (duplicate-with-content = no-op; empty retry NEVER overwrites a valid transcript; incomplete deliveries ARE fillable by retry), safe logging (no secrets/content in diagnostics).
- **Tests:** 30 new (`vapi-webhook.test.ts` 16: message-level artifact, call-level fallback, message-level endedReason, missing artifact, auth/invalid-payload/key; `vapi-webhook-route.test.ts` 14: both payload shapes, transient ack, duplicate, empty-retry-no-clobber, retry-after-incomplete, missing-artifact diagnostic + no-false-success + sanitized output, 503/401/400s/429).

## 2026-11-12 — Fix B: staff-aware rate limits on public AI endpoints — commit `104f9c5`

- **Changes:** `src/app/api/ai/execute/route.ts` (10/min anonymous, 30/min authenticated) and `src/app/api/ai/unified-chat/route.ts` (15/min anonymous, 30/min authenticated), both via existing `checkRateLimit`/`getClientIp` from `@/lib/security`; keys `ai-execute:<userId|ip>` / `ai-unified:<userId|ip>` so authenticated staff get a per-user quota never shared with the anonymous IP quota; consistent 429 body `{error, retryAfterSeconds}` + `Retry-After` header; enforced after `getAuthUser` but BEFORE body parsing, LLM calls, tool execution, inquiry/lead creation, and email sending.
- **Store honesty:** the helper is a **process-local `Map`** — per-instance protection only on Vercel; no shared production store is configured anywhere in the repo (no Redis/Upstash/KV dependency). Documented in code; smallest safe next step (not implemented, needs approval): Vercel edge/middleware throttling or an Upstash Redis rate limiter.
- **Tests:** 7 new (`ai-endpoint-rate-limit.test.ts`, real store): anonymous within/over limit per endpoint, staff separate quota (IP exhausted → staff still allowed; staff 30/min own cap), rejection-before-execution (mock call counts unchanged on 429), 429 shape (status + body + Retry-After), per-endpoint quota isolation.
- **Verification:** `npx tsc --noEmit` exit 0; `npm test` **11 suites / 131 tests passing** (+37 new); `npm run lint` exit 0 (only pre-existing warnings; no new warnings in changed files).

## 2026-11-12 — Pre-deployment webhook fixes F-5/F-1 + approved preview push (commits `6756181`, `de02ed5`)

- **F-5 (`6756181`):** stored Vapi conversation summaries protected from empty webhook retries (summary guard — an empty retry never clobbers a valid stored summary).
- **F-1 (`de02ed5`):** new `VapiWebhookEvent` model with unique `eventKey` (mirrors Dograh's `DograhWebhookEvent` idempotency) — claim-before-upsert prevents duplicate conversation writes under concurrent/retried deliveries; deliberately NO unique index on `Conversation.sessionId`.
- **Verification:** `tsc` 0, lint 0, **142 tests / 11 suites**, `npm run build` exit 0; secrets/design scan clean.
- **Push (user-approved):** `git switch -c deploy/pre-vapi` + `git push -u origin deploy/pre-vapi` → `origin/deploy/pre-vapi` = `de02ed5` (Vercel **Preview** only). **`origin/master` untouched at `2fcfb88` — production not deployed.**

## 2026-11-13 — General Settings → Voice Agent Configuration (Vapi alongside Dograh) — commits `0ec7430` (code) + `d0e71c4` (docs)

- **User report:** Vapi Voice Agent options not visible in Dashboard → General Settings (brief required inspecting first, not trusting prior reports).
- **Root causes found by inspection:**
  1. Production `origin/master` (`2fcfb88`) predates ALL Vapi UI — controls exist only in local commits / the `deploy/pre-vapi` preview.
  2. Health checklist + webhook URL were keyed to the **saved** `voiceStatus.provider` — with Dograh saved (production default), clicking the Vapi card still rendered Dograh items; Vapi health/webhook endpoint never appeared (primary "controls not appearing" defect).
  3. Vapi config card only rendered after clicking the Vapi card, and its inner controls were hidden entirely when `voice.enabled` was false (empty card header).
  4. Section named "Voice Agent Provider" (brief requires **Voice Agent Configuration**); cards labeled "Dograh"/"Vapi" (required "Dograh Agent"/"Vapi Voice Agent"); no Public API Key input; no explicit configuration-status line.
- **UI (`src/app/dashboard/settings/page.tsx`):** section renamed **Voice Agent Configuration**; provider cards **Dograh Agent** / **Vapi Voice Agent**; active-(saved)-provider indicator + pending-selection note ("applies when you save"); checklist + webhook URL now keyed to the **selected** provider; Vapi card gains: masked `vapiPublicKey` input (existing `SecretInput`, show/hide), configuration-status badge (Configured/Missing/Error), read-only webhook endpoint, webhook-auth status (boolean only — secret stays server-side via `VAPI_WEBHOOK_SECRET` env, never an input, never returned); controls render when selected even while disabled (amber note); save validation requires Assistant ID AND resolved public key (dashboard input or env) when provider=vapi && enabled; "Test configuration" validates the selected provider. Dograh section untouched.
- **API:** `/api/voice/status` + `/api/settings/public` resolve the public key as DB `voice.vapiPublicKey` → env fallback; public projection adds `vapi.publicKey` (public by design — required by the browser SDK) and fixes `publicKeyConfigured`; webhook secret / `VAPI_API_KEY` / organization id never projected. `/api/settings/general` unchanged (generic key-value PUT persists the new field).
- **Runtime wiring:** `useVapi` gains optional `publicKey` prop (env fallback; client recreated if the key changes); `VapiWidget` passes `settings.vapi.publicKey`. Production provider remains **Dograh**; no dual-provider init; Dograh fallback untouched; no `VAPI_API_KEY` introduced.
- **Tests:** +29 — `voice-settings-api.test.ts` (14: role matrix 401/403/200 for admin + super-admin across all three routes, DB public-key fallback, missing-config diagnostic, PUT persistence of `voice.provider`/`voice.vapiPublicKey`, reload-verify, and no-secret serialization — webhook secret/apiKey/organizationId never appear in any response) and `general-settings-voice-ui.test.tsx` (15: section + both provider options, Vapi controls appear on select despite saved=Dograh (regression guard), masked key + show/hide, no webhook-secret input anywhere, active-provider indicator, save blocked on missing key, PUT body carries provider + public key, Test configuration, Dograh controls intact).
- **Test infra:** new `tsconfig.jest.json` (extends `tsconfig.json`, `jsx: "react-jsx"`) + `jest.config.js` points ts-jest at it — required because `tsconfig.json` uses `jsx: "preserve"` (Next.js), which left raw JSX under jest (first `.tsx` test suite in the repo).
- **Verification:** `npx tsc --noEmit` exit 0; `npm run lint` exit 0 (pre-existing warnings only, none in changed files); `npm test` **13 suites / 171 tests passing** (+29 new); `npm run build` exit 0.

## 2026-11-14 — Stage 4: CRITICAL public Talk to Agent provider routing (Dograh → Vapi recovery) — commit `64df936`

- **Brief:** restore missing dashboard Vapi controls AND make the public Talk to Agent use the provider selected in Admin Settings — no silent Dograh fallback when Vapi is selected.
- **Root causes (by inspection, not prior reports):**
  1. **Missing Vapi options (admin):** production `origin/master` (`2fcfb88`) predates ALL Vapi UI — controls exist only in local commits (Stage 3, `0ec7430`). Locally the controls were already present; labels were "Dograh Agent" (brief requires "Dograh Voice Agent").
  2. **Talk to Agent → Dograh/broken:** `InlineVoicePanel` (/voice-agent page — the "Talk to Wall-V AI" panel) was **Dograh-only with no provider gating**: with Vapi selected the Dograh script is never injected (loader correctly skips it), so the panel hung on "Loading voice agent…" forever. Additionally, with Vapi selected but unconfigured every widget returned `null` → **silent dead widget** and the required error never appeared; `VapiWidget` gated only on the public key (missing assistant ID → click threw to console only); the public `vapi` block had no combined `configured` flag.
- **Changes:**
  - `src/components/ai/inline-voice-panel.tsx`: fetches provider + Vapi config from `/api/settings/public`; Dograh path unchanged (gated `enabled: provider==="dograh"`); new Vapi path via `useVapi` (public key + assistant ID) with loading/connecting/connected/failed states, duration, mic-permission hint, in-UI `startCall` error surfacing; selected-but-unconfigured → exact error `VAPI_NOT_CONFIGURED_MESSAGE` with missing-piece detail (no values exposed); fetch failure falls back to historical Dograh defaults; voice disabled → unavailable notice.
  - `src/components/ai/vapi-widget.tsx`: renders required error alert when provider=vapi && enabled && unconfigured (derives `configured` from server flag with legacy-shape fallback); `startCall` failures shown in-UI (combined with hook error); three-layer gating preserved; Dograh never imported.
  - `src/app/api/settings/public/route.ts`: `vapi.assistantIdConfigured` + combined non-secret `vapi.configured` (publicKey && assistantId, DB→env fallbacks) for widget gating.
  - `src/lib/vapi-config.ts`: `VAPI_NOT_CONFIGURED_MESSAGE` constant (exact required string).
  - `src/app/dashboard/settings/page.tsx`: cards/indicator renamed **Dograh Voice Agent** / **Vapi Voice Agent**; header copy now states Dograh stays installed but is never an automatic fallback when Vapi is selected; "Test configuration" → **Validate Configuration** (genuine — hits `/api/voice/status`).
- **Audit results:** all three Dograh init entry points now gated (`dograh-widget-loader`, `voice-widget`, `inline-voice-panel`). Env audit: `NEXT_PUBLIC_VAPI_PUBLIC_KEY` (build-time inlined; optional if DB key saved), `VAPI_ASSISTANT_ID` (optional if DB assistant saved), `VAPI_WEBHOOK_SECRET` (required, server-only), `VAPI_SERVER_URL` (optional, falls back to `NEXT_PUBLIC_APP_URL`), `VAPI_WEBHOOK_HEADER` (optional, default `X-Vapi-Secret`); `VAPI_API_KEY`/`VAPI_ORGANIZATION_ID` declared but unused by runtime — never to be exposed. `normalizeVoiceProvider` / `resolvePublicVoiceVapiConfig` do not exist (verified). Webhook re-verified: fail-closed `authenticateVapiWebhook`, rate limit, size caps, `eventKey` idempotency, message-level + call-level transcript fallback, F-5/F-1 applied. Permissions re-verified: sidebar `settings:manage`, API `ALLOWED_ROLES=["super-admin","admin","manager"]` (401/403 tests), admin has settings trio.
- **Tests:** new `voice-provider-routing.test.tsx` (12: Dograh-only init, Vapi-only init + start() args, no Dograh fallback on Vapi unconfigured ×3 paths, missing public key diagnostic, missing assistant ID diagnostic, disabled voice, legacy response shape, layout combination, fetch-failure default) + 2 new public-projection `configured` tests + label updates in the settings UI suite. **Verification:** `npx tsc --noEmit` exit 0; `npm test` **14 suites / 186 tests passing** (+15); `npm run lint` exit 0 (pre-existing warnings only); `npm run build` exit 0 (387 pages; robots/sitemap `MONGODB_URI` warnings = known local no-`.env` condition).
- **Restrictions honored:** no push, no deploy, no provider switch, no seed run, no unrelated changes, Dograh intact. **STOPPED after the 13-item report — awaiting approval.** (Later approved: `64df936` + `13c6a9a` pushed to `origin/master` and deployed to Vercel Production; post-deploy verified `provider:"vapi"`, `vapi.configured:true`, `POST /api/webhooks/vapi` no-cred → 401, SECRET_LEAK=false.)

---

## 2026-11-15 — Stage 5: live Vapi call error fix (CSP + error surfacing + invalid override)

- **Report:** after Stage 4 deploy (`13c6a9a`) + user's own Vapi/Vercel config (provider=vapi, `configured:true` live, webhook 401 confirmed), user reported: *"i am getting vapi voice call error on my screen when I click on the 'Talk to ai' button"*.
- **Root causes (found by inspecting the installed SDK + our config — three independent defects):**
  1. **CSP blocked the entire Vapi call path (primary).** `next.config.ts` `connect-src` listed zero Vapi/Daily hosts and `script-src` lacked Daily's bundle host. Verified against `@vapi-ai/web` v3.1.0: `start()` POSTs to `https://api.vapi.ai` (`callControllerCreateWebCall`; `client.baseUrl` default) and runs on `@daily-co/daily-js` 0.94, which runtime-loads `https://c.daily.co/call-machine/versioned/0.94.0/static/call-machine-object-bundle.js` and connects over Daily's allowed base domains (`daily.co`, `dailywebrtc.com`, `dailywebrtc.net`) + bundled Sentry (`*.ingest.sentry.io`). The browser refused every one → the SDK emitted an error payload → the widget showed a failure.
  2. **Error surfacing hid the real reason.** `useVapi.ts` `handleError` used `err instanceof Error ? err.message : "Vapi voice call error."`, but the SDK's `error` events carry plain objects (`{ type, stage, error: { message, name, stack } }` via `serializeError`) — never `Error` instances — so every failure collapsed to the generic string. `call-start-failed` had the same weakness (`event.error` typed string, object at runtime).
  3. **Invalid `assistantOverrides.systemPrompt`.** `useVapi.startCall` sent `systemPrompt` in the overrides; verified against the SDK's generated `api.ts` `AssistantOverrides` (line 9048) — the field does NOT exist (only `firstMessage`, `variableValues`, `model`, `voice`, `transcriber`, …). Vapi rejects/strips it.
- **Changes:**
  - `next.config.ts`: `script-src` += `https://c.daily.co https://*.daily.co https://*.dailywebrtc.com https://*.dailywebrtc.net blob:`; `connect-src` += `https://api.vapi.ai https://c.daily.co https://*.daily.co wss://*.daily.co` + Daily base domains (https+wss) + `https://*.ingest.sentry.io`; NEW `worker-src 'self' blob:` and `media-src 'self' blob: mediastream:` (Daily audio workers + remote tracks). Every Dograh entry retained; no secrets in any header.
  - `src/hooks/useVapi.ts`: new exported `extractVapiErrorMessage(err, fallback)` handling Error / string / `{message}` / nested `{error:{message}}` / `{error:"…"}` / stage-only payloads (generic fallback only when nothing is recoverable); used by `handleError` AND `handleCallStartFailed`. Removed `systemPrompt` from `VapiCallContextInput` and from the overrides object (documented: the prompt lives on the Vapi assistant).
  - `src/components/ai/vapi-widget.tsx`, `src/components/ai/inline-voice-panel.tsx`: catch handlers use `extractVapiErrorMessage`; no longer pass `systemPrompt` (Dograh's `systemPromptRef`/`setContext` path untouched).
  - `src/app/dashboard/settings/page.tsx`: systemPrompt hint corrected — was "Passed to Vapi as `assistantOverrides.systemPrompt`"; now states Dograh gets it as `system_prompt` context and Vapi requires the prompt to be configured on the Vapi assistant itself.
- **Tests:** new `src/__tests__/vapi-live-call-fix.test.ts` (**17 tests**): CSP guard (`api.vapi.ai` in connect-src; `c.daily.co`/`*.daily.co` in script+connect; `wss://*.daily.co`; `worker-src`/`media-src` blob+mediastream; every Dograh entry retained; `default-src 'self'`; `microphone=(self)`; no secrets in headers) + extraction matrix (Error, string, nested SDK payload, flat error, stage-only never silent, junk → fallback, whitespace, trimming).
- **Verification:** `npx tsc --noEmit` exit 0; `npm test` **15 suites / 203 tests passing** (+17); `npm run lint` exit 0 (pre-existing warnings only, none in touched files); `npm run build` exit 0.
- **Restrictions honored:** Dograh intact, no seed run, no webhook-auth change, no secrets logged/returned. Deploy of this fix cycle authorized by the user (retest requested after deployment).

---

*End of log entries for this session.*

---

## 2026-11-15 — Phase 1 APPROVED + Phase 2 implemented: Vapi Function Tools & AI Business Consultant (local, uncommitted)

- **Approval:** Phase 1 report (`PHASE1-VOICE-TO-PROJECT-RECOVERY.md`, commit `b155546`) reviewed and **APPROVED**; Phase 2 authorized alone under the controlled phase-gate (P3–P6 each require review + explicit approval). Phase-gated plan confirmed: P2 Function Tools → P3 signed identity → P4 requirements/demo → P5 approval/quotation/payment → P6 CRM/reliability.
- **Contract pinned from official Vapi docs** (docs.vapi.ai/tools, /server-url/events, /tools/custom-tools): `tool-calls` request carries `message.toolCallList[].id/function.name/function.arguments`; response MUST be `{results:[{name?, toolCallId, result|error}]}` with HTTP 200; flat strings; `result` XOR `error`; tool-level failures go in `error`, never in status codes.
- **Architecture decision (documented in code + `docs/vapi/function-tools-setup.md`):** DEDICATED Function Tool endpoint `POST /api/vapi/tools`, separate from `/api/webhooks/vapi` — different response contracts (`{results}` vs `{success}` acks), own idempotency key (`vapi:tool:<toolCallId>`), own rate-limit key (`vapi:tools:<ip>` 60/min), zero risk to the proven F-1/F-5 end-of-call logic. Main webhook gained a defensive branch that answers misrouted `tool-calls` deliveries with per-call config-error entries (200 + contract shape, never executes tools, no DB writes).
- **New server-side tool system (`src/lib/vapi-tools/`):**
  - `types.ts` — availability states (`operational | requires-configuration | requires-human | requires-external-subscription | custom-development | unsupported-restricted`), visitor intents, tool definitions, execution outcomes.
  - `automation-catalog.ts` — categories **A–J** (customer communication, sales/CRM, marketing, business operations incl. finance workflows + internal operations, HR, education, e-commerce, AI systems, websites/software, industry-specific), industry/profession alias normalization, **~60 grounded opportunities** each with problem / how-it-works / integrations / customer input / availability + note / keywords / intent filters; honest `unsupported-restricted` entry for regulated professional decisions.
  - `discovery.ts` — pure ranking engine (score ≥4 filter, top-5, profession/industry fit + keyword match + intent + readiness tiebreak, `missingDiscovery` for the next natural question, personal-intent exclusion of business-only opportunities, honest starter fallback).
  - `registry.ts` — **3 read-only tools** (`list_automation_categories`, `discover_automation`, `get_capability_status`) with strict Zod validators (strict objects, 300-char strings, max 10 list items, enums) + matching OpenAI JSON Schemas; `READ_ONLY_TOOL_NAMES` freeze; no tool accepts user/account/project ids or email.
  - `executor.ts` — default-deny registry lookup, Zod validation before execution, 8s timeout, 8000-char result cap, sanitized errors (no stack/DB internals to the model), sanitized audit line (tool name/outcome/duration/call id — never arguments).
- **Endpoint security chain (`src/app/api/vapi/tools/route.ts`):** rate limit → fail-closed auth (503 unconfigured / 401 mismatch) → 1MB caps → JSON validation → `tool-calls` type check → `extractVapiToolCalls` structural validation (max 8 entries, dup-id reject, JSON-string args parsing) → per-`toolCallId` claim on `VapiWebhookEvent` (new `result` field for stored-result replay; in-flight duplicate → "already in progress"; failed/incomplete/stale rows reclaimable) → execute → store outcome → **always HTTP 200 `{results}`** for tool-level outcomes; outer catch → 500 (infrastructure only) so Vapi can retry.
- **Docs:** `docs/vapi/business-consultant-prompt.md` (full AI Business Consultant system prompt — intent paths, discovery flow, availability honesty rules, hard boundaries: no account/demo/payment claims, no identity trust, no regulated decisions) + `docs/vapi/function-tools-setup.md` (architecture table, exact tool JSON schemas for the Vapi dashboard, assistant wiring, `X-Vapi-Secret` auth notes, manual verification checklist, known limitations).
- **Tests:** new `vapi-function-tools.test.ts` (**28 tests**: auth 503/401, rate limit 429, payload validation 400s, contract-shape helper enforcing HTTP 200 + one entry per toolCallId + flat-string result XOR error, default-deny unknown tool, missing/wrong/extra args incl. identity-claim rejection, multi-call requests, JSON-string args, idempotency replay/in-flight/reclaim/error-replay, no-secret/no-internal-id/no-argument-leak checks, Phase 2 registry freeze with write-verb ban, executor timeout/throw/cap) + new `automation-discovery.test.ts` (**27 tests**: categories A–J + brief keyword coverage, catalog grounding + all 6 availability states, profession-specific ranking for realtor/doctor/recruiter/accountant/restaurant-owner, challenge ranking invoice→top-3 and cart-recovery→top-3, personal/startup/software-project intent paths, missingDiscovery full/empty, findOpportunity, regulated-decisions refusal, output hygiene) + 1 new misrouted-`tool-calls` case in `vapi-webhook-route.test.ts` (200 + per-call error entries, zero Conversation/event writes).
- **Bug found & fixed by the new tests:** `discovery.ts` `normalizeText` received nested arrays (challenges/goals/currentSystems are already `string[]`) so keyword matching never fired — flattened input; invoice/cart ranking tests now prove keyword scoring works.
- **Verification:** `npx tsc --noEmit` exit 0; `npm test` **17 suites / 259 tests passing** (+56 over the 203 baseline); `npm run lint` exit 0 (pre-existing warnings only).
- **Rate-limit limitation (documented, no new dependency):** `checkRateLimit` store is process-local (`Map` in `src/lib/security.ts`) → per-instance protection only on Vercel; tool endpoint uses the same store with its own key (60/min). Recommendation: Upstash Redis or Vercel edge throttling assessed before public rollout — **no unapproved dependency introduced**.
- **Restrictions honored:** NO registration/email-verification, NO demo/quotation/invoice/payment/project tools (registry freeze test-enforced), NO payment settings change, NO provider switch, NO Dograh change, NO seeds/migrations, NO push, NO deploy. Phase 2 complete → **STOPPED for report review before Phase 3.**

---

## 2026-11-15 — Phase 2 review: APPROVED-with-conditions, committed `f7a4073`; runtime-verification gate + Phase 3 architecture proposal

- **Review outcome:** Phase 2 **APPROVED as locally implemented and tested** (separate `/api/vapi/tools` endpoint, read-only registry, Zod validation, idempotency, discovery engine, isolated end-of-call webhook all accepted). **NOT approved for public rollout or production-verification claims.** Phase 3 authorization withheld pending (1) real Vapi runtime verification and (2) approval of the revised call-context architecture.
- **Four conditions:** (1) saved Vapi **Custom Credential** attached to each Function Tool (not inline); (2) all three tools tested through an **actual Vapi conversation** — Dashboard Test panel explicitly invalid (no envelope, no credential); (3) **shared rate limiting** resolved before public rollout; (4) **signed call context** must reach the server without model-controlled arguments.
- **Phase 2 committed locally:** `f7a4073` (17 files, +2867/-27) on top of `b155546`; local `master` = **2 ahead of `origin/master` (`45d0428`), NOT pushed**; staged-diff secrets scan clean.
- **Blocker found & verified:** `GET https://www.wall-v.com/api/vapi/tools` -> **404** — endpoint not in production (Phase 2 is local-only; push/deploy forbidden). Three documented options: **A** local tunnel (recommended), **B** one-time master push (needs explicit authorization), **C** `deploy/pre-vapi` preview push (needs re-approval) — `docs/vapi/runtime-verification.md` §0.
- **Vapi research pinned (docs.vapi.ai):** three-tier trust model (Tier 1 server-trusted `{{ call.id }}` / `{{ customer.number }}` / `variableValues` — no LLM write path; Tier 2 conversation-derived; Tier 3 LLM-derived — never a security boundary); **static tool parameters** (top-level `parameters` array / "Static Body Fields", Liquid-resolved server-side, never shown to the model, merged AFTER LLM args so static wins key collisions) as the demonstrably-secure delivery channel; Custom Credentials attach only to **saved** resources (saved tools qualify; Test panel/API-request URLs get no credential); Bearer credential + header `X-Vapi-Secret` + Bearer prefix OFF = exactly what our auth expects.
- **New doc — `docs/vapi/runtime-verification.md`:** deployment-path decision table; Dashboard config steps (credential, 3 tools, server URL, prompt, assistant wiring); real-call test script T1–T5 (category overview / profession-specific discovery / availability honesty / restricted refusal / graceful failure); webhook-log evidence checklist (200 + `{results}` contract + toolCallId match + flat-string `result` XOR `error` + no credentials-withheld); auth matrix (no secret 401 / wrong secret 401 / unconfigured 503 / valid 200) via env-sourced curl; idempotency duplicate-delivery check (identical replay, single audit line); results worksheet with sign-off rule.
- **New doc — `docs/vapi/phase3-call-context-architecture.md` (PROPOSAL, not approved):** answers all 8 required questions — `CallSession` created pre-call via cookie-authenticated `POST /api/vapi/call-sessions` (256-bit one-time binding code, hash-only storage, 5-min TTL) with lazy `bound-unclaimed` fallback for phone/missed pre-call; callId association proven server-to-server (static `call_id`/`wallv_binding` params cross-checked against envelope `message.call.id`); HMAC scoped to request authentication (existing `X-Vapi-Secret`, optional Vapi HMAC credential) + optional binding-code integrity — **never** a model-mintable identity token; endpoint read order: envelope -> static allowlist extract (stripped before strict Zod) -> binding lookup -> tool-input validation; 6-layer anti-forgery defence (schema absence, static override, Tier-1 source, channel isolation, out-of-band email codes, envelope cross-check); logged-in sessions stamped server-side from the verified cookie (never from payload/args); anonymous stays `bound-unclaimed` (grants nothing) until email verification via existing `src/lib/mail.ts` or cookie-authenticated step-up; rejection matrix for expired / duplicated / replayed / mismatched contexts; identity fails closed, discovery fails open as unclaimed; residual risks stated honestly (binding-code semi-exposure if ever prompt-interpolated; future backend-initiated-call variant; one deliberate forged-argument runtime test required). Scope lock: registration / identity / verification only — **no demos, quotations, invoices, payments, activation**.
- **New doc — `docs/agent-state/RATE-LIMIT-ASSESSMENT.md`:** investigation confirms **no shared solution exists** — single in-process `Map` (`checkRateLimit` in `src/lib/security.ts`), `rate-limit.ts` is a re-export shim, ~15 call sites, **zero** Redis/Upstash/KV among 79 deps; on Vercel = per-instance protection only (cold starts wipe counters). Options: **A** Upstash Redis adapter behind the existing `checkRateLimit` signature (recommended — free tier 250MB + 500K cmds/month, PAYG $0.20/100K, budget caps, `Map` fallback when unconfigured, zero call-site churn) / **B** Vercel Firewall edge rules (complement) / **C** status quo (explicitly insufficient pre-rollout). **No dependency added** — needs explicit approval; target Phase 6 or earlier pre-rollout, whichever comes first.
- **Verification baseline unchanged:** `npx tsc --noEmit` 0; `npm run lint` 0 (pre-existing warnings only); **17 suites / 259 tests** green. **Restrictions honored:** no push, no deploy, no production DB/payment/provider changes, Dograh fallback + restored September design intact, no destructive git, no secrets in chat/docs.
- **STOP:** awaiting (1) user's deployment-path decision -> runtime verification T1–T5 + worksheet evidence, and (2) explicit Phase 3 architecture approval. **Phase 3 not started.**
