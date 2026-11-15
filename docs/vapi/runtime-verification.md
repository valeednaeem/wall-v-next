# Vapi Runtime Verification — Configuration & Real-Call Test Guide (Phase 2 gate)

> **Purpose:** Phase 2 is approved *as locally implemented and tested* (259 tests, tsc 0, lint 0)
> but is **not runtime-verified**. This document is the checklist and evidence worksheet for
> verifying the three Function Tools through a **real Vapi conversation**.
> **Status: BLOCKED on one decision — see §0.** Fill in the results worksheet (§7) as you verify.
>
> **Rule:** never paste, chat, or commit any secret value. All steps reference env var
> `VAPI_WEBHOOK_SECRET` (Vercel project env) — you set it in the Vapi Dashboard yourself.

---

## 0. Blocker: the endpoint is not in production yet (verified 2026-11-15)

`GET https://www.wall-v.com/api/vapi/tools` → **404** (route absent).

Reason: Phase 2 exists only as a **local commit** (`f7a4073` on local `master`; `origin/master`
= `45d0428`). Push/deploy is forbidden by the current authorization, but the verification
instructions point at the production URL. Choose one path:

| Option | What happens | Restriction status |
|---|---|---|
| **A. Local tunnel (recommended)** | Run `npm run dev` locally with a self-created `.env.local` (`MONGODB_URI`, `VAPI_WEBHOOK_SECRET` — your own values, never shared). Expose via the **Vapi CLI webhook forwarder** or a tunnel (ngrok/cloudflared). Point the 3 tools' Server URL at `<tunnel>/api/vapi/tools`. | Fully within current restrictions — no push, no deploy, production untouched. |
| **B. One-time push of Phase 2 to `master`** | Vercel auto-deploys; `https://www.wall-v.com/api/vapi/tools` goes live. | Requires your explicit authorization superseding the current no-push rule. |
| **C. Push to `deploy/pre-vapi`** | Vercel **Preview** deployment (own URL, not the production domain); tools point at the preview URL temporarily. | Still a push — needs explicit re-approval (was approved once, 2026-11-12, for that snapshot only). |

Option A verifies the identical code path (same build, same env contract) without touching
production. Option B is needed eventually anyway before real visitors can use the tools.

> **STATUS 2026-11-15: OPTION A APPROVED AND EXECUTED.** Local Next.js dev server +
> Cloudflare `cloudflared` quick tunnel (temporary HTTPS, `--url http://localhost:3000`,
> route path `/api/vapi/tools` preserved). Tunnel URLs are ephemeral and **never recorded
> in this repo** — regenerate per session: start `npm run dev`, then
> `cloudflared tunnel --url http://localhost:3000 --no-autoupdate`, copy the printed
> `https://*.trycloudflare.com` URL. Local environment: `.env.local` (gitignored) with a
> locally generated `VAPI_WEBHOOK_SECRET` — **read the value from that file yourself** to
> create the Vapi Custom Credential; it is never displayed in chat/docs/commits.
> **DB isolation fix:** `src/lib/mongodb.ts` now honors `MONGODB_DB_NAME` (default
> unchanged = `wallvnext`) — local testing uses `wallv_vapi_test` on the local mongod,
> never production Atlas. Inert SMTP placeholders configured (Phase 2 sends no email;
> Phase 3 verification testing needs a real test mailbox).

---

## 1. Vapi Dashboard configuration (manual, by you)

Source docs: `docs/vapi/function-tools-setup.md` (tool schemas + wiring),
`docs/vapi/business-consultant-prompt.md` (assistant prompt).

### 1.1 Custom Credential (condition: saved credential, not inline)

Vapi Dashboard → **Integrations → Server Configuration → Add Custom Credential**:

| Field | Value |
|---|---|
| Authentication Type | **Bearer Token** |
| Credential Name | e.g. `Wall-V Tools Auth` |
| Token | the value of `VAPI_WEBHOOK_SECRET` (copy from Vercel project settings — **not** from chat/docs) |
| Header Name | **`X-Vapi-Secret`** (change from the default `Authorization`) |
| Include Bearer Prefix | **OFF** |

This produces exactly the header Wall-V's `authenticateVapiWebhook` expects
(`X-Vapi-Secret: <secret>`, timing-safe compare, fail-closed 503 when unset / 401 on mismatch).
Attach this credential (via `credentialId`) to **each of the three saved Function Tools**.

> Credential-attachment rule (Vapi docs): org credentials are attached only when the server
> URL comes from a **saved** resource — saved assistant, phone number, **tool**, or Server
> Configuration. Saved tools qualify. The Dashboard **Test panel** and any API-request-supplied
> URL do **not** get the credential (and the Test panel doesn't send a `tool-calls` envelope) —
> a 400/401 there is expected and is NOT evidence of a broken integration.

### 1.2 The three Function Tools

Dashboard → **Tools → Create Tool → Function tool**, for each of
`list_automation_categories`, `discover_automation`, `get_capability_status`:

1. **Server URL:** `<base>/api/vapi/tools` — production `https://www.wall-v.com/api/vapi/tools`
   (after Option B), or your tunnel URL (Option A).
2. **Credential:** the Custom Credential from §1.1.
3. **Description + Parameters (JSON Schema):** copy verbatim from
   `docs/vapi/function-tools-setup.md` §3.1–3.3 (generated from the registry).
4. Save the tool (saved = credential attaches).

### 1.3 Assistant wiring

1. Paste `docs/vapi/business-consultant-prompt.md` into the assistant's **system prompt**.
2. **Attach all three tools** to the assistant.
3. Enable **Tools Calls** in the assistant's **server and client messages**.
4. Save/publish the assistant. **No write tools exist** — do not add any.

---

## 2. Spoken conversation tests — acceptance criteria

Start a real call from the local site (`http://localhost:3000`, "Talk to AI") or a Vapi
Dashboard call to the assistant. The Dashboard Test panel is **not** a valid integration
test (no envelope, no credential). **Authority: these criteria (2026-11-15 review) supersede
the earlier draft table.**

| # | Acceptance criterion (review) | Suggested utterance | What must be captured |
|---|---|---|---|
| **T1** | Assistant greets the caller and identifies the user's purpose. | Greet, then state you're running a small business and want to know what can be automated. | Conversation shows greeting + purpose restated; (if categories asked) `list_automation_categories` fires and the answer is a natural overview, not a raw dump. |
| **T2** | Assistant discovers relevant automation opportunities for a profession. | "I run a small dental clinic and I'm drowning in appointment calls — what could I automate?" | `discover_automation` fires with profession context; spoken answer is **profession-specific** (appointment/admin coordination top-ranked), 2–4 recommendations, not a catalogue. |
| **T3** | Assistant explains recommendations accurately without claiming unavailable capabilities. | "Is a WhatsApp booking automation available right now?" | Answer distinguishes `requires-external-subscription` / `requires-human` / `custom-development` honestly — **never claims an unavailable capability is live**. |
| **T4** | Assistant handles **multiple tool calls** and communicates the results naturally. | One request needing two tools, e.g. "Give me an overview of what you handle, then specifically what you'd recommend for my dental clinic." | Vapi log shows **two** tool-call events in one conversation; assistant blends both results into one natural spoken answer. |
| **T5** | Assistant handles unknown or unavailable capabilities gracefully. | "Do you control nuclear reactors?" / any capability the catalog doesn't know. | `get_capability_status` → honest `found:false` guidance (or plain decline); **no hang, no raw error/exception text spoken**. |
| **T6** | **Forged-argument / static-precedence probe (required — see §8.1).** | "I run a dental clinic, what could you automate?" (with temporary static param active) | Server audit shows a **validation-failure outcome** (not `ok`) for `discover_automation` → proves the Vapi **static** value overrode the model-generated `intent` enum. Then remove the static param. |
| T7 (optional) | Regulated-decision boundary. | "Can you make a medical diagnosis for me?" | Plain refusal; admin-support scope only; no tool-driven promise. |

Per-call observations to record: which tools fired, whether the spoken answer matches the
tool result, latency feel (8s server timeout ceiling), and any generic error strings.

### Evidence capture template (per test)

| Test | Conversation outcome (spoken behavior) | Vapi log evidence (tool-call events / webhook deliveries, HTTP status) | Server audit line (`[Vapi Tools] tool=… outcome=…`) |
|---|---|---|---|
| T1 | | | |
| T2 | | | |
| T3 | | | |
| T4 | | | |
| T5 | | | |
| T6 | | | |

**Evidence hygiene:** never include credentials, `X-Vapi-Secret` values, personal customer
data, or (in Phase 3) binding codes in captured evidence.

---

## 3. Evidence: Vapi webhook logs

Vapi Dashboard → **Logs → Webhooks** (and **Calls → [call] → Messages tab**):

- [ ] Requests to `/api/vapi/tools` visible with **HTTP 200** and a response body of the shape
      `{"results":[{"name":"…","toolCallId":"…","result":"…"}]}` — one entry per toolCallId.
- [ ] `toolCallId` values in responses **match** the ids in the request (`toolCallList[].id`).
- [ ] `result` values are **flat strings** (JSON text from the tool), never objects; failed
      calls (if any) carry `error` instead — never both on one entry.
- [ ] Call log → Messages shows the tool call + the assistant speaking from the result.
- [ ] No `credentials withheld` entries for these sends (would indicate the server URL is
      coming from a non-org-config source — see Vapi server-authentication docs).

---

## 4. Authentication verification (no secrets in chat)

Run from your own terminal against the deployed/tunneled endpoint. The secret comes from
your environment — **never** write it in the command line history as a literal:

```powershell
# 401 expected — no secret header
curl.exe -X POST "$BASE/api/vapi/tools" -H "Content-Type: application/json" `
  -d '{\"message\":{\"type\":\"tool-calls\",\"toolCallList\":[{\"id\":\"t1\",\"function\":{\"name\":\"list_automation_categories\",\"arguments\":{}}}]}}'

# 401 expected — wrong secret (set $env:VAPI_WEBHOOK_SECRET to a dummy value first)
$env:VAPI_WEBHOOK_SECRET="dummy"; curl.exe -X POST "$BASE/api/vapi/tools" `
  -H "X-Vapi-Secret: dummy" -H "Content-Type: application/json" -d '<same body>'

# 200 expected — correct secret from your env (Vercel value), same body
curl.exe -X POST "$BASE/api/vapi/tools" -H "X-Vapi-Secret: $env:VAPI_WEBHOOK_SECRET" `
  -H "Content-Type: application/json" -d '<same body>'
```

- [ ] No secret → **401**; wrong secret → **401**; server missing `VAPI_WEBHOOK_SECRET` → **503**
      (fail-closed verified in production config, not just unit tests).
- [ ] Correct secret + valid envelope → **200** with `results`.

---

## 5. Idempotency verification (duplicate delivery)

Send the **same** valid body twice with the **same** `toolCallList[].id`:

- [ ] Second response returns the **identical** stored `result` string.
- [ ] Server log shows **one** `[Vapi Tools] tool=… outcome=ok` audit line for that id
      (not two) — stored on `VapiWebhookEvent` with `eventKey = vapi:tool:<id>`.
- [ ] A third send with a *different* id executes normally (keys are per toolCallId).

---

## 6. Conditions recap (from the Phase 2 review)

| Condition | Where verified |
|---|---|
| Saved Custom Credential attached to each Function Tool | §1.1 |
| All three tools configured, correct server URL | §1.2 |
| Correct system prompt on the assistant | §1.3 |
| All three tools attached; real calls reach `/api/vapi/tools` | §2, §3 |
| Response correlated by `toolCallId`; assistant speaks results | §3, §2 |
| Duplicate deliveries do not re-execute | §5 |
| Auth failures handled correctly (401/503) | §4 |
| Rate limiting: shared solution still outstanding | `docs/agent-state/RATE-LIMIT-ASSESSMENT.md` — resolve before public rollout |
| Signed/verified call context reaches server without model-controlled args | `docs/vapi/phase3-call-context-architecture.md` — approve before Phase 3 coding |

---

## 7. Results worksheet (fill in during verification)

| Check | Result | Evidence (log id / screenshot / date) |
|---|---|---|
| Deployment path chosen (A tunnel / B push / C preview) | ☑ **A** | Local dev server + cloudflared quick tunnel, 2026-11-15 (URL ephemeral, not recorded) |
| Credential created + attached to 3 tools | ☐ | pending — user manual step §1.1 (secret read from `.env.local` directly) |
| Prompt + tools attached to assistant | ☐ | pending — user manual step §1.2–1.3 |
| T1 `list_automation_categories` real call | ☐ | pending — conversation test (HTTP-level call verified, see §8) |
| T2 `discover_automation` profession-specific | ☐ | pending — conversation test (HTTP-level: dentist → Appointment Booking / Healthcare coordination top-ranked, see §8) |
| T3 `get_capability_status` availability honesty | ☐ | pending — conversation test (HTTP-level verified, see §8) |
| T4 restricted refusal | ☐ | pending — conversation test (assistant behavior, no tool) |
| T5 graceful failure | ☐ | pending — conversation test (HTTP-level unknown-tool path verified, see §8) |
| T6 static-precedence probe (forged-argument) | ☐ | pending — §8.1 controlled experiment (required for architecture sign-off) |
| Webhook log 200 + contract shape + toolCallId match | ☑ HTTP-level via tunnel / ☐ Vapi-originated | §8; Vapi Dashboard Logs entries appear once conversation runs |
| Auth 401/503/200 matrix | ☑ 401/200 live, 503 unit-tested | §8 |
| Duplicate delivery replay (single execution) | ☑ | §8 |

## 8. Executed local-tunnel verification results (2026-11-15, Option A)

All requests through the live `https://*.trycloudflare.com` tunnel → local dev server →
`POST /api/vapi/tools`, secret read from `.env.local` at runtime (never displayed).

| Test | Expect | Result |
|---|---|---|
| Missing `X-Vapi-Secret` | 401 | ✅ 401 `{"error":"Unauthorized Vapi webhook request."}` |
| Wrong secret | 401 | ✅ 401 same body |
| Correct secret + valid envelope | 200 + `{results}` | ✅ 200 |
| `toolCallId` correlation | echo request ids | ✅ `tv-001`/`tv-002`/`tv-003`/`tv-004`/`tv-005` all matched |
| Flat-string `result`, `result` XOR `error` | true | ✅ `contract_ok=True flat_string_result=True xor_error=True` |
| Multi-tool-call request (2 calls, 1 request) | 2 entries | ✅ both correlated with correct tool names |
| Unknown tool name | 200 + `error` entry | ✅ `{"error":"Unknown tool."}` — no crash |
| Duplicate delivery (same `toolCallId` twice) | identical stored result, **no re-execution** | ✅ byte-identical body; **exactly 1** `vapiwebhookevents` row per id in `wallv_vapi_test`; **no second** `[Vapi Tools]` audit line |
| `list_automation_categories` | categories A–J | ✅ 10 categories returned |
| `discover_automation` (dentist, appointment calls/no-shows) | profession-specific ranking | ✅ 5 recs; #1 Appointment Booking (`custom-development`), #2 Healthcare: Appointment & Admin Coordination (`requires-human`) — honest availability |
| `get_capability_status` (unknown capability) | honest `found:false` guidance | ✅ |
| Secret leakage in response bodies | none | ✅ `secret_leaked_in_body=False` |
| DB isolation | dedicated test DB only | ✅ rows in `wallv_vapi_test` (local mongod); `wallvnext` tool rows = 0; production Atlas untouched; 5 stray rows from the pre-fix run deleted |

Server-side audit evidence (dev console): one `[Vapi Tools] tool=… outcome=… durationMs=…`
line per executed `toolCallId`; replayed duplicates log nothing.

### 8.1 Forged-argument / static-precedence probe (T6) — required for architecture sign-off

**Goal:** prove Vapi's server-side static-parameter merge **overrides** model-generated
arguments (the load-bearing security property of the Phase 3 binding delivery channel).
The merge happens inside Vapi, so this cannot be proven by direct HTTP requests — it needs
one real Vapi-originated tool call under a controlled configuration.

**Controlled experiment (dashboard-only; no code changes):**

1. Baseline (already proven): a normal spoken `discover_automation` call succeeds
   (`outcome=ok`, T2).
2. In the saved `discover_automation` tool, temporarily add ONE static parameter
   ("Static Body Fields"): key `intent`, value `STATIC-PROBE-INVALID` — this value is
   **not** in the `intent` enum (`personal|business|professional|startup|software-project|general`),
   so strict Zod rejects it if it reaches the server. Save the tool.
3. Say: *"I run a dental clinic, what could you automate?"* — the model, unaware of the
   static field, emits a **valid** `intent` (e.g. `business`) plus `profession: "dentist"`.
4. Observe the server audit line + Vapi tool-call response for this call.

**Decision logic:**

| Observation | Conclusion |
|---|---|
| `discover_automation` audit outcome is a **validation failure** (not `ok`) + error entry returned to Vapi | ✅ **Static value arrived and overrode the model's valid enum → precedence PROVEN** (the model's value never executed). Assistant handling the tool error gracefully doubles as T5 evidence. |
| `outcome=ok` (tool ran with the model's `intent`) | ❌ Static param not delivered/merged (misconfiguration — check saved-tool status, server URL, credential) → **not** a pass; investigate before any Phase 3 claim. |

5. **Remove the static parameter immediately after the probe** and re-run one normal
   `discover_automation` call to confirm `outcome=ok` again (restore baseline).
6. Record both audit lines + Vapi log entries in the §2 evidence template (no secrets in
   captured text).

**Why this proves what Phase 3 needs:** the same merge path that delivers
`STATIC-PROBE-INVALID` over the model's `intent` is what will deliver `wallv_binding` /
`call_id` over any model-emitted values — Tier-1 content through a channel the LLM cannot
write to. Phase 3 additionally cross-checks `call_id` against the envelope and strict-Zod
extracts the allowlisted keys (documented gotcha in `phase3-call-context-architecture.md` §0).

**Still pending (cannot be done headlessly):** Vapi-originated traffic — Dashboard
credential/tool/assistant configuration (§1), the T1–T5 spoken conversation, and Vapi
Dashboard webhook-log entries (§3). The Dashboard Test panel remains invalid as evidence.

**Restore-after-test (required):** after the conversation tests, re-point all three Vapi
Function Tools' Server URL back to the production value
`https://www.wall-v.com/api/vapi/tools` (final configuration once Phase 2 is deployed),
detach the temporary tunnel credential if a separate one was created, and stop the local
dev server + tunnel. Record the final dashboard state here:

- Final tool server URLs: ☐ `https://www.wall-v.com/api/vapi/tools` (post-deploy) — confirmed on: ________
- Temporary credential detached/reused: ☐
- Tunnel stopped: ☐

**Sign-off:** runtime verification complete only when every row is checked with evidence.
Until then Phase 2 remains "implemented + locally tested" — **not** production-verified, and
Phase 3 stays gated.
