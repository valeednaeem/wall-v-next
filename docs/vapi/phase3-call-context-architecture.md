# Phase 3 Call-Context Architecture (PROPOSAL — not approved, not implemented)

> **Status:** proposal for review. Phase 3 coding must not begin until (a) runtime
> verification (`runtime-verification.md`) passes and (b) this architecture is explicitly
> approved.
> **Governing rule (from the Phase 2 review):** a model-generated tool argument is never
> proof of identity. The assistant could omit, alter, or hallucinate an argument. Identity
> context must travel through channels the LLM cannot write to.

## 0. Trusted-context foundation (official Vapi mechanics)

Vapi documents a **three-tier trust model** for values that can reach a tool call
(docs.vapi.ai → *How tool variables work*):

| Tier | Examples | Use as security boundary? |
|---|---|---|
| **1 — server-trusted** (signaling, validated call-start payload, server clock; **LLM has no write path**) | `{{ call.id }}` (server-generated UUID), `{{ customer.number }}` (SIP/Twilio signaling), any `assistantOverrides.variableValues` key set at call start | **Yes** |
| **2 — conversation-derived** | `{{ messages }}`, `{{ transcript }}`, prompt-with-user-input | No |
| **3 — LLM-derived** | extraction aliases, handoff arguments, `function.parameters` filled by the model | **Never** |

Two delivery channels from Tier 1 to our server, both **outside** the model's control:

1. **The authenticated envelope.** Every Vapi delivery to our endpoints carries
   `message.call.id` inside a request authenticated by the saved Custom Credential
   (`X-Vapi-Secret`) or an HMAC credential. The model cannot alter this envelope.
2. **Static tool parameters.** A saved Function tool (modern `assistant.model.tools[]`)
   may declare a top-level `parameters: [{key, value}]` array ("Static Body Fields" in the
   dashboard). Values support Liquid (`{{ call.id }}`, `{{ wallvBinding }}`), are resolved
   **server-side at fulfill time**, are **never shown to the model**, and are **merged after**
   LLM-generated arguments — so a static key **overrides** any same-named key the model emits.
   Vapi's own docs cite "a per-call HMAC nonce" as a canonical use.

**Consequence:** trusted context demonstrably reaches the server without relying on
model-controlled arguments. HMAC is used where its delivery is secure (request credentials,
optionally body signing) — never as a token the language model can invent or modify.

> **Phase 3 integration gotcha (must be handled):** static parameters arrive *merged into*
> `function.arguments`. Our strict Zod schemas currently reject unknown keys, so Phase 3
> validation must first **extract an allowlist of trusted keys** (`call_id`, `wallv_binding`),
> strip them, strict-validate the remainder against the tool schema, then **cross-check**
> `call_id === message.call.id` from the envelope (both are Tier 1; a mismatch = fail closed
> for identity). Regression tests required for: static-key extraction, LLM-emitted same-name
> override attempt, envelope mismatch, and unknown-key rejection for everything else.

## 1. Where and when the call session is created

New collection **`CallSession`** (Phase 3; no changes to `Conversation`/`ProjectRequest`):

```
CallSession {
  callId?: string          // unique once stamped (Vapi call UUID)
  bindingCodeHash: string  // SHA-256 of the one-time binding code (raw never stored)
  wallvUserId?: ObjectId   // stamped server-side ONLY (see §6)
  status: "pending" | "bound-unclaimed" | "bound-authenticated"
        | "bound-verified" | "expired" | "rejected"
  createdAt, expiresAt, boundAt?, claimedAt?
}
```

Creation happens at **call start**, two paths:

- **Primary (web calls from the site):** the browser calls
  `POST /api/vapi/call-sessions` **before** `vapi.start()`. The request is authenticated by
  the normal Wall-V session cookie (logged-in) or is anonymous. The server creates a
  `pending` session with a **256-bit random binding code** (only the hash is stored), TTL
  **5 minutes**, and returns the raw code to that browser once.
- **Fallback (phone/inbound or missed pre-call):** the first **authenticated** Vapi delivery
  for an unknown `callId` lazily creates a session in `bound-unclaimed` — calls without a
  binding still get a resolvable session, never an error.

## 2. How the Vapi call ID is obtained and associated

The browser does not assert the association over its own channel (a client claim could be
made with someone else's callId). Instead the pairing is proven **server-to-server**:

1. Browser starts the call with `assistantOverrides.variableValues = { wallvBinding: <code> }`
   (Tier 1 — set at call start; the model has no write path during the conversation).
2. Each saved Function Tool declares a **static parameter**
   `wallv_binding = {{ wallvBinding }}` (and `call_id = {{ call.id }}`).
3. On the first tool delivery for the call, our endpoint reads `wallv_binding` from the
   merged arguments, cross-checks `call_id` against the envelope's `message.call.id`,
   hashes the code, and — if it matches a `pending` session within TTL — stamps `callId` on
   it. The code is **single-use**: marked consumed on first successful link.

So `callId ↔ session` linkage is established only when **both** sides agree: a session
pre-created over an authenticated Wall-V channel, **and** a binding code delivered inside a
Vapi-authenticated transport. The value's integrity does not depend on the model behaving.

## 3. How the HMAC is generated and verified

HMAC is deliberately **not** the vehicle for identity context. Its roles:

- **Request authentication (existing, Phase 2):** saved Vapi Custom Credential →
  `X-Vapi-Secret`, timing-safe compare, fail-closed (503 unconfigured / 401 mismatch).
  Optional hardening (documented, not required): Vapi **HMAC credential type** — Vapi signs
  the resolved request body + timestamp with a shared secret; we verify signature *and*
  freshness, so even the channel proves body integrity, not just sender.
- **Binding code integrity (optional):** the binding code may be generated as
  `HMAC-SHA256(serverSecret, sessionId ‖ nonce)` truncated to 256 bits, letting the server
  verify structural integrity statelessly; single-use consumption is still tracked server-side
  (hash lookup) so replay is bounded.
- **What HMAC is never:** a value that appears as a model-generated tool argument, a
  long-lived bearer of identity, or something the assistant can mint. No signed token ever
  travels through `function.parameters`.

## 4. How the tools endpoint obtains the signed/trusted context

Order of reads in `/api/vapi/tools` (Phase 3 changes):

1. Envelope: `message.call.id` (Tier 1, authenticated channel).
2. Static keys extracted from merged arguments (allowlist: `call_id`, `wallv_binding`),
   stripped before schema validation; `call_id` must equal the envelope value.
3. `wallv_binding` → `CallSession` lookup (hash, TTL, single-use) → current identity state.
4. Remaining arguments → strict Zod (tool inputs only).

`function.arguments` that are *not* static are treated purely as **tool inputs** (what the
caller said). They can influence *what the tool does*, never *who the caller is*.

## 5. Why the language model cannot forge or alter identity context

Defence in depth, each layer testable:

1. **Schema layer:** identity keys are absent from every tool's `function.parameters` — the
   model is never offered `userId`/`email`/`accountId` fields; strict Zod rejects unknown keys
   (existing test: `userId` claim → rejected, never echoed).
2. **Merge layer:** static parameters override same-named LLM arguments at fulfill time —
   even a model emitting `wallv_binding: "forged"` loses to the server-resolved value.
3. **Source layer:** Tier-1 values (call id, signaling) have no LLM write path mid-call
   (Vapi trust model, cited above).
4. **Channel layer:** identity is read only from envelope + static channels; a binding code
   echoed into ordinary arguments is *ignored* (arguments are never an identity source).
5. **Out-of-band layer:** the only secrets the model can legitimately *relay* (not fabricate)
   are email-verification codes delivered to the mailbox owner's inbox and validated
   server-side against single-use, hashed, expiring tokens — possession proof, not assertion.
6. **Cross-check layer:** static `call_id` ≠ envelope `message.call.id` → identity fails
   closed to unbound + security event (misconfiguration or tampering).

## 6. How authenticated Wall-V sessions are associated with Vapi calls

- The pre-call `POST /api/vapi/call-sessions` is authenticated by the **session cookie**
  (NextAuth/JWT — the same helpers as the dashboard). `wallvUserId` is stamped **server-side
  from the verified session**; no user id is ever accepted from a payload, query, tool
  argument, or the Vapi call object.
- Result: session status `bound-authenticated` after linking. The model may *learn* the
  caller is recognized (via a read-only tool result like "returning customer"), but it cannot
  *choose* which account is recognized.
- Association is an **enrichment**, not an authentication: every identity-bearing action
  (registration, verification, later writes) still goes through its own authorization +
  validation + idempotency path.

## 7. How anonymous visitors remain unclaimed until verified

- Anonymous pre-call creation yields `wallvUserId: null`, status `bound-unclaimed`.
- An unclaimed session **grants nothing**: no account data is readable, no records are
  written to any customer. It only carries call context (transcript association for the
  eventual verified owner).
- Identity binds only via:
  1. **Email verification (primary):** visitor states an email during the call → server
     sends a verification code/link through the **existing** `src/lib/mail.ts` service →
     the code is submitted in a later tool call → validated server-side (single-use, hashed,
     short expiry, rate-limited per address/IP) → account created `pending`→`verified` or
     existing verified account linked (`bound-verified`). The model relays the code; it cannot
     mint one. Unverified addresses never gain access to existing accounts, requirements,
     or demos (explicit review condition).
  2. **Step-up claim:** a later request presenting a still-valid unconsumed binding code
     **plus** a fresh authenticated Wall-V session may claim the session (for the
     logged-in-mid-call case). Never arguments alone.
- Duplicate prevention: registration paths must resolve by **verified email** before insert
  (unique index + upsert-under-claim), so two calls for the same person never fork accounts.

## 8. How expired, duplicated, replayed, or mismatched contexts are rejected

| Condition | Detection | Response |
|---|---|---|
| **Expired** | `expiresAt` (5 min) checked at link time *and* at every identity resolution | no link / no identity; status → `expired`; read-only tools continue unclaimed (availability preserved) |
| **Duplicated code use** | hash lookup finds code already consumed | reject link + `logSecurityEvent`; second call stays unclaimed |
| **Replayed delivery** | existing per-`toolCallId` idempotency (Phase 2) replays stored result — never re-executes; binding code consumed once regardless | same result, no re-link |
| **callId already bound to another session** | unique `callId` index | reject mismatch + security event; existing binding wins |
| **Static `call_id` ≠ envelope** | cross-check (§5.6) | identity fails closed; event logged; discovery tools continue |
| **Wrong/absent code** | hash miss / missing static key | stay `bound-unclaimed`; never guess identity |
| **Forged identity in arguments** | strict Zod unknown-key rejection (§5.1) | validation error entry (HTTP 200 contract), audited |

**Failure policy:** identity operations fail **closed**; read-only Phase 2 discovery tools
fail **open as unclaimed** so a context glitch never breaks the conversation.

## Residual risks (stated honestly)

1. **Semi-exposure of the binding code:** Tier-1 `variableValues` exist in the call context;
   if ever interpolated into the prompt, the model (and provider) could see the code. A leaked
   code alone can only *associate* a call with a pre-created session — it never authenticates
   (all identity actions require email verification or cookie-authenticated step-up), expires
   in ≤5 minutes, and is single-use. Mitigation: never reference `{{ wallvBinding }}` in any
   prompt or tool description.
2. **Stronger future variant:** backend-initiated calls (`POST /call` from our server) set
   `variableValues` strictly server-side — Tier 1 with zero client involvement. Recommended
   when voice moves to phone/outbound; not required for the web-widget flow.
3. **Dependency on Vapi merge semantics:** static-over-LLM override is documented behavior;
   runtime verification should include one deliberate forged-argument test (ask the model to
   "call the tool with wallv_binding=forged" and confirm the delivered value is the real one).

## Phase 3 scope lock (from the review — unchanged)

In scope: registration with `pending/unverified` status; returning-customer identification
**without duplicate accounts**; recognition of existing logged-in customers; secure email
verification via existing mail service; secure call-session↔customer association (this
document); first write-capable tools **only after** server-side authorization, validation,
idempotency, and tests exist for each.
**Out of scope:** demos, quotations, invoices, payments, project activation — Phases 4–5.

## Conditional-approval verification requirements (2026-11-15) — status

The architecture received **conditional design approval**. The 8 required verifications,
with results:

| # | Requirement | Status | Evidence / design response |
|---|---|---|---|
| 1 | Installed `@vapi-ai/web` supports per-call `assistantOverrides.variableValues` | ✅ **VERIFIED** | Installed **`@vapi-ai/web@3.1.0`** (`package.json` `^3.1.0`). `node_modules/@vapi-ai/web/dist/api.d.ts`: `export interface AssistantOverrides` (L4901) includes `variableValues?: object` (L5101, LiquidJS docs). `dist/vapi.d.ts` L209: `start(assistant?, assistantOverrides?: AssistantOverrides, ...)`. Wall-V **already uses this path today**: `src/hooks/useVapi.ts` L198–208 builds `assistantOverrides { firstMessage?, variableValues? }` and calls `client.start(assistantId, assistantOverrides)` — `context.variables` → `variableValues`. Phase 3 reuses this exact plumbing to carry `wallvBinding`; no new SDK surface required. |
| 2 | `wallvBinding` lives in Vapi server-side static `parameters`, never model-facing `function.parameters` | ✅ **BY DESIGN** | §0 channel 2: each saved Function Tool declares top-level `parameters: [{key:"wallv_binding", value:"{{ wallvBinding }}"}, {key:"call_id", value:"{{ call.id }}"}]` ("Static Body Fields"). These are outside `function.parameters` JSON Schema — the model is never offered the fields; Vapi resolves Liquid server-side at fulfill time and merges AFTER LLM args (static wins collisions). Runtime test in `runtime-verification.md` §8 (forged-argument probe) validates merge precedence live. |
| 3 | Binding code injected by trusted call-start plumbing, not the LLM | ✅ **BY DESIGN** | Chain: cookie-authenticated `POST /api/vapi/call-sessions` issues code → browser passes it as `context.variables.wallvBinding` into the existing `useVapi.startCall()` → `assistantOverrides.variableValues` set **at call start** (Tier 1; Vapi docs: LLM has no write path to it mid-call) → static param `{{ wallvBinding }}` re-delivers it per tool call. The model never generates, sees, or mutates the code at any point. |
| 4 | Binding code cannot independently authorize customer-data access | ✅ **BY DESIGN** | §7: the code only *associates a call with a pre-created session*. Identity actions require email verification (possession of the mailbox) or cookie-authenticated step-up. Unclaimed/bound-unclaimed sessions grant zero reads/writes on customer data. Leaked code = at most transcript association for ≤5 min, single-use. |
| 5 | Code never returned to the model, embedded in tool results, or written to logs | ✅ **ENFORCED RULES** | (a) Never referenced in any prompt/tool description (residual risk §1). (b) `wallv_binding` is stripped server-side at the endpoint (§4 step 2) **before** validation/execution — it can never appear in a tool `result` (results are catalog-derived strings anyway). (c) Audit lines log tool name/outcome/duration/callId only — **never arguments** (Phase 2 rule, extended to binding keys); a dedicated redaction test asserts `wallv_binding` values never appear in log output or response bodies. (d) `CallSession` stores only `SHA-256(code)`. |
| 6 | Call-session creation endpoint protected against CSRF, abuse, replay, excessive creation | ✅ **DESIGN ADDED** | `POST /api/vapi/call-sessions`: **CSRF** — session-cookie auth + `Origin`/`Referer` must match `NEXT_PUBLIC_APP_URL` (reject otherwise), `SameSite=Lax` cookies, JSON-only body, no CORS grant for credentialed cross-site POSTs. **Rate limit** — `checkRateLimit("vapi:call-session:<ip>", 10, 60_000)` (10/min/IP; process-local now, shared store when rate-limit gate lands). **Replay** — code single-use (hash consumed on link), 5-min TTL, `createdAt`-based sweep marks pending sessions `expired`. **Excessive creation** — per-IP cap above + one *active* pending session per browser session (re-issue rotates the old code, so sessions cannot accumulate); orphaned pendings are never identity-bearing and expire harmlessly. |
| 7 | Explicit behavior for browser / logged-in / anonymous / inbound-phone | ✅ **MATRIX ADDED** | See behavior matrix below. |
| 8 | Unverified visitor cannot claim an existing customer account by supplying an email | ✅ **BY DESIGN** | §7 + Phase 3 scope: supplying an email **claims nothing** — it only triggers a verification code sent to that mailbox via `src/lib/mail.ts`. Binding occurs solely on successful code validation (single-use, hashed, short expiry, rate-limited per address/IP). Existing accounts resolve only by **verified** email (unique index + upsert-under-claim); unverified callers never gain reads of existing requirements/demos/account data. The model relays the code; it cannot mint or pre-validate one. |

### Behavior matrix (requirement 7)

| Channel / visitor | Session creation | Identity state | Notes |
|---|---|---|---|
| **Browser call, logged-in** | Pre-call `POST /api/vapi/call-sessions` with valid session cookie; `wallvUserId` stamped server-side from verified session | `bound-authenticated` after link | Association = enrichment only; each identity action still authorizes independently. |
| **Browser call, anonymous** | Same endpoint, no auth cookie → session with `wallvUserId: null` | `bound-unclaimed` until email verification (→ `bound-verified`) or later cookie step-up | Unclaimed grants nothing (§7). |
| **Missed pre-call / lazy path** | First authenticated Vapi delivery for an unknown `callId` lazily creates a session | `bound-unclaimed` | Availability preserved; never an error; still identity-less. |
| **Inbound phone (future)** | No browser → no binding code; session created lazily from the authenticated envelope (`message.call.id`), or backend-initiated calls set `variableValues` server-side (residual risk §2 variant) | `bound-unclaimed` until phone-number + verification flow (future scope) | Documented now; phone identity is out of Phase 3 scope. |
