# Phase 1 — Discovery & Recovery: Voice-to-Project Business Workflow

**Date:** 2026-11-15 · **Status:** COMPLETE — awaiting approval before Phase 2 code
**Git baseline:** `master` == `origin/master` == `45d0428` (clean tree, no stash)
**Method:** 4 parallel read-only surveys (Dograh history, data models, APIs/services, Vapi integration) + direct spot-verification of every critical claim.

---

## 1. Historical Dograh workflow recovered

**Git fact:** history was squashed 2026-11-11 (20 commits total, root `ea4c093`). No workflow file was ever deleted; the complete Dograh pipeline exists in current source. Pre-squash commits `db0926a8…04099b07` are unresolvable objects. No "September 2025" artifacts exist — earliest design docs are 2026-dated.

### Recovered step-by-step flow (evidence: file + line)

| # | Step | Implementation | Verified |
|---|---|---|---|
| 1 | Pre-call form (name/email/phone) → `setContext()` + `POST /api/voice-agent/pre-call` (returning-client lookup by phone) | `src/components/ai/voice-widget.tsx`, `src/app/api/voice-agent/pre-call/route.ts` | ✅ exists |
| 2 | Voice call; `POST /api/voice-agent/call-ended` (deprecated compat, updates duration only) | `src/app/api/voice-agent/call-ended/route.ts` | ✅ exists |
| 3 | Registration: find-or-create `Client` (status `prospect`, source `voice-agent`); creates `User` role `customer` with **temp password `WallV@<ts>`**, `isEmailVerified:false` | `src/app/api/voice-agent/check-account/route.ts` L168–189 | ✅ exists — **violates brief §7** |
| 4 | In-call demo tool: `Project(status:"demo")` + `demoId` + `requirements` + `quote` + 5 milestones + `demoHTML` → `Preview` (5-min TTL, 10 accesses, paymentRequired, unpaid) → returns `preview_url`/`checkout_url` to agent | `src/app/api/voice-agent/generate-demo/route.ts` | ✅ exists |
| 5 | In-call billing tool: milestone % templates (website 15/20/35/15/15…) → `Invoice` (due +30d) + invoice email + spoken `agent_summary` | `src/app/api/voice-agent/billing/route.ts` | ✅ exists |
| 6 | Call-end webhook: rate-limit 30/min/IP, fail-closed secret auth, 1MB caps, `DograhWebhookEvent` dedup, orphan-claim, never-overwrite-empty | `src/app/api/webhooks/dograh/route.ts` (951 lines) | ✅ exists |
| 7 | Requirements extraction: regex `extractCallerInfoFromTranscript` (name/email/phone/company/budget/timeline/projectType) + `matchServicesFromTranscript` + `estimateBudgetFromText` | same webhook L26/L165/L223 | ✅ exists — **brittle, do not migrate as-is** |
| 8 | Cascade: `Lead`(score 60) → `Inquiry`(type sales) → `Client`(prospect) → `Project`(demo) → `demoHTML` → `Preview` → Conversation links `inquiryId/leadId/projectId/projectBrief` + `outcome:"project-created"` | same webhook L674–936 | ✅ exists |
| 9 | Confirmation email `generateProjectCreatedEmail` → **bug: `previewUrl` computed (L914) but not passed (L915–918)** | `src/lib/mail.ts:330` | ✅ exists, bug verified |
| 10 | Approval: **no demo-approval endpoint** — approval = paying. Quote approve → `lifecycleStatus:"scope-approved"` (`quotations/route.ts` L153–161); project-request approve; milestone approve | multiple | ✅ exists |
| 11 | Quotation: `Quote` (ref `Q-00001`), email, `notifyAdmins`, activity log | `src/app/api/projects/[id]/quotations/route.ts` | ✅ exists |
| 12 | Payment: 2Checkout IPN HMAC → `Payment`/`Invoice`/`Order` + **`pending-payment → in-progress` activation** (`webhooks/2checkout/route.ts` L231); Stripe/PayPal = redirect stubs only | `src/lib/payment-gateway.ts` | ✅ exists — **`pending-payment` is never SET anywhere (verified grep)** |
| 13 | Timeline: `generateStagesForProject(projectType)` from `stage-templates.ts` (estimatedDays, acceptanceCriteria, tasks w/ estimatedHours); lifecycle machine `project-lifecycle.ts` | `lifecycle/generate-stages` route | ✅ exists — `canTransitionLifecycle` exported but **never called** |

**Parallel chat embodiment:** `project-discovery.ts` 11-stage machine (`greeting → … → user-confirmation → create-inquiry → completed`); conversation-agent `create_project_request` tool → `ProjectRequest` → admin approve → `create-project` route.

### Business logic worth migrating vs obsolete

**Migrate:** lifecycle state machine; `ProjectRequest` state machine + requirements/extractedData/missingInformation schema; discovery conversation design; milestone % + stage templates; idempotent authenticated webhook pattern; tokenized payment-gated preview; the email set; Lead→Inquiry→Client→Project(demo) cascade.

**Do NOT migrate as-is:** regex transcript scraping; temp-password account creation; confirmation email missing preview link; 5-min preview TTL; `billing` returning wrong `preview_url` shape (`/preview/<projectId>` instead of token); hardcoded score 60 / placeholder emails; process-local rate limiter (documented non-effective on Vercel); the three parallel creation paths with divergent field conventions.

---

## 2. Workflow comparison (brief §2)

| Previous Dograh behavior | Current Vapi behavior | Required action |
|---|---|---|
| **Requirements collection** — in-call tools (`generate-demo`, `billing`) + post-call regex transcript extraction; results land on `Project(demo).requirements`, `Conversation.projectBrief` | Webhook persists **transcript/summary only** to `Conversation`; `projectBrief`, `outcome`, `visitorId`, `inquiryId`, `leadId`, `projectId` slots exist but are **never written** for Vapi calls. No extraction, no cascade | **Restore + improve**: structured server-side Vapi Function tools (`save_requirements`, `update_requirements`, `get_requirements`) writing a canonical requirements record during the call — replace regex scraping |
| **Customer registration** — `check-account` find-or-create Client + User with **spoken temp password**, no verification | Nothing. No identity binding at call start (`variableValues` plumbed but unused; `assistant-request` unhandled). No registration tools | **Restore + redesign (brief §7)**: email-verification only (never spoken passwords); Case A/B/C handling (authenticated / new / returning-unlogged); wire the existing `send-verification` → **currently only `console.log`s the URL (L66), email never sent** — must add template + `sendEmail` |
| **Demo creation** — `generate-demo` tool: Project(demo) + demoHTML + Preview(5-min token) | Nothing | **Reuse** `generateDemoHTML` + `Preview` via new Function tool; **lengthen TTL** (5 min unusable for review); generate AFTER requirements confirmed, not mid-call |
| **Confirmation email** — `generateProjectCreatedEmail` sent from webhook; **omits preview link (bug)** | None | **Fix + extend**: pass demo link; add "demo ready / approval requested" template (missing); reuse `sendEmail` + `EmailLog` |
| **Client approval** — **none for demos**; approval = payment. Quote approve (admin route), project-request approve, milestone approve exist | None | **New (brief §10)**: authenticated customer-facing demo/scope approval endpoint recording status, identity, timestamp, approved version; revision-request flow; then quotation |
| **Payment and timeline** — 2Checkout HMAC IPN verified server-side → activation; `Quote`→`Invoice`→`Payment`; stage templates generate timeline; Stripe/PayPal stubs | None | **Reuse as-is** (do not touch payment settings); wire the missing `pending-payment` setter so demo→payment→activation gate actually closes; enforce `canTransitionLifecycle` (exported, unused) |

---

## 3. Existing architecture reused (no duplicates)

### Chain mapping — where each link lives

| Chain link | Canonical home | Notes |
|---|---|---|
| Customer | `User` (role `customer`) + `Client` (CRM, `prospect`→`active`) | Signup creates User only; Client created by 11 call sites — needs one canonical creator for voice flow |
| Conversation | `Conversation` (`agentType:"voice-agent"`, `channel:"voice"`, `voiceAgent.*`) | `AgentConversation` is chat-only; no cross-link (accepted; voice uses `Conversation`) |
| **Requirements (central SoT)** | **`ProjectRequest`** — only pre-project model carrying `requirements` + `extractedData` + `quote` + `approvalStatus` + `milestonePlan` + status machine `collecting→requirements-gathered→quoted→approved→project-created` | **Decision: ProjectRequest is the requirements record.** Alternatives (`Conversation.projectBrief`, `PmIntake`, `Project.aiGeneratedRequirements`) stay as derived snapshots |
| Lead/Inquiry | `Lead` + `Inquiry` (created together everywhere) | Keep existing convention; `Contact` untouched |
| Demo | `Project(status:"demo")` + `demoHTML` + `demoId` + `Preview` token | No Demo model needed |
| Approval | `ProjectRequest.approvalStatus` (pre-project) → `Quote.status:"accepted"` + `lifecycleStatus:"scope-approved"` (commercial) | Demo-approval endpoint is NEW, writing `ProjectRequest.approvalStatus` |
| Quotation | `Quote` (NOT "Quotation" — `payment.ts:90` dangling ref, pre-existing bug, out of scope unless approved) | `quotations` routes |
| Payment | `Payment` (gateway truth, HMAC-verified 2Checkout) + `Invoice` + `Order` + `ProjectPayment` | Idempotency: `Payment.idempotencyKey` unique sparse |
| Project activation | `Project.status` + `lifecycleStatus` via `project-lifecycle.ts` | Activation trigger = verified payment (existing 2Checkout IPN) |
| Timeline | `ProjectStage` + `Task` via `generateStagesForProject()` | No Timeline model exists — not needed |
| Email | `src/lib/mail.ts` (sole source) — 14 `generate*` templates + `sendEmail`→`EmailLog` | Missing: verification-send, demo-ready templates |
| Notifications | `notify.ts` (`notifyAdmins`/`notifyUser`) + `Notification` model | Reuse |
| Idempotency | `VapiWebhookEvent`/`DograhWebhookEvent` (unique eventKey), `Payment.idempotencyKey`, conversation upsert guards | Tool calls need keys incl. `toolCallId` (current key collides per-call) |
| Audit | `logSecurityEvent`, `logProjectActivity`, `PaymentAuditLog`, `PmAuditLog` | Reuse |
| Rate limits | `checkRateLimit` + `RATE_LIMITS` presets (process-local — known Vercel limitation, documented) | Reuse + add tool-specific keys |
| Auth | `getAuthUser`/`requireAuth`/`requireRole` (api-middleware), `signToken`/`verifyTokenSecure` (jwt), NextAuth `auth()` | Identity for tools = server session / signed call token only |
| CRM/dashboard read | existing `crm/*`, `ai-conversations` (reads `Conversation`), `agents/project-requests`, client portal `/api/client/*` | **No new dashboard** — extend status visibility only |
| Automation discovery | `capability-registry.ts` + `capability-access.ts` + `project-discovery.ts` `recommendServices`/`getDynamicServices` + `ServicePrice` | Extensible A–J framework base |

### Duplication risks to respect (do not add a 5th)

1. **Intake stores:** Lead / Inquiry / Contact / ProjectRequest — voice flow writes Lead+Inquiry (existing convention) + ProjectRequest (requirements SoT); never a new intake model.
2. **Conversation stores:** voice → `Conversation`; do not write `AgentConversation`.
3. **Requirements in 5 places** — canonical = `ProjectRequest`; others get derived copies only.
4. **3 parallel project-creation paths** (dograh webhook / generate-demo+billing / master-chat) — Vapi path must call ONE shared helper (recommend extracting the cascade from the Dograh webhook into `src/lib/` shared module used by both, rather than a third copy).
5. **Milestone templates duplicated in 3 files** — reuse, don't copy.

### Missing capabilities (the actual build list)

| Gap | Evidence | Phase |
|---|---|---|
| Vapi `tool-calls` handling + `{results:[…]}` response | only in type union (`vapi-webhook.ts:75`); generic ack in route | 2 |
| Vapi Function tool registry/executor with strict schemas, server-derived identity | no `toolCallId`/`results:` anywhere in src | 2 |
| Consultant conversation strategy + profession/industry discovery + A–J automation framework | assistant prompt lives in Vapi dashboard (not in repo) | 2 |
| Identity binding at call start (signed call token via `variableValues` or `assistant-request`) | plumbing exists, zero callers | 3 |
| Case A/B/C registration flows + secure verification email (**send-verification never sends**) | `send-verification/route.ts:66` console.log only | 3 |
| Demo-ready / verification email templates | `mail.ts` has none | 3–4 |
| Customer-facing demo approval + revision endpoint | none found (approval = payment today) | 5 |
| `pending-payment` setter (activation gate half-wired) | grep: never assigned | 5 |
| Preview TTL usability (5 min) | hardcoded in webhook + generate-demo | 4 |
| Confirmation email missing preview link | verified `dograh/route.ts:914–918` | 4 |
| Tool-call idempotency keys incl. `toolCallId` | current `vapi:<type>:<callId>` collides | 2 |
| `canTransitionLifecycle` enforcement | exported, never called | 5 |
| CRM visibility of voice-requirements pipeline stages | `ai-conversations` shows transcripts only | 6 |

**Known pre-existing issues (out of scope, record only):** `payment.ts:90` dangling `"Quotation"` ref; Stripe/PayPal stubs; process-local rate limiter on Vercel; `AGENTS.md` "43 models" (actual 108) & "13 pm files" (actual 16); `middleware.ts` no session check on `/dashboard`; quotation/payment routes missing role/ownership gates.

---

## 4. Proposed Phase 2–6 plan (evidence-based, for approval)

- **Phase 2 — Voice conversation & requirements:** handle `tool-calls` in Vapi webhook (return `{results:[{name, toolCallId, result}]}`); build server-side Function tool registry (`src/lib/vapi-tools/` + `src/app/api/vapi/tools/` or webhook-dispatch) with Zod schemas, `authenticateVapiWebhook`-style auth, per-`toolCallId` idempotency, rate limits, audit logs; tools: `get_context`, `save_requirements`/`update_requirements` (→ `ProjectRequest`, status `collecting`), `list_automation_options` (dynamic, backed by capability registry + ServicePrice, categories A–J with availability states), `summarize_requirements` for customer review; consultant system prompt + adaptive questioning (Vapi assistant config, documented for dashboard entry — no secrets in repo).
- **Phase 3 — Identity & registration:** signed short-lived call token minted at `startCall` (existing `signToken`) passed via `variableValues`, verified server-side in every tool (never trust model-supplied IDs); tools `check_registration` / `start_registration` (creates pending draft, sends verification email — **wire the missing send**), Case A (session identity), Case B (new → verify-before-link), Case C (returning → magic verification link, no info disclosure, draft preserved); interrupted-conversation draft resumption via `ProjectRequest` + `Conversation`.
- **Phase 4 — Requirements submission & first demo:** confirm-summary tool → `ProjectRequest.status:"requirements-gathered"` (idempotent, unique-guard against duplicate submissions); demo generation reusing `generateDemoHTML` + `Preview` (reasonable TTL, e.g. hours not minutes) linked to `ProjectRequest.project`/`Client`; confirmation email **with demo link** (fix bug pattern); notify customer; NO paid project creation.
- **Phase 5 — Approval, quotation, payment, activation:** authenticated customer approval endpoint (records `ProjectRequest.approvalStatus` + audit + timestamp + version) + revision requests; reuse quotation routes; reuse verified 2Checkout payment; **set `pending-payment` on demo approval → verified payment flips to `in-progress`**; enforce `canTransitionLifecycle`; generate stages/timeline on activation; notifications.
- **Phase 6 — Admin visibility & reliability:** CRM status columns for voice pipeline (extend existing pages, no new dashboard); audit coverage; retry/idempotency hardening; tests for the 24 acceptance scenarios (interrupted calls, duplicate webhook/tool events, unauthorized access, duplicate email, unverified email…).

**Safety posture carried forward:** no push/deploy without approval; no production migrations/seeds; no payment-settings changes; no provider switch; Dograh preserved as fallback; secrets never in repo; local commits only after `npx tsc --noEmit` + `npm test` + `npm run lint` pass.

---

## 5. Verification performed this phase

- Git state read (baseline `45d0428`, clean).
- All four survey reports spot-checked against source: `tool-calls` unhandled ✅; 5 `voice-agent/*` routes present ✅; `variableValues` unused ✅; 100+ model files ✅; no timeline model ✅; `payment.ts:90` dangling ref ✅; `pending-payment` never set ✅; `previewUrl` not passed to email ✅; `send-verification` console.log-only ✅; `canTransitionLifecycle` never called ✅; 14 `generate*` mail templates ✅.
- No code changed. No tests re-run (baseline unchanged: 15 suites / 203 tests green at `45d0428`).
