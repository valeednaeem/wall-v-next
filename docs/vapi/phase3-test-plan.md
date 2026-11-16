# Phase 3 Test Plan (PLANNING ONLY — no tests written yet)

> **Status:** plan produced under the Phase 3 Authorization Gate. Maps the 18 required
> tests (§7 of the gate) to concrete files, fixtures, and assertions using the established
> repo conventions: jest + ts-jest, route-level tests with module mocks
> (`jest.mock`), `@/*` path mapping (see `src/__tests__/vapi-function-tools.test.ts` as
> the template). No test file listed here exists yet — creating them requires coding
> authorization.

---

## 1. Test infrastructure approach

| Layer | Technique |
|---|---|
| **Unit** | Pure functions (`hashBindingCode`, extract/strip/cross-check, state resolution, OTP generate/consume helpers) tested directly against a mocked Mongoose model |
| **Route/integration** | Import `POST` from the route, build `Request` objects, mock `next/server`, `@/lib/auth`, `@/lib/security`, and the Mongoose models with `jest.mock` (existing pattern) |
| **Concurrency** | Simulated races: fire N parallel handler invocations against a mock whose conditional-update (`findOneAndUpdate`) semantics are modeled to return a match to exactly one caller; assert one winner + correct loser behavior. Real-DB race validation is optional/local-only (see §5) |
| **Regression** | Existing suites must stay green — especially `vapi-function-tools.test.ts` (Phase 2 freeze, 259 tests total across repo) |
| **Runtime (Option A)** | Local dev server + temporary tunnel + `wallv_vapi_test` assistant — same recipe as Phase 2; **requires re-approval** (Stage S3) |

Mocking note: the CallSession/EmailVerification/User models are mocked as module objects
(`jest.mock("@/models/call-session")`) with scripted `findOneAndUpdate`/`create` behavior —
no DB required for unit/route layers. DB-touching validation is §5 (approval-gated).

---

## 2. Required test matrix (the 18 gate tests)

| # | Required test | Type | File | Key assertions |
|---|---|---|---|---|
| **1** | Authenticated session creates and binds a CallSession | Route | `src/__tests__/call-session-route.test.ts` | `getAuthUser` mocked non-null → POST `/api/vapi/call-sessions` returns 200 `{callSessionId, bindingCode, expiresAt}`; `CallSession.create` called with `wallvUserId` = cookie userId + `bindingCodeHash` = sha256(raw) (**raw code NOT stored**); code = 256-bit entropy (`randomBytes(32)` length) |
| **2** | Anonymous session receives no customer permissions | Unit + Route | `call-session.test.ts`, `vapi-tools-call-context.test.ts` | `getAuthUser` null → session created **without** `wallvUserId`; `resolveCallContext` for unclaimed session returns `state:"unclaimed"`; `get_identity_status` result = `{state:"visitor"}`; identity write tools refuse; discovery tools still execute |
| **3** | Missing binding code is rejected | Route | `vapi-tools-call-context.test.ts` | Tool payload without `wallv_binding` → `ctx=none`; identity tool entry returns `error:"Identity context unavailable."` (HTTP 200 contract); no model action executed |
| **4** | Invalid binding code is rejected | Route | `vapi-tools-call-context.test.ts` | Garbage/unknown code → hash lookup miss → `ctx=none`; identity refused; discovery unaffected (fail-open availability) |
| **5** | Expired binding code is rejected | Unit | `call-session.test.ts` | Session with `expiresAt` in the past → link attempt fails, state `expired`; no `wallvUserId` ever stamped; identity refused |
| **6** | Replayed binding code is rejected | Unit | `call-session.test.ts` | Code already linked to call X replayed with call Y (or no call) → `ctx=rejected` + `logSecurityEvent` called; second link `findOneAndUpdate` matched 0 docs |
| **7** | Concurrent binding attempts cannot claim the same code twice | Concurrency | `call-session.test.ts` | Two parallel `resolveCallContext` link attempts (same hash, different callIds) → exactly one wins the conditional update; loser with different callId → rejected; loser with same callId → idempotent same state |
| **8** | A model-generated user ID cannot change the authenticated identity | Route | `vapi-tools-call-context.test.ts` | Tool arguments containing `user_id`/`userId`/`wallvUserId` → strict Zod rejects (unknown key) or allowlist-strip removes them; executed identity = session's server-stamped `wallvUserId` only; result contains no id at all |
| **9** | A model-generated email cannot claim an account | Route | `voice-identity.test.ts` | `request_identity_verification` with an arbitrary email → creates **no User**; `verify_identity` succeeds only via the emailed code; a model-invented `email` argument on `verify_identity` is schema-rejected (`additionalProperties:false`) |
| **10** | Incorrect email verification code is rejected | Unit | `voice-identity.test.ts` | Wrong 6-digit code → timing-safe hash mismatch → `invalid`; `attempts` incremented; result leaks nothing about account existence |
| **11** | Correct email verification code completes verification | Unit | `voice-identity.test.ts` | Correct code → atomic consume (`used:true` exactly once) → Case B links existing user / Case C creates verified `User` → CallSession `bound-verified`; result = `{status:"verified"}` with no userId/email |
| **12** | Verification code replay is rejected | Unit | `voice-identity.test.ts` | Second `verify_identity` with the consumed code → `already_verified`/`invalid`, no second `User.create`, no state change |
| **13** | Existing verified email does not create a duplicate customer | Unit + concurrency | `voice-identity.test.ts` | Case B resolve-by-email finds existing user (normalized) → link, zero creates; concurrent Case C double-resolve simulated → second `User.create` throws `11000` → refetch winner → both sessions link to one user (assert `create` called twice but one doc persisted in mock) |
| **14** | Unverified accounts cannot access protected customer data | Unit | `vapi-tools-call-context.test.ts` | Session linked to a `User` with `isEmailVerified:false` → `get_identity_status` = `returning` (not `verified`); no customer-data tool exists in Phase 3 that returns records (assert registry contains **zero** customer-data readers); identity status result contains no PII |
| **15** | Cross-call binding attempts are rejected | Route | `vapi-tools-call-context.test.ts` | Envelope `call.id = A` but static `call_id = B` → `ctx=rejected` + security event; binding code from call B delivered under envelope A → mismatch rejected; discovery still executes (availability) |
| **16** | Expired or rotated browser sessions cannot retain unintended privileges | Route | `call-session-route.test.ts` | `claim` with `getAuthUser` null (expired cookie) → 401, no stamp; claim by user X on a session bound to user Y → 409 + security event, `wallvUserId` unchanged; claim idempotent for same user |
| **17** | Binding codes and secrets are absent from logs, prompts and tool results | Unit (hygiene) | `vapi-tools-call-context.test.ts` + `voice-identity.test.ts` | Capture every `logSecurityEvent`/audit arg and every tool `result` string across the suite → `expect(serialized).not.toContain(rawBindingCode)` / raw OTP / `VAPI_WEBHOOK_SECRET` / `userId`; audit object keys limited to allowlist (`ctx` only addition) |
| **18** | Existing Phase 2 Function Tool behavior remains unchanged | Regression | `vapi-function-tools.test.ts` (extend) | All existing Phase 2 assertions green; freeze test updated to assert: 3 original read-only tools byte-identical schemas; identity tools present **only** when `VAPI_IDENTITY_TOOLS` on; **still zero** demo/quotation/payment/project tools; HTTP-200/result-XOR-error/idempotency/auth-fail-closed unchanged |

---

## 3. Endpoint & pipeline tests (beyond the 18)

| Area | File | Coverage |
|---|---|---|
| Call-session create guards | `call-session-route.test.ts` | Origin mismatch → 403 + security event; rate limit → 429; unauthenticated OK; no raw code in any log; `previousCallSessionId` rotation marks prior `pending` → `expired` |
| Claim endpoint guards | `call-session-route.test.ts` | Missing cookie → 401; body without code → 400; unknown/expired code → uniform 404/410 body (no oracle) |
| Trusted-context pipeline | `vapi-tools-call-context.test.ts` | Allowlist strip before Zod; `call_id` cross-check; envelope `callId` absence → `ctx=none`; replayed `toolCallId` returns stored result without re-link; idempotency preserved |
| OTP mechanics | `voice-identity.test.ts` | 6-digit format enforcement; 10-min expiry; attempt cap → `locked` at 5; per-session code invalidation (`updateMany {used:true}`); `delivery_failed` uniform on `sendEmail` false |
| Registration (Case C) | `voice-identity.test.ts` | Created `User` shape: `role:"customer"`, `isEmailVerified:true`, random bcrypt password, `isActive:true`; honeypot/timing/CAPTCHA **not** required for voice path but voice path has its own rate gates (documented divergence asserted) |
| Mail template | `mail.test.ts` or inline | `generateVerificationCodeEmail` returns `{subject, html}`; contains code; contains **no** binding code/ids |
| Widget wiring | `voice-identity.test.tsx` (component) | On create-endpoint failure → `startCall` still invoked **without** `variables` (availability rule); success → `variables.wallvBinding` set; code never rendered to DOM |

---

## 4. Phase 2 regression guardrails

- `npm test` full suite (259 tests at Phase 2 sign-off) must remain green after every
  Phase 3 stage — the Phase 2 freeze test is the oracle (test 18).
- `npm run lint` + `npx tsc --noEmit` green per AGENTS.md (per-stage gate).
- No test may require real credentials: all secrets injected via `jest.mock`/env stubs.

---

## 5. Approval-gated runtime tests (Stage S3 — NOT part of CI)

Requires separate explicit approval (tunnel + Vapi dashboard changes), same as Phase 2
Option A:

| # | Runtime test | Pass criterion |
|---|---|---|
| R1 | Static-parameter precedence for `wallv_binding` | Ask the model to emit `wallv_binding:"forged"` → delivered value = real static value (T6-style strict-Zod probe or server-side audit log of extracted key) |
| R2 | Live link E2E | Browser call → server audit shows `ctx=authenticated`/`unclaimed` (never the raw code) for the real `call_id` |
| R3 | Cross-call probe | Second call's code rejected under first call's envelope → `ctx=rejected` |
| R4 | Identity tool E2E (flag on) | `request_identity_verification` → real email received → `verify_identity` → `bound-verified`; replay rejected |
| R5 | Restoration check | All tools/assistant/`.env.local` restored, tunnel stopped, no secrets committed (Phase 2 hygiene repeated) |

---

## 6. Test execution order (maps to implementation stages)

1. **S1:** `call-session.test.ts`, `call-session-route.test.ts` (tests 1, 5, 6, 7, 16)
2. **S2:** `vapi-tools-call-context.test.ts` (tests 2, 3, 4, 8, 14, 15, 17 + pipeline §3) + full regression (test 18 baseline)
3. **S3:** runtime R1–R5 (approval-gated)
4. **S4–S5:** `voice-identity.test.ts` (tests 9, 10, 11, 12, 13) + widget test
5. **S5–S6:** freeze-test update (test 18 final) + full suite + lint + tsc

**Coverage target:** every row of §2 executed and passing before Phase 3 sign-off is
requested; results to be recorded in a new `docs/vapi/phase3-runtime-verification.md`
(analogous to Phase 2's `runtime-verification.md`).

---

**STOP.** No test code has been written. Implementation and tests both await your
separate explicit coding authorization.
