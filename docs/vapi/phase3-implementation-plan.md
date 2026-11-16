# Phase 3 Implementation Plan — Identity & Secure Call Context (PLANNING ONLY)

> **Status:** PLAN for review. Phase 3 **coding is NOT authorized** — this document was
> produced under the Phase 3 Authorization Gate (planning + security review + test plan
> only; no source code, no DB records, no Vapi config, no push/deploy).
> **Prerequisites already met:** Phase 2 runtime sign-off (T1–T5 + T6 forged-argument
> probe, 2026-11-16) and conditional design approval of
> `docs/vapi/phase3-call-context-architecture.md` (8 requirements addressed; T6 satisfied
> its runtime merge-precedence requirement).
> **Governing rule:** a model-generated tool argument is never proof of identity.

---

## 0. Evidence classification

| Class | Meaning | Used in this doc |
|---|---|---|
| **[VERIFIED]** | Confirmed in current source/tests during this planning gate (paths + line refs) | Cited inline |
| **[ASSUMPTION]** | Not provable from this repo alone (Vapi platform behavior, library defaults) | §12 |
| **[PROPOSED]** | New design not yet approved or implemented | Everywhere else — the whole document |

### 0.1 Verified facts this plan builds on

| # | Fact | Source |
|---|---|---|
| F1 | `getAuthUser(): Promise<JWTPayload \| null>` — tries NextAuth `auth()` first, falls back to legacy `token` cookie JWT; returns `{ userId, email?, role, permissions? }` | `src/lib/auth.ts` L231–252 |
| F2 | Legacy `token` cookie: `httpOnly`, `secure` in prod, `SameSite` **lax** via `createSession.ts` but **strict** via login/signup routes (inconsistent), 24h–7d | `src/lib/createSession.ts`, `api/auth/{login,signup}/route.ts` |
| F3 | CSRF helper exists (`generateCsrfToken`/`verifyCsrfToken`, HMAC + timing-safe) but `requireCsrf` is used by **no** route; exactly 1 route verifies manually; **no route validates request Origin** | `src/lib/csrf.ts`, `api/projects/[id]/route.ts` L96–98 |
| F4 | `User`: `email` **unique + lowercase**, `isEmailVerified` default false, `emailVerified`, `isActive`, role enum includes `customer`; `Client.email` **not unique** | `src/models/user.ts`, `client.ts` |
| F5 | Email-verification system exists: `EmailVerification { userId, email, token (unique), expiresAt, used }`, TTL index 24h; `verify-email` GET is idempotent + anti-enumeration | `src/models/email-verification.ts`, `api/auth/verify-email/route.ts` |
| F6 | **Gap:** `send-verification` never sends mail (console.log only, L64–66) and authenticates only the legacy cookie; **no OTP/code template exists** in `mail.ts` | `api/auth/send-verification/route.ts` |
| F7 | `sendEmail()` is the sole sender (returns `boolean`, never throws, writes `EmailLog`); templates are plain functions returning `{subject, html}` | `src/lib/mail.ts` |
| F8 | `checkRateLimit(key, max, windowMs)` — **in-process `Map`**, per-instance only; 22 call sites; `RATE_LIMITS` constants exist | `src/lib/security.ts` |
| F9 | `logSecurityEvent({type,…})` with 27 event types; `getClientIp`; `detectRegistrationAbuse` | `src/lib/security.ts` |
| F10 | **No `CallSession` model exists**; closest = `Conversation` (`sessionId: vapi_<callId>`, non-unique) + `VapiWebhookEvent` (`eventKey` unique, claim-before-upsert) | models survey |
| F11 | Claim-before-upsert via unique key + catch `11000` + conditional reclaim is the established concurrency pattern; **no MongoDB transactions anywhere** | `api/vapi/tools/route.ts` L156–209, others |
| F12 | Tool endpoint chain: rate limit → `authenticateVapiWebhook` (fail-closed 503/401) → 1MB caps → `validateVapiWebhookBody` → `extractVapiToolCalls` (≤8 entries, dup reject) → per-toolCallId claim → execute → always HTTP 200 `{results}` (flat `result` XOR `error`) | `api/vapi/tools/route.ts` |
| F13 | `useVapi.startCall(context)` already maps `context.variables` → `assistantOverrides.variableValues` (L206) then `client.start(assistantId, overrides)` (L208); **no caller passes `variables` today** | `src/hooks/useVapi.ts` |
| F14 | `@vapi-ai/web@3.1.0` `AssistantOverrides.variableValues?: object` present; `start(assistant?, assistantOverrides?)` | `node_modules/@vapi-ai/web/dist/api.d.ts` L4901/L5101, `vapi.d.ts` L209 |
| F15 | T6 runtime proof: Vapi **static tool parameters override same-named LLM arguments** — 8/8 `outcome=validation_error` against our strict Zod endpoint | `runtime-verification.md` §2/§7 |
| F16 | Strict-Zod tools reject unknown keys today (identity-claim args rejected, never echoed); registry freeze test enforces **read-only** toolset | `vapi-function-tools.test.ts` |
| F17 | Signup protections (honeypot, timing ≥3s, Turnstile, 3/h/IP, abuse detection) are **browser-form specific** | `api/auth/signup/route.ts` |
| F18 | `getAuthUser`'s legacy path uses `verifyToken` (**no blocklist check**); `verifyTokenSecure` exists but fail-opens on DB down; logout writes the blocklist | `src/lib/auth.ts`, `src/lib/jwt.ts` |
| F19 | `src/middleware.ts` matcher = `/api/backend/*` + `/dashboard/*` only — **no API auth/CSRF in middleware** | `src/middleware.ts` L71–73 |
| F20 | Test infra: jest + ts-jest (jsdom), route-level tests with module mocks, `moduleNameMapper @/*` | `jest.config.js`, `vapi-function-tools.test.ts` |

---

## 1. Scope

**In scope (Phase 3 scope lock, unchanged):**
1. Pre-call `CallSession` creation over a cookie-authenticated browser channel with a 256-bit one-time binding code (hash-only storage, 5-min TTL).
2. Trusted context delivery into `/api/vapi/tools` via Vapi static parameters + envelope cross-check (the T6-proven channel).
3. Identity states: **Case A** authenticated, **Case B** returning customer via out-of-band email code, **Case C** new customer registration (pending → verified), **Anonymous** unclaimed.
4. First write-capable tools — exactly `request_identity_verification` and `verify_identity` (+ read-only `get_identity_status`) — each with server-side authz, strict validation, idempotency, and tests.
5. Call-session ↔ customer association (server-side only), email verification through the existing `mail.ts`.

**Out of scope (explicit):** demos, quotations, invoices, payments, project activation (Phases 4–5); inbound phone identity (documented future channel); shared/Upstash rate limiting (separate cost approval); fixing pre-existing auth weaknesses (listed in `phase3-security-review.md` §9 — each needs its own approval).

---

## 2. Architecture instantiation (how this plan maps to the approved proposal)

The approved proposal (`phase3-call-context-architecture.md`) fixes the *what*; this plan
fixes the *exact changes*. Five mechanisms, all already approved in design:

```
┌─ Browser (Wall-V origin) ──────────────────────────────────────────────┐
│ 1. POST /api/vapi/call-sessions  (cookie optional, Origin-checked)     │
│    ← { callSessionId, bindingCode, expiresAt }   [raw code: browser    │
│                                                  memory only]          │
│ 2. useVapi.startCall({ variables: { wallvBinding } })                  │
│    → assistantOverrides.variableValues  (Tier 1, set at call start)    │
└────────────────────────────────────────────────────────────────────────┘
                                  │ Vapi (server-side Liquid resolve)
                                  ▼
┌─ Saved Function Tools (Vapi) ──────────────────────────────────────────┐
│ static parameters (merged AFTER LLM args, never model-visible):        │
│   wallv_binding = {{ wallvBinding }}      call_id = {{ call.id }}      │
└────────────────────────────────────────────────────────────────────────┘
                                  │ authenticated X-Vapi-Secret envelope
                                  ▼
┌─ POST /api/vapi/tools (our server) ────────────────────────────────────┐
│ a. envelope: message.call.id                       [Tier 1]            │
│ b. extract allowlisted static keys {call_id, wallv_binding}, STRIP,    │
│    cross-check call_id === envelope call.id  [mismatch → fail closed]  │
│ c. wallv_binding → SHA-256 → CallSession lookup (TTL, link rules)      │
│    → callContext = { session, state }    [absent → context = none]     │
│ d. remaining args → strict Zod (tool inputs only — never identity)     │
│ e. execute with callContext; identity ops fail closed,                 │
│    discovery fails open as unclaimed                                   │
└────────────────────────────────────────────────────────────────────────┘
```

**Key behavioral rule:** if any trusted context is missing/mismatched/expired, the three
Phase 2 discovery tools continue normally (unclaimed) — availability is preserved; the
identity tools refuse (`error` entry, audited `outcome=context_unavailable` /
`context_rejected`) — identity never guesses.

---

## 3. Data model

### 3.1 NEW — `src/models/call-session.ts` (`CallSession`) [PROPOSED]

```ts
CallSessionSchema = {
  bindingCodeHash: { type: String, required: true, index: true }, // SHA-256 hex; raw never stored
  callId:          { type: String, unique: true, sparse: true },  // stamped once, at link
  wallvUserId:     { type: Schema.Types.ObjectId, ref: "User" },  // server-side stamp only
  status: {
    type: String,
    enum: ["pending", "bound-unclaimed", "bound-authenticated",
           "bound-verified", "expired", "rejected"],
    default: "pending", index: true,
  },
  source:  { type: String, enum: ["web", "lazy"], default: "web" },
  email:   { type: String, trim: true, lowercase: true }, // delivery addr for codes (NOT identity)
  createdAt: Date, expiresAt: Date,   // expiresAt = createdAt + 5 min, indexed (TTL sweep optional)
  linkedAt: Date, verifiedAt: Date,
  timestamps: true,
}
// Indexes: {bindingCodeHash:1}, {callId:1} unique sparse, {status:1, expiresAt:1}
```

- **Entropy:** `crypto.randomBytes(32)` → 256-bit raw code (returned once); store
  `sha256(raw)` hex only.
- **TTL:** 5 minutes (`expiresAt`), checked lazily at link time **and** at every identity
  resolution; a sweep is *not* required for correctness (lazy checks suffice) — optional
  cleanup job later.
- **`callId` unique sparse:** first successful link wins; a second, different `callId`
  cannot attach (rejection path, §5).
- **No MongoDB transaction** — link uses the established claim pattern (F11):
  `findOneAndUpdate({ bindingCodeHash, status: "pending", callId: null },
  { $set: { callId, status, linkedAt } })`; on miss → read back; same `callId` ⇒
  idempotent success, different `callId` ⇒ reject + `logSecurityEvent`.

### 3.2 EXTEND (additive) — `src/models/email-verification.ts` [PROPOSED]

Existing link-token flow stays byte-compatible; new **optional** fields serve voice codes:

```ts
channel:    { type: String, enum: ["link", "code"], default: "link" }  // additive
codeHash:   { type: String }   // sha256(code + ":" + token) — per-record salt = the token itself
attempts:   { type: Number, default: 0 }
callSession:{ type: Schema.Types.ObjectId, ref: "CallSession" }  // which call requested it
userId:     made OPTIONAL (was required) — at request time no User exists yet (Case C)
// token stays unique + random (server-side handle for the record; user speaks only `code`)
// existing TTL index (expiresAt) unchanged
```

- **Why extend, not a new model:** single token store, single TTL/`used` discipline, one
  audit surface — avoids a duplicate verification system (gate requirement §5).
- `userId` optional is a **relaxation** — existing flows always supply it; no breakage.
- Lookup for verify: `findOne({ callSession, channel: "code", used: false,
  expiresAt: { $gt: now } })` then timing-safe compare of `codeHash`; consume with
  conditional `findOneAndUpdate({ _id, used: false, attempts: { $lt: 5 } }, …)` — atomic
  single-use under concurrency.

### 3.3 NOT changed

`Conversation`, `ProjectRequest`, `User` schema, `Client`, `VapiWebhookEvent` — no field
changes. (Conversation ↔ owner association is derivable later via `callId →
sessionId: vapi_<callId>`; deferred to Phase 4 by design.)

---

## 4. Endpoints & contracts

### 4.1 `POST /api/vapi/call-sessions` (NEW) — pre-call session creation

| Aspect | Spec |
|---|---|
| Auth | **Optional** — `getAuthUser()`; valid session ⇒ `wallvUserId` stamped server-side (Case A); null ⇒ anonymous (Case B/C/Anonymous) |
| Guards | JSON-only body; **Origin (or Referer) must equal `NEXT_PUBLIC_APP_URL`** (else 403 + `logSecurityEvent`); `checkRateLimit("vapi:call-session:"+ip, 10, 60_000)`; no CORS grant for credentialed cross-site POSTs |
| Body | `{}` or `{ previousCallSessionId?: string }` (rotation: previous must be `pending` ⇒ mark `expired`; bounded residual risk documented in security review §4) |
| Success | `200 { callSessionId, bindingCode, expiresAt }` — raw code returned **once**, browser memory only (never localStorage, never logged) |
| Failure | `403` origin, `429` rate, `500` (infrastructure; no internals leaked) |
| Reuse | `getAuthUser`, `getClientIp`, `checkRateLimit`, `logSecurityEvent` — no new auth code |

### 4.2 `POST /api/vapi/call-sessions/claim` (NEW) — mid-call step-up (Case A variant)

| Aspect | Spec |
|---|---|
| Auth | **Required** — `getAuthUser()` non-null else `401` |
| Guards | Origin check + `checkRateLimit("vapi:call-claim:"+ip, 10, 60_000)` |
| Body | `{ bindingCode: string }` |
| Success | `200 { status: "bound-authenticated" }` — idempotent if the session is already bound **to the same userId**; `409` (+ security event) if bound to a *different* user; `404/410` for unknown/expired codes (identical body — no oracle) |
| Rule | Stamps `wallvUserId` **from the verified cookie only**; the body carries no user identifier |

### 4.3 `POST /api/vapi/tools` (MODIFIED) — trusted-context pipeline

Insert between F12 steps 7 and 9 (after `extractVapiToolCalls`, before claim/execute):

```
TRUSTED_STATIC_KEYS = ["call_id", "wallv_binding"]   // allowlist — never extended implicitly
per entry:
  1. if arguments is object: pull allowlisted keys, validate shapes
     (strings; call_id ≤ 64 chars, wallv_binding ≤ 128 chars), REMOVE them from arguments
  2. cross-check: static call_id === envelope message.call.id
     mismatch → contextState = "rejected" + logSecurityEvent (identity fails closed;
                discovery still executes unclaimed)
  3. wallv_binding present → sha256 → CallSession lookup:
     - not found / status expired → contextState = "none" (identity refused)
     - found, status pending, TTL ok → LINK (claim pattern §3.1) →
         wallvUserId set ⇒ "authenticated"  |  else ⇒ "unclaimed"
     - found, already linked to THIS callId → resolve to its current state
     - found, linked to ANOTHER callId → contextState = "rejected" + security event
     - consumed code replayed with no/wrong callId → "rejected"
  4. remaining arguments → strict Zod (unchanged Phase 2 behavior)
  5. executeToolCall(name, args, { callId, callContext })
```

- **Audit line gains one additive field:** `ctx=none|unclaimed|authenticated|verified|
  rejected` — still never logs arguments, codes, or emails (Phase 2 hygiene preserved).
- Envelope `message.call.id` absence ⇒ `ctx=none` (fail closed for identity, open for
  discovery). [ASSUMPTION A2 — present in every spoken-test envelope so far]
- Idempotency: unchanged — replayed `toolCallId`s return the stored result without
  re-linking or re-executing (F12, Phase 2 proven).

### 4.4 Phase 3 tools (registry additions) [PROPOSED]

> All three are added to `src/lib/vapi-tools/registry.ts` behind the feature flag
> `VAPI_IDENTITY_TOOLS` (default **off** — §11). Each saved Vapi tool additionally
> declares the two static parameters (§2). The Phase 2 registry-freeze test is updated in
> the same change to assert: read-only tools unchanged + **exactly** these identity tools
> added when the flag is on + still **zero** demo/quotation/payment/project tools.

| Tool | Args (strict Zod) | Result (flat string JSON) | Authz / failure |
|---|---|---|---|
| `get_identity_status` (read) | `{}` (none) | `{state:"visitor"\|"returning"\|"verified"}` | context none/rejected → `error` entry `Identity context unavailable.` + audit `context_unavailable`/`context_rejected`. Never returns id/email/name |
| `request_identity_verification` (write) | `{ email: email(), name?: string(≤100) }` | ALWAYS `{status:"code_sent", expiresInMinutes:10}` when mail accepted; `{status:"already_recognized"}` if session already has `wallvUserId` (no code sent — prevents mid-call identity swap); `{status:"delivery_failed"}` only on transport failure (uniform across addresses → no enumeration) | Requires `ctx` resolved to a session; per-session ≤3 codes/h, per-IP via existing limits, per-email ≤3/h; invalidates prior unused codes for the session (existing `updateMany {used:true}` pattern); **creates no User at request time** |
| `verify_identity` (write) | `{ code: string /^\d{6}$/ }` | `{status:"verified"\|"invalid"\|"expired"\|"locked"\|"already_verified"}` | Requires resolved session **with** an `email` recorded; ≤5 attempts per record (atomic `$lt` increment); success = atomic consume → resolve-or-create User (§8) → stamp `wallvUserId` + `status:"bound-verified"`; **result never includes userId/email/name** |

Tool-level failures stay HTTP 200 + `error` entry (Vapi contract, Phase 2). Identity
operations **fail closed**: any context problem ⇒ no action, sanitized error, audited.

### 4.5 `useVapi` / widgets (MODIFIED, additive)

- `inline-voice-panel.tsx` + `vapi-widget.tsx`: before `startCall`, POST §4.1
  (same-origin, `credentials: "include"`); on success pass
  `variables: { wallvBinding: bindingCode }`; **on any failure start the call WITHOUT
  variables** (discovery availability preserved, identity simply unavailable).
- `useVapi.ts`: **no change required** (F13 — plumbing exists; today `startCall({firstMessage})`
  only). Binding code held in a `useRef`, discarded on call end; never rendered, never
  persisted.
- Claim flow (§4.2): exposed as an internal helper used if the user authenticates
  mid-call; not a visible UI feature in Phase 3 (logged-in-at-creation covers Case A).

---

## 5. State transitions (`CallSession.status`)

| From | To | Trigger (trusted) | Guards |
|---|---|---|---|
| — | `pending` | §4.1 create (web) | Origin, 10/min/IP, code issued once |
| — | `bound-unclaimed` | Lazy: first authenticated delivery for unknown `callId` (`source:"lazy"`) | envelope auth (F12); no code ⇒ identity-less by construction |
| `pending` | `bound-authenticated` | Link with `wallvUserId` already stamped (Case A creation) | hash + TTL + single-use claim |
| `pending` | `bound-unclaimed` | Link, anonymous (Cases B/C/Anonymous) | hash + TTL + single-use claim |
| `bound-unclaimed` | `bound-verified` | `verify_identity` success (Cases B/C) | code hash match, attempts < 5, atomic consume |
| `pending`/`bound-*` | `expired` | `expiresAt` passed, observed lazily at link/resolve | 5-min TTL |
| any | `rejected` | cross-check mismatch, foreign `callId`, replay attempt | + `logSecurityEvent`; existing binding wins |

Immutability: `wallvUserId`, **once set, never changes** — an authenticated session
refuses re-binding (`already_recognized`); a verified session refuses re-verification for
a different address. Cross-session identity swap is structurally impossible.

---

## 6. Identity cases → design mapping

| Case | Flow | Duplicate prevention |
|---|---|---|
| **A — authenticated** | §4.1 stamps `wallvUserId` from cookie → link → `bound-authenticated`. Expired browser session mid-call: nothing retroactive happens (association immutable, grants only what it had); later login → §4.2 step-up claim with fresh cookie | Id stamped server-side only; model-supplied ids rejected by Zod (F16) |
| **B — returning** | `request_identity_verification` (email is *delivery only*) → code via `mail.ts` → `verify_identity` → existing **verified** `User` matched by normalized email → link | Unique `user.email` + atomic code consume; uniform `code_sent` response (no existence oracle) |
| **C — new** | Same code flow; on success **no User exists** → create `User { role:"customer", isEmailVerified:true, emailVerified:now, isActive:true, password:bcrypt(randomBytes(32)) }` → link. Password later set via **existing** forgot-password flow (F5 family) — no new credential system | Unique index: concurrent creates → `11000` → fetch winner → link to it (F11 pattern) |
| **Anonymous** | `bound-unclaimed`, grants **zero** reads/writes; discovery tools unaffected; account creation only after code success | Unclaimed sessions are never identity-bearing |

No User record is created at code-request time (only an `EmailVerification` row) — random
spoken emails cannot litter the user collection, and request-time behavior is identical
for existing/non-existing addresses.

---

## 7. Exact file changes [PROPOSED]

**New files (6):**

| File | Purpose |
|---|---|
| `src/models/call-session.ts` | CallSession schema + indexes (§3.1) |
| `src/lib/vapi-call-context.ts` | `TRUSTED_STATIC_KEYS`, extract/strip/cross-check helpers, `resolveCallContext()` (hash, TTL, link claim), `hashBindingCode()` |
| `src/app/api/vapi/call-sessions/route.ts` | POST create/re-issue (§4.1) |
| `src/app/api/vapi/call-sessions/claim/route.ts` | POST step-up claim (§4.2) |
| `src/lib/vapi-tools/identity.ts` | Identity tool handlers (status/request/verify) + code generation/consume helpers |
| `src/lib/vapi-tools/identity.test-helpers.ts` *(only if needed — prefer inline in tests)* | — |

**Modified files (10):**

| File | Change (all additive) |
|---|---|
| `src/lib/vapi-tools/registry.ts` | Register 3 identity tools behind `VAPI_IDENTITY_TOOLS`; export flag state |
| `src/lib/vapi-tools/types.ts` | `CallContext` type (`{ callId, state, sessionId, wallvUserId? }`) |
| `src/lib/vapi-tools/executor.ts` | Thread `callContext` into handlers; audit `ctx=` field |
| `src/app/api/vapi/tools/route.ts` | Trusted-context pipeline §4.3 (between extraction and claim) |
| `src/models/email-verification.ts` | Additive fields §3.2; `userId` optional |
| `src/lib/mail.ts` | New `generateVerificationCodeEmail(code, minutes)` template (plain function, F7 pattern) |
| `src/components/ai/inline-voice-panel.tsx` | Pre-call session fetch + `variables` pass-through (§4.5) |
| `src/components/ai/vapi-widget.tsx` | Same |
| `src/__tests__/vapi-function-tools.test.ts` | Freeze-test update (flag-gated identity tools; still zero demo/quotation/payment tools) |
| `docs/vapi/business-consultant-prompt.md` | Identity section: recognize states, ask email when natural, relay-without-repeating codes, never claim success before tool confirms, **never reference any binding variable** |
| `docs/vapi/function-tools-setup.md` | Static-parameter block for all saved tools + new tool specs |

**Explicitly untouched:** Dograh stack, payments, `Conversation`/`ProjectRequest` schemas,
`src/middleware.ts`, `src/lib/auth.ts`, `src/app/api/auth/*` (pre-existing gaps reported
in the security review, not silently fixed), September design, `useVapi.ts`.

---

## 8. Email flow (Cases B/C)

1. Tool `request_identity_verification { email }` → session resolved (trusted) →
   rate gates → invalidate prior codes → `EmailVerification.create({ channel:"code",
   token: randomBytes(32).hex, codeHash: sha256(6digit + ":" + token), email, callSession,
   expiresAt: now+10min, attempts: 0 })`.
2. `sendEmail({ to: email, … generateVerificationCodeEmail(code, 10) })` — **the 6-digit
   code exists in memory only between generation and send**; DB stores its hash.
3. Visitor speaks the code → `verify_identity { code }` → timing-safe hash compare under
   attempt cap → atomic consume → resolve-or-create User (§6) → stamp CallSession
   `bound-verified`.
4. Failure modes: mail transport false → `delivery_failed` (uniform); wrong code →
   `invalid` + attempt++; 5 attempts → `locked` (record effectively dead until TTL);
   expired → `expired`. Responses never reveal whether the address has an account.
5. **Spoken-code residual:** the code enters the Vapi transcript (persisted to
   `Conversation`) — bounded by 10-min TTL, 5 attempts, single-use; redaction is offered
   as an open decision (§14 Q3).

---

## 9. Database / index implications

- New collection `callsessions` — created implicitly by Mongoose; indexes
  `{bindingCodeHash}`, `{callId: unique sparse}`, `{status, expiresAt}`.
  [ASSUMPTION A5: `autoIndex` behavior in the production build — must be confirmed before
  deploy; if disabled, an explicit index-build step is required.]
- `emailverifications` — additive optional fields only; existing unique `token` + TTL
  index unchanged; no re-index risk.
- No migration scripts, no destructive changes, no transactions (none exist today — F11).

## 10. Rollback strategy

1. **Feature flag first:** `VAPI_IDENTITY_TOOLS=off` (default) ⇒ identity tools absent
   from the registry ⇒ Vapi calls to them return the Phase 2 unknown-tool error and the
   assistant degrades to pure discovery; `CallSession` creation is harmless without them.
   Rollback in production = unset env var (instant, no deploy needed on Vercel).
2. **Dashboard rollback (manual, approval-gated):** detach static parameters / identity
   tools from the assistant — returns the exact Phase 2 configuration.
3. **Code rollback:** everything is additive on top of signed-off Phase 2; reverting the
   Phase 3 commit(s) restores byte-identical Phase 2 behavior (its 259-test suite is the
   regression oracle). DB: new collection droppable; dormant `EmailVerification` fields
   ignoreable.

## 11. Dependencies & deployment requirements

- **No new npm dependencies.** No Upstash/Redis (separate approval, unchanged).
- **No new env vars** (optional flag `VAPI_IDENTITY_TOOLS`; all crypto/limits use
  existing `JWT_SECRET`-class config and `crypto` stdlib).
- **Vapi Dashboard changes (manual, each requires explicit approval):** add the two
  static parameters to all 3 existing tools; create the 2–3 identity tools with schemas
  from the registry; attach to assistant; update prompt. → Stage 3/§12.
- **Vercel:** no config change (`vercel.json` maxDuration 30 is ample); no migration.
- **Local verification path:** same Option A recipe as Phase 2 (dev server + temporary
  tunnel + `wallv_vapi_test`) — re-approval required when reached.

## 12. Implementation stages (estimates = single developer, excl. review waits)

| Stage | Content | Size | Gate |
|---|---|---|---|
| **S1** | `CallSession` model + `vapi-call-context.ts` + create/claim endpoints + unit/route tests | M (~1d) | plan approval |
| **S2** | Tools-endpoint pipeline §4.3 + `ctx` audit field + context tests (missing/invalid/expired/replay/concurrent/cross-check) + Phase 2 regression green | M (~1–1.5d) | S1 reviewed |
| **S3** | Vapi dashboard static params + runtime forged-binding probe (T6-style: ask the model to emit `wallv_binding:"forged"`, prove delivered value is the real one) + live link E2E | S (~0.5d) | **explicit config approval** + tunnel re-approval |
| **S4** | Identity tools + `mail.ts` template + `EmailVerification` extension + widget wiring + flag | L (~1.5–2d) | S2/S3 verified |
| **S5** | Cases A/B/C end-to-end + concurrency tests + redaction tests + freeze-test update | M (~1d) | S4 reviewed |
| **S6** | Docs (`function-tools-setup`, prompt) + agent-state + sign-off package | S (~0.5d) | — |

Total ≈ **5–7 dev days** plus review gates. Each stage ends with `npm run lint` +
`npx tsc --noEmit` + `npm test` green (AGENTS.md rule).

## 13. Open questions / decisions needed from you

| # | Question | Recommendation |
|---|---|---|
| Q1 | Code parameters: **6 digits, 10-min expiry, 5 attempts** OK? | Yes — matches existing rate-limit discipline |
| Q2 | Voice-created accounts get a random unusable password; customer sets a real one later via the **existing** forgot-password flow. Acceptable? | Yes — no new credential system |
| Q3 | Spoken codes land in the Vapi transcript (persisted). Accept with TTL/attempt bounds, or add transcript redaction? | Accept for Phase 3 (bounded); revisit with transcript policy |
| Q4 | Fix pre-existing `send-verification` dead-mail bug (console.log only) in this phase? | **Separate approval** — it touches an auth route |
| Q5 | Feature flag default off until S3 runtime probe passes? | Yes |
| Q6 | Harden `getAuthUser` legacy path (`verifyToken` → `verifyTokenSecure`)? | **Separate approval** — security-review §9 |
| Q7 | Expose `get_identity_status` to the model at all (minimal disclosure vs. natural greeting)? | Yes, state-only (no PII) |

---

**STOP.** No application code, DB records, Vapi configuration, or pushes have been made
or are authorized by this document. Next required input: your review of this plan +
`phase3-security-review.md` + `phase3-test-plan.md`, then a separate explicit coding
authorization.
