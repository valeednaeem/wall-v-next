# Phase 3 Security & Threat Review (PLANNING ONLY — no code written)

> **Status:** review produced under the Phase 3 Authorization Gate. Covers the threat
> areas required by §6 of the gate. Every claim is labeled:
> **[V]** = verified in current source during this gate (file + line cited) ·
> **[A]** = assumption that cannot be proven from this repo alone ·
> **[P]** = proposed control (not yet implemented — requires coding approval).
> Companion docs: `phase3-implementation-plan.md`, `phase3-test-plan.md`.

---

## 0. Trust model summary

| Channel | Trust level | Attacker control |
|---|---|---|
| `X-Vapi-Secret` webhook header (tool endpoint) | **Trusted** — shared secret, fail-closed `[V: route.ts, vapi-webhook.ts]` | None without the secret |
| Envelope `message.call.id` (inside authenticated body) | **Trusted** — Vapi server-generated UUID, LLM has no write path `[A2]` | None (Vapi-generated) |
| Static tool parameters (`wallv_binding`, `call_id`) | **Trusted** — set at call start via `assistantOverrides.variableValues`, merged *after* LLM args `[V: T6 proof; A3 merge order]` | Model can *attempt* to emit them; our server ignores model-supplied copies (static wins, T6) and cross-checks `call_id` against the envelope |
| Model-generated tool arguments | **Untrusted — never identity** `[V: Phase 2 governing rule]` | Fully attacker-influencable via prompt injection |
| Browser cookies (`token` / NextAuth) | **Trusted for identity** (HttpOnly, signed) `[V]` | Stolen-cookie risk (pre-existing) |
| Email one-time code | **Out-of-band proof of mailbox control** `[P]` | Brute force / interception (bounded below) |

**Core invariant:** customer identity is only ever stamped server-side from (a) a valid
session cookie or (b) successful one-time-code consumption. The model can request these
flows but can never supply the identity itself.

---

## 1. CSRF and Origin/Referer validation

**Current state [V]:**
- `src/lib/csrf.ts` implements `generateCsrfToken`/`verifyCsrfToken` (HMAC, timing-safe)
  and a `requireCsrf` wrapper — **`requireCsrf` is used by no route**; exactly one route
  (`api/projects/[id]`) verifies the header manually.
- **No API route validates the request `Origin` or `Referer`.** `src/lib/cors.ts` only
  builds *response* CORS headers.
- `src/middleware.ts` matcher covers only `/api/backend/*` and `/dashboard/*` — API
  routes are unprotected by middleware.

**Threat on Phase 3 endpoints:** a cross-site page POSTing to
`POST /api/vapi/call-sessions` with the victim's cookies (CSRF) could mint binding
sessions on behalf of a logged-in user, or spam the endpoint. Because the binding code is
returned **only in the JSON response body** (SameSite cookies + no CORS grant mean a
cross-origin page cannot read the response), a classic CSRF attacker *cannot obtain the
code* — but can still cause state churn and rate-limit exhaustion.

**Controls [P]:**
1. Both new endpoints enforce **Origin (fallback Referer) must equal
   `NEXT_PUBLIC_APP_URL`** → 403 + `logSecurityEvent` on mismatch. This is stricter than
   the CSRF-token pattern and needs no client plumbing.
2. Endpoints return sensitive material (`bindingCode`) only in the response body; no
   cookies are set by these routes, so login CSRF / session fixation via these routes is
   structurally impossible.
3. Existing `checkRateLimit` (10/min/IP) bounds CSRF-driven spam.

**Residual risk:** if the site is ever served under an alias domain, the Origin allowlist
must be extended — documented in the plan's open questions.

**Unrelated but flagged [V]:** the rest of the API surface has no Origin enforcement
today (pre-existing; listed in §9 for separate approval — not silently changed in Phase 3).

---

## 2. SameSite cookie behavior

**Current state [V]:**
- Legacy `token` cookie: `httpOnly: true`, `secure` in production, **`SameSite` = `lax`
  in `createSession.ts` but `strict` in the login/signup routes** (inconsistent).
- NextAuth session cookie: library defaults (no custom options in repo).
- CSRF cookie: `sameSite: "strict"`, non-HttpOnly.

**Threat:** `Lax` still sends the cookie on top-level cross-site *GET* navigations —
irrelevant here since both new endpoints are **POST** (Lax does not send cookies on
cross-site POST), so ambient-credential CSRF against Phase 3 endpoints is already
mitigated at the cookie layer for POST. Combined with the Origin check (§1), defense is
layered.

**Controls [P]:** no cookie changes in Phase 3. The `lax`/`strict` inconsistency is a
pre-existing hygiene issue recorded in §9 (separate approval; changing it could break
OAuth redirect flows, so it must not be bundled into Phase 3).

**Unprovable [A]:** exact NextAuth cookie attributes depend on library defaults/version —
not asserted from repo source alone.

---

## 3. Session fixation and session rotation

**Current state [V]:** login/signup issue a **fresh signed JWT** on authentication (no
pre-auth session id to fixate); logout revokes via `token-blocklist`. There is no
server-side session id that an attacker could set beforehand.

**Threat on Phase 3:** "session fixation" in this design maps to **binding-code fixation**
— an attacker obtaining a victim's binding code and starting a call with it, hoping to
inherit the victim's later identity claim.

**Controls [P]:**
1. The binding code is returned only to the browser that requested it (body-only, §1) and
   lives in memory for ≤ 5 minutes.
2. `CallSession.wallvUserId` is stamped **only** from the request's own verified cookie
   (claim endpoint) or from verified email code — never from the code itself. Possessing
   a code grants **zero** customer-data access (architecture requirement, unchanged).
3. **Rotation:** creating a new session can mark the previous `pending` session `expired`
   (`previousCallSessionId`). Race window: an attacker who race-requests a replacement
   between the victim's requests could invalidate the victim's pending session — impact is
   *denial of one call attempt*, not identity compromise (new code is issued to the
   victim's browser anyway). Residual risk accepted and documented.
4. **Mid-call login (Case A variant):** the `claim` endpoint stamps identity from the
   *current* request's cookie — an expired/rotated browser session yields `401`, so no
   stale privilege is transferred (test 16).

**Unprovable [A]:** we cannot prove from source that no other component reflects the
binding code into a cookie or URL. Mitigated by design review: the code is never written
to cookies, URLs, localStorage, or logs (enforced by tests — see test plan 17).

---

## 4. Binding-code entropy, hashing, expiry, replay, races

| Property | Design [P] | Rationale |
|---|---|---|
| **Entropy** | `crypto.randomBytes(32)` → 256-bit code | Far above the ≤64-bit online-guessing bound; generated server-side with CSPRNG |
| **Storage** | Only `sha256(raw)` hex stored; raw returned once | DB leak does not yield usable codes; matches existing `hashToken` precedent `[V: jwt.ts]` |
| **Expiry** | 5 minutes, checked at link **and** at every identity resolution (lazy — no cron dependency) | Short window bounds stolen-code usefulness; lazy check is instance-independent |
| **Single-use** | Link sets `callId` + status via conditional `findOneAndUpdate({status:"pending", callId:null})` | Second link attempt on the same code finds no matching doc → rejected |
| **Replay** | Code replayed with no/wrong `callId` after link → `rejected` + security event | `callId` unique-sparse index makes "two calls, one code" impossible at the DB level |
| **Races** | Concurrent link attempts: only one `findOneAndUpdate` matches `callId:null`; the loser reads back → same `callId` ⇒ idempotent, different ⇒ reject | Same claim-before-upsert pattern already proven in the tool endpoint `[V: route.ts L156–209]` |
| **Timing** | Hash comparison is on SHA-256 digests (non-secret-equivalent) looked up by equality; code compare for OTP uses timing-safe compare of hashes | No practical timing oracle on secret material |

**Enumeration:** link/claim failures return uniform bodies (`404/410` identical) and are
rate-limited 10/min/IP.

**Unprovable assumptions [A]:**
- **A3:** Vapi merges saved-tool static parameters **after** LLM-generated arguments for
  *every* parameter (T6 proved it empirically for our endpoint across 8 retries, but the
  merge order is not contractual documentation we can cite). *Mitigation:* server-side
  cross-check of `call_id` vs the authenticated envelope — even if A3 failed, a
  model-supplied `wallv_binding` would be paired with a `call_id` that must equal the
  envelope; and even a *correct* binding passed by the model only reaches the legitimate
  call's own session (see §5).
- **A4:** `randomBytes` is not in a forked/seeded state — standard Node.js assumption.

---

## 5. Call ID association and cross-call isolation

**Threat:** attacker session A tries to bind session B's call, or a model injects another
call's binding code to cross-associate.

**Controls [P]:**
1. `callId` stamped once, `unique: sparse` — a second call id cannot attach to a bound
   session (DB-enforced, race-proof).
2. Cross-check `static call_id === envelope message.call.id`; mismatch ⇒ `ctx=rejected`,
   identity fails closed, `logSecurityEvent`.
3. Even if a model emitted a *valid* binding code belonging to a different call (prompt
   injection), the cross-check pairs it with the *current* envelope call id → mismatch →
   rejected. The code alone never overrides the envelope.
4. Lookup key = `sha256(code)`; sessions are per-call, so a valid code for the *same*
   call resolving that call's own session is the intended behavior, not leakage.
5. Tool results never include `callId`, `callSessionId`, or `wallvUserId`.

**Unprovable [A]:** **A2** — that `message.call.id` is present and Vapi-generated in
every tool-call envelope. Evidence: present in all Phase 2 spoken tests (runtime-verification),
and Vapi's documented payload shape; but absence handling is still coded as fail-closed
(`ctx=none`) so a surprise absence degrades availability of identity only, never security.

**Cross-call isolation test:** test plan #15.

---

## 6. Static parameter precedence and model argument spoofing

**Established [V]:** T6 (runtime-verification §7) demonstrated static parameters
overriding model-generated arguments — 8/8 strict-validation failures when the static
value was invalid, regardless of what the model produced. Strict Zod schemas reject
unknown keys, so a model that *does* emit `wallv_binding`/`user_id`/`email` as ordinary
tool arguments has them rejected (or stripped, §4.3) before execution.

**Controls [P]:**
1. `TRUSTED_STATIC_KEYS = ["call_id", "wallv_binding"]` — an explicit allowlist; the
   pipeline **removes** these keys from model-supplied `arguments` before Zod validation,
   so even a coincidental model emission never reaches logic as an identity claim.
2. Identity is resolved server-side from the extracted code → hash → DB; model text is
   never consulted.
3. `verify_identity` accepts only `{code}` — a model-supplied `userId`/`email` argument
   is rejected by schema (`additionalProperties: false`).

**Unprovable [A]:** **A3** (above) — merge order. **A6:** we cannot prevent Vapi's model
from *hallucinating* a code value; we can only ensure a hallucinated value fails hash
lookup (astronomically unlikely to collide) — which is the correct fail-closed outcome.

---

## 7. Email verification expiry, brute force, enumeration, replay

**Current state [V]:** `EmailVerification` has `token` unique, `expiresAt` + TTL index,
`used` flag; `verify-email` is idempotent and anti-enumeration; `send-verification`
rate-limits 3/h/IP — **but never sends mail (console.log only)** and there is no OTP
template. Phase 3 extends rather than duplicates (plan §3.2).

**Controls [P]:**
| Threat | Control |
|---|---|
| Expiry | Code records: 10-minute `expiresAt`, checked at verify; TTL index reuses existing field |
| Brute force | 5 attempts per record (atomic `$lt` increment → `locked`), plus per-session 3 codes/h and per-IP limits via existing `checkRateLimit` |
| Enumeration | `request_identity_verification` returns identical `code_sent` for existing/non-existing addresses; no account is created at request time; failure modes (`delivery_failed`) uniform across addresses |
| Replay | Atomic consume: `findOneAndUpdate({_id, used:false, attempts<5}, {used:true})` — exactly one concurrent winner; success path never re-runnable (`already_verified` on later attempts) |
| Code storage | `sha256(code + ":" + token)` — per-record salt = the record's own random token; DB compromise ≠ code compromise |
| Mail-content secrecy | 6-digit code exists in process memory only between generation and `sendEmail` `[P]` |

**Residual risks (documented, accepted for Phase 3):**
- The spoken code enters the Vapi transcript → persisted in `Conversation.voiceAgent.transcript`.
  Bounded by 10-min TTL + 5 attempts + single-use. Redaction = open question Q3.
- `sendEmail` failure returns `false` without throwing — handled as `delivery_failed`
  (uniform), no crash path leaks state.
- SMTP transport is a pre-existing trust dependency (unchanged).

**Unprovable [A]:** **A7** — email delivery latency/ordering (a user could receive two
codes if they re-request; design invalidates prior codes, so only the latest works — the
older one failing is indistinguishable from a wrong code, which is fine).

---

## 8. Concurrent registration and unique-index conflicts

**Current state [V]:** `User.email` is `unique` + lowercase; signup does a duplicate
check then create; **no MongoDB transactions exist anywhere in the repo** — the
established pattern is unique-key claim + catch `11000` + refetch (used in vapi/dograh/
social webhooks).

**Threat:** two concurrent voice verifications for the same email both attempt `User.create`.

**Controls [P]:**
1. On `11000` from `User.create` during Case C resolution → fetch the winning user by
   email and link the CallSession to it (never create a second account, never error the
   verification as failed).
2. The verified-email match for Case B is by normalized (lowercase/trimmed) email, so the
   unique index is the single source of truth for ownership.
3. Only **verified** emails own an account (account created only on successful code
   consumption), so "duplicate customer" cannot arise from concurrent unverified signups
   — there are none.

**Race window analysis:** worst case = two sessions verify the same email simultaneously →
both attempt create → one wins, other refetches → both sessions link to the *same* user.
Correct outcome (one account, two associations). Test plan #13 + concurrency block.

**Unprovable [A]:** none material — this relies only on MongoDB unique-index semantics.

---

## 9. Expired browser sessions

**Current state [V]:** JWT `expiresIn: 1d` (login route) / `1d` (`signToken`); cookie
maxAge 24h–7d; `getAuthUser` falls back NextAuth → legacy cookie → null.

**Threat:** a user's browser session expires mid-call; or an attacker replays an old
cookie after logout/rotation.

**Controls [P]:**
1. Case A identity is stamped **once, at session creation or claim**, and is immutable.
   Expiry mid-call does not *grant* anything new; the association persists as an audit
   fact (what already happened), and later privileged actions still require fresh
   authentication.
2. `claim` requires a **currently valid** cookie — expired/rotated sessions get `401`
   (test 16). No ambient re-validation gap.
3. Logout writes to `token-blocklist` — but **`getAuthUser`'s legacy path uses
   `verifyToken`, which does NOT check the blocklist** `[V]` — a logged-out-but-unexpired
   cookie still authenticates API calls today. This is a **pre-existing weakness**
   (see §14) that Phase 3 does not worsen: Phase 3 reads `getAuthUser()` like every other
   route. Hardening (`verifyTokenSecure`) needs separate approval (Q6) because
   `verifyTokenSecure` itself fail-opens when the DB is down `[V]`.

---

## 10. Anonymous → verified identity transitions

**Controls [P]:**
1. State machine (plan §5) only advances on trusted events: cookie claim or atomic code
   consumption. No state is reachable from model text.
2. `wallvUserId`, once set, never changes — a `bound-verified` session refuses
   re-verification for a different address (`already_verified`), structurally preventing
   identity swap mid-call.
3. Anonymous sessions (`bound-unclaimed`) carry **zero** grants: identity tools refuse
   without a resolved session; discovery tools run but return only public catalog data
   `[V: Phase 2 read-only freeze]`.
4. `get_identity_status` returns only `visitor|returning|verified` — never id, email, or
   name — so the anonymous→verified boundary is observable without leaking data.
5. Premature account creation is impossible: no `User` row exists until code success
   (plan §6).

**Unprovable [A]:** none — this is fully enforceable in our own code and covered by
tests 2, 9, 14.

---

## 11. Sensitive data leakage (prompts, tool results, logs, errors)

**Current state [V]:** Phase 2 established the hygiene: results are flat strings, audit
lines log tool name + outcome only (never arguments), errors are sanitized
(`unknown_tool` event without payload), `VapiWebhookEvent.result` is capped (8000).

**Threats & controls [P]:**
| Channel | Control |
|---|---|
| **Prompts / variables** | Binding code travels as a `variableValues` entry — **not** interpolated into the model-visible system prompt `[A3-adjacent: we do not add it to any prompt; Vapi resolves `{{wallvBinding}}` only where a saved tool declares it]`. Prompt doc explicitly forbids referencing binding variables. |
| **Tool results** | Identity tools return state enums/statuses only — no `userId`, email, name, `callSessionId`, or code echoes (schema-enforced in tests 8, 9, 17) |
| **Logs** | Audit gains only `ctx=` state label; codes/emails/userIds never logged; `logSecurityEvent.details` receives only state labels |
| **Errors** | Tool failures return generic sanitized strings (Phase 2 pattern); unknown/expired codes → identical `Identity context unavailable.` |
| **DB** | Only hashes stored (binding + OTP) |
| **Transcript** | Spoken OTP lands in `Conversation` transcript — bounded residual (Q3, §7) |

**Test:** test plan #17 scans log calls, tool results, and audit fields for the literal
code values and raw secrets.

**Unprovable [A]:** **A8** — what Vapi itself logs/persists server-side about variable
values. We cannot audit Vapi's internals; we rely on their documented tier model and keep
the code's blast radius bounded by TTL/single-use. Recorded as an accepted platform
assumption.

---

## 12. Abuse and rate limiting across multiple Vercel instances

**Current state [V]:** `checkRateLimit` is an **in-process `Map`** — per-instance only.
On Vercel serverless (multiple instances, ephemeral), effective limits are `N × max` where
N = instance count, and resets are not coordinated. This affects the **existing** 22 call
sites (webhooks, login, AI endpoints) equally — a known, documented limitation
(`security.ts` comment) tied to the standing "shared rate limiting pre-rollout" item.

**Phase 3 controls [P]:**
1. New endpoints key on client IP with conservative caps (10/min) — bounded even if
   multiplied by instance count.
2. OTP brute force is **NOT instance-scoped**: attempt counting lives on the
   `EmailVerification` document (`attempts`, atomic `$lt` increment), so 5-attempt lockout
   is global regardless of which instance serves the request. Same for single-use consume
   and binding single-link (MongoDB-enforced). **The security-critical limits are
   DB-backed; only the anti-spam limits are instance-local.**
3. Tool endpoint already rate-limits per Vapi egress IP (60/min) — coarse but adequate
   given webhook-secret auth.

**Explicitly out of scope:** Upstash/Redis shared limiter — requires separate cost and
dependency approval (unchanged standing item). No dependency is added in Phase 3.

---

## 13. Pre-existing weaknesses inventory (NOT fixed by Phase 3 — separate approval each)

These were surfaced during this gate's source survey. None are made worse by Phase 3;
none are silently changed. Each needs your explicit decision (plan Q4/Q6):

| # | Finding [V] | Location | Suggested separate action |
|---|---|---|---|
| W1 | `getAuthUser` legacy path uses `verifyToken` (no blocklist check); `verifyTokenSecure` fail-opens on DB down | `src/lib/auth.ts`, `src/lib/jwt.ts` | Harden with fail-closed semantics |
| W2 | `SameSite` inconsistency: `lax` (`createSession.ts`) vs `strict` (login/signup) | three files | Unify (risk: OAuth redirect flows) |
| W3 | `requireCsrf` exported but unused; no Origin validation on any API route | `src/lib/csrf.ts`, API routes | Roll Origin check across mutating routes |
| W4 | `send-verification` never sends email (console.log) and only accepts the legacy cookie | `api/auth/send-verification/route.ts` | Fix mail + cookie path |
| W5 | Rate limiting is per-instance in-process Map | `src/lib/security.ts` | Shared store (cost approval) |
| W6 | `verifyCaptcha` fail-opens when Turnstile unset | `src/lib/security.ts` | Fail-closed in production |
| W7 | Tool-endpoint rate-limit key = Vapi egress IP (coarse) | `api/vapi/tools/route.ts` | Acceptable given secret auth |

---

## 14. Unprovable assumptions (consolidated)

| # | Assumption | Impact if wrong | Mitigation |
|---|---|---|---|
| A1 | Vapi never exposes `variableValues` to the LLM context | Code usable by model → but cross-check + hash still bound it to the real call; worst case = model can act *within its own call*, which it could anyway | Cross-check, TTL, single-use; verify in S3 runtime probe |
| A2 | `message.call.id` present & Vapi-generated in every envelope | Identity unavailable (`ctx=none`) | Fail-closed default |
| A3 | Static params merged after LLM args (T6 empirical, not contractual) | Model-supplied binding could win → still cross-checked vs envelope | T6 evidence + envelope cross-check + allowlist strip |
| A4 | Node `crypto.randomBytes` is CSPRNG | Weakened codes | Standard platform assumption |
| A5 | Mongoose `autoIndex` creates indexes in production build | Lookup slow / uniqueness not enforced | Confirm before deploy; explicit index step if disabled |
| A6 | Hallucinated codes fail hash lookup (no practical collision) | Unauthorized match (negligible) | 256-bit binding, 6-digit+salted OTP with 5 attempts |
| A7 | Email delivery behaves (ordering/latency) | Latest-code invalidation confusion | Prior codes invalidated; uniform responses |
| A8 | Vapi platform-side logging of variables is acceptable | Third-party exposure | TTL/single-use bound blast radius; no prompt interpolation |
| A9 | `@vapi-ai/web@3.1.0` passes `variableValues` verbatim | Binding never arrives → identity unavailable | Already verified in SDK types `[V]`; runtime probe S3 |

---

## 15. Verdict

The Phase 3 design **does not introduce a new identity trust path** — it reuses the
verified session cookie and the existing mail/verification infrastructure, and routes all
model-influenced channels through fail-closed server-side resolution. The highest-risk
residual items are: (a) unprovable Vapi platform behaviors (A1–A3, A8), bounded by
envelope cross-check + TTL; (b) the instance-local rate limiter (W5), mitigated by
DB-backed security-critical counters; (c) pre-existing auth weaknesses (W1–W4), each
flagged for separate approval rather than bundled.

**Security review status: PASS for planning.** Implementation remains blocked pending your
explicit coding authorization.
