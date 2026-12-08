# Wall-V — Agent Next Steps

> Prioritized unfinished work. Updated at every checkpoint.
> **Last updated:** 2026-12-07 (conversation ownership + atomic persistence remediation implemented; final checks recorded; no commit/push/deploy)

## Conversation Ownership + Atomic Persistence remediation (2026-12-07; implemented + locally verified; NOT released)

- [x] One shared `appendConversationMessages` writer: `_id + requestedBy`, atomic `$push.messages.$each` + `$inc.messageCount`; conditional failure not success; stale `.save`, pre-append, duplicate user/assistant, and duplicate current LLM message removed; `executeAIRequest` result checked; conversation append ordered last; `saveSatisfaction` replaced unscoped `updateOne` with scoped + checked conditional; `applyUserScope` restricted to owned records + safe no-match + explicit admin/system permission; project-manager removed; ownerless `requestedBy=null` / missing inaccessible; conversation reads + conversation-created routes safe; `sessionId` checks across `active` / `ended` / `archived` / `escalated`; inactive + foreign + invalid rejected; no replacement; session creation serialized per process; `PUBLIC_ASSISTANT_TOOLS` preserved; anonymous public intake skips conversation persistence rather than append to ownerless; safe errors. No schema change.
- [x] **Local checks.** Full Jest 22 / 349; typecheck; lint; build. Final rerun recorded. Lint + Mongoose + build output warnings repo-wide; no Critical/High can be waived.
- [ ] **Independent re-verification.**
- [ ] **Disposable-Mongo concurrent + real persistence test**; no production DB / no production data checks.
- [ ] **Cross-instance concurrent duplicate active session prevention.** Per-process lock only. Before any migration: read-only duplicate aggregation for `{agent,sessionId}` across `active`,`ended`,`archived`,`escalated`; check ownerless + foreign + invalid + inactive conflicts; backup + approval; choose inactive scope + key `{agent,sessionId}` partial `status="active"` vs global; proposed `{ agent:1, sessionId:1 }` index; no migration / reassignment / schema change applied. Safe inactive policy required.
- [ ] **Conversation append + `AgentExecution` + agent stats transactionality?** No claim; conversation no assistant on failed `executeAIRequest`; no automatic rollback of execution/stats; no claim failed call can't have prior side effects.
- [ ] **Vercel Preview + production.** inspect project + production branch + Preview; verify clean sprint-only release diff + unrelated payment + Vapi + marketplace + docs changes; commit SHA; Preview hosted matrix; then production only after zero remaining Critical/High + checks + approval. Not run.
- **Scope preserved.** No payment + billing + 2Checkout + Paddle + Safepay + Marketplace + Vapi changes; no deps; no prod DB; no migration. **Next separate workstream after sprint:** 2Checkout retirement + Paddle/Safepay audit/migration.

## Task 01A — Secure `/api/agents/master-chat` Auth + Conversation Ownership (DONE; not Task 01 complete)

- [x] `getAuthUser`. `401`. server `userId`, `role`, `permissions`, `email`. safe server `visitor`. `requestedBy`. `visitor`. `context`. `page`.
- [x] `ConversationIdentity`. `canAccessConversation`. `requestedBy`. `visitor.id`. `allowStaff=false`. `sessionId`. no `sessionId`. only.
- [x] Existing conversation `canAccessConversation`. rechecks. reject `403`. malformed `400`. foreign + explicitly invalid session reject; no replacement.
- [x] `requestedBy`. `visitor`.
- [x] Validate `message`. `agentId`. `mongoose`. `sessionId`. `visitor`. `context`. malformed JSON.
- [x] Route `src/app/api/agents/master-chat/route.ts`. tests `src/__tests__/master-chat-security.test.ts`. docs.
- [x] 13 new + mapping tests. Focused **4/79**; full **20/325**; `npx --no-install tsc --noEmit`. `npm run lint`.
- [x] Public `PUBLIC_ASSISTANT_TOOLS`. unaffected.
- **Remaining:** 01B all conversation reads/writes; 01C `applyUserScope`. null-owned + `includeAll`. 01D tool permissions + scope; 01E independent re-verification.
- **Scope:** no schemas/deps/payment/billing/subscriptions/credits/refunds/marketplace/Vapi/docs-vapi/unrelated; no production; no commit/push/deploy.

### Recommended next task after owner review
**Task 01B** — audit + secure all `AgentConversation`. read/write/delete + append + `saveSatisfaction`. `/api/agents/conversations`. `/api/ai/history`. `/api/agents/[id]`. etc.

## Task 02A — Payment Secrets + Webhook Security + Integration Auth + SSRF (DONE; awaiting approval)

- [x] **Payment secrets:** `src/lib/secret-crypto.ts` AES-256-GCM `enc:v1`; `PAYMENT_CREDENTIALS_ENCRYPTION_KEY`; `encryptSecret` throws `SecretEncryptionUnavailable`; `decryptSecret` legacy + `enc:v1`; never return secrets; `safeEqual`; `redactSecrets`. `PaymentGateway` schema unchanged. `safeGateway`; `SETTINGS_VIEW`/`SETTINGS_EDIT`. 2Checkout `buyLinkSecret`/`ipnSecret`/`TWOCHECKOUT_SECRET_KEY`/`merchantCode`. No new deps.
- [x] **Webhooks:** provider-specific verification; 2Checkout HMAC-SHA256 `verifyIpnHash` + `verifyWebhookNotification`; `safeEqual`; fail-closed; no `verified:true`; no trust client `verified`; remove insecure fallback; atomic `findOneAndUpdate`; `subscriptionActivatedAt`; `redactSecrets` `Payment.gatewayResponse`/`PaymentAuditLog.details`/`gatewayRawEvent`; safe `catch`; Vapi/Dograh `safeEqual`; `verifyPayment`→`false`. 2Checkout retained; no Paddle/Safepay; no invented algorithms.
- [x] **`/api/pm/integrations`:** `getAuthUser` + `SETTINGS_VIEW`/`SETTINGS_MANAGE`; deny-by-default; sanitized; `getRawWebhooks` server-only; `getApiKeys` not exposed.
- [x] **SSRF `testWebhook`:** `src/lib/ssrf.ts`; http/https; no userinfo; block localhost/loopback/private/link-local/reserved IPv4+IPv6/CGNAT/metadata/internal; `dns.promises.lookup` all; pinned `lookup`; manual redirect revalidation + cap; no https→http; strict timeout; cap response; safe message; `safeFetchWebhook`; no real internal requests in tests.
- [x] **Safe migration:** no destructive DB migration; no schema change; plaintext read server-side; new writes encrypted; optional non-destructive re-encrypt; `PAYMENT_CREDENTIALS_ENCRYPTION_KEY` required; not applied to production.
- [x] `npx tsc --noEmit` 0; `npm run lint` 0-error; `npx jest` **19/312** (18/282 + 30 `security-task02a`).
- [x] `src/__tests__/security-task02a.test.ts`. Docs `PROGRESS_LOG` Task 02A + this file + `PROJECT_STATE`.
- **No** marketplace/CreditLedger/Organization/Membership/Job/StoredFile/subscription-credit; no Task 02B; no commit/push/deploy; no prod env changes; no destructive migration. **STOP — awaiting approval.**

### Recommended next (NOT started)
Task 02B items (`escapeRegex`, `handleApiError`, `AgentApproval`, etc.) and Marketplace Slice 0 remain blocked. **No marketplace started.**

## Task 01 — Security Baseline (DONE; awaiting approval for Task 02)

- [x] `/api/agents/chat`: server-side `getAuthUser`; ignore `visitor.role`/`visitor.userId`/`visitor.id`; no spoofed `context.*`; `requestedBy`; sanitized `context`.
- [x] Conversation ownership `src/lib/conversation-ownership.ts`; `orchestrateConversation`/`executeAIRequest`/`unified-request-processor`/`/api/agents/chat`/`/api/agents/[id]/test`; safe-fail malformed/missing/unauthorized; `ConversationAccessError`→403/400; sanitized `visitorState`.
- [x] `isAssistantToolAllowed` deny-by-default + `tools:execute`; `isToolAllowed` deny-by-default + `isStaffRole`; `executeTool`/`executeConversationTool`/`executeManagementTool` re-check; strip injected `_role`/`_userId`/`role`/`permissions`/`userRole`; `applyUserScope` user scoping; `projects:edit`; `canExecuteTools`; propagate identity+`permissions`. `PUBLIC_ASSISTANT_TOOLS` + public inquiry/lead-gen preserved. `tools:execute` enforced. No `TOOLS_USE`/`TOOLS_MANAGE`. No deps.
- [x] `npx tsc --noEmit` 0; `npm run lint` 0-error; `npx jest` **18/282**; `security-baseline.test.ts` (10 cases) + `capability-access.test.ts` updated.
- [x] Docs `docs/agent-state/PROGRESS_LOG.md` (Task 01 entry); this file.
- **No code deps added; no DB/schema; no payment; no marketplace; no `organizationId`; not committed/pushed/deployed.**

### Recommended Task 02 (NOT started)
Security baseline extension: `escapeRegex`, safe `handleApiError`, `PaymentGateway` secret vault + no secret echo, `/api/pm/integrations` role + `testWebhook` SSRF + no echo + webhook signing, `AgentApproval` wiring (`isWriteOperation`/`riskLevel`/`requireApproval`/`AGENTS_APPROVE`), execution scope tests. Then (separate) Marketplace Slice 0. **STOP — awaiting approval.**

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
  - **Runtime verification COMPLETE (2026-11-16):** HTTP-level (§8) + **spoken T1–T5 all pass** + **T6 forged-argument probe PASS** (8/8 `outcome=validation_error` → static-over-model precedence proven; `outcome=ok` never occurred) + t6b re-baseline `outcome=ok`. Evidence: `runtime-verification.md` §2 (7 rows with call ids) + §7 worksheet fully checked. Restoration verified: 3 tool URLs = `https://www.wall-v.com/api/vapi/tools`, test assistant webhook restored, probe removed (`staticParams=0`), original `VAPI_ASSISTANT_ID` restored, tunnel stopped, production assistant untouched. **Conditions (1) + (2) satisfied; (3) shared rate limiting and (4) Phase 3 signed call-context remain open by design.**
- [~] **Phase 3 — signed call context, new/returning/logged-in identity, email verification** (**PLANNING COMPLETE, coding BLOCKED by gate**): architecture approved in design (8 requirements, T6 satisfied runtime merge-precedence); planning deliverables produced 2026-11-16 under the Authorization Gate — `docs/vapi/phase3-implementation-plan.md` (files, endpoints, states, indexes, email flow, rollback, stages S1–S6, Q1–Q7), `phase3-security-review.md` (13 threat areas, assumptions A1–A9, pre-existing W1–W7), `phase3-test-plan.md` (all 18 required tests mapped + regression + approval-gated runtime R1–R5). **Waits for the user's separate explicit coding authorization.**
- [ ] **Phase 4 — requirements confirmation, ProjectRequest, first demo, confirmation email** (requires P3 approval).
- [ ] **Phase 5 — authenticated demo approval, quotation, verified payment, project activation + timeline** (requires P4 approval).
- [ ] **Phase 6 — CRM visibility, reliability, retries, audit, end-to-end regression** (requires P5 approval).

## Immediate next action (resume point)

> **STOP POINT (2026-11-16, Phase 3 Authorization Gate):** Phase 2 runtime sign-off **granted** (user cross-check accepted all 7 tests + restoration; local sign-off only, not production-deployment approval; boundary noted — T6 ≠ identity/session-binding proof). Phase 3 **planning-only** gate executed: three deliverables written + agent-state docs updated; **no application code, no DB records, no Vapi config, no dependencies**. Approval boundaries now: Phase 2 runtime **signed off**; Phase 3 planning **authorized (done)**; **Phase 3 coding NOT authorized**; push/deploy/production-DB NOT authorized. **No push, no deploy.**

1. **User reviewed the Phase 3 planning deliverables and passed the planning review**, then issued **three security refinements** (A: secure browser OTP entry replacing spoken OTP; B: revoked-token checks on new endpoints; C: verification-request abuse protection) + adopted Q1–Q7 decisions. Agent **revised all three Phase 3 planning documents** accordingly (implementation plan, security review, test plan) and updated state docs. **Next:** user reviews the **revised** planning documents + state docs, then issues a **separate, narrowly scoped explicit coding authorization for Stage S1** (or confirms deferral). **Phase 3 coding waits for that authorization — do not start it.**
2. **Rate limiting:** prioritized pre-rollout (reconfirmed) — Upstash adapter behind `checkRateLimit`; **cost & usage review required before implementation**; dependency still unauthorized (`RATE-LIMIT-ASSESSMENT.md`).
3. (Existing manual/deferred items unchanged — see Blockers below.)

## Blockers / manual steps pending

- **RESOLVED:** deployment-path blocker → **Option A local tunnel executed** (HTTP-level verification complete, `runtime-verification.md` §8).
- **RESOLVED (2026-11-16):** Vapi Dashboard configuration + spoken T1–T5 + T6 probe + webhook-log evidence + URL restoration — **all done** (configured programmatically as dedicated test artifacts; evidence in `runtime-verification.md` §2/§7/§8.1; tunnel stopped; production assistant untouched).
- **RESOLVED (2026-11-16):** **Phase 2 runtime sign-off — GRANTED** (user cross-check accepted T1–T6b + restoration; local runtime sign-off only).
- **PENDING (user):** review of the **revised** Phase 3 planning deliverables (post-refinement) + confirmation of the revised plan → **separate explicit Phase 3 coding authorization** (narrowly scoped to Stage S1 if approved; Phase 3 coding remains BLOCKED until then). Refinements now resolved in docs: A secure browser OTP, B revoked-token checks, C sending abuse protection; Q1–Q7 decisions adopted (Q4 global send-verification fix kept separate).
- **NOT TESTED:** rate limiting in the actual deployment environment (unit-tested only; process-local store = per-instance only on Vercel — see `RATE-LIMIT-ASSESSMENT.md`).
- **NOT DEPLOYED:** Phase 2 endpoint exists only locally — `https://www.wall-v.com/api/vapi/tools` is still 404 in production until an authorized push; the 3 tools + test assistant currently point at the production URL (correct final config, will start working post-deploy).
- **DEFERRED (own controlled step):** production DB seed (`npm run seed:ai-tools`) — requires DB backup + URI preflight first: the seed `$set`-overwrites admin edits to categories/tags/providers/plans (tool records themselves are `$setOnInsert`-safe). No local `.env`/`MONGODB_URI`.
