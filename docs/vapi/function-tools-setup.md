# Vapi Function Tools — Setup & Architecture (Phase 2)

> **Manual configuration required in the Vapi Dashboard.** Nothing in this
> document has been applied to production. The server side is implemented and
> locally tested; the Vapi-side tool registration is an explicit manual step
> (see §5).

## 1. Architecture decision: dedicated Function Tool endpoint

**Decision:** Function tools target a dedicated endpoint —
`POST /api/vapi/tools` — NOT the existing end-of-call webhook
`/api/webhooks/vapi`.

Rationale:

| Concern | End-of-call webhook | Dedicated `/api/vapi/tools` |
|---|---|---|
| Response contract | `{ success, ... }` acks | Must be `{ results: [{ toolCallId, result \| error }] }` HTTP 200 per [Vapi docs](https://docs.vapi.ai/tools/custom-tools) |
| Idempotency key | `vapi:<type>:<callId>` (one per call) | `vapi:tool:<toolCallId>` (one per tool execution) — stored result replayed on redelivery |
| Rate limit | 30/min shared with transcripts | own key `vapi:tools:<ip>`, 60/min |
| Payload validation | transcript/message caps | `toolCallList` structural validation (ids, names, argument shapes, max 8 entries) |
| Risk | F-1/F-5 persistence logic must not change | zero risk to the proven end-of-call path |

Vapi Function tools carry their own `server.url`, so each tool points at the
dedicated route. The end-of-call webhook keeps a **defensive branch**: if a
`tool-calls` delivery reaches it anyway (misconfiguration), it answers every
`toolCallId` with a contract-compliant `error` entry instead of a generic ack,
and logs a warning. It never executes tools.

## 2. Implemented server-side pieces

| Piece | Path |
|---|---|
| Tool endpoint | `src/app/api/vapi/tools/route.ts` |
| Tool registry (Zod + JSON Schema) | `src/lib/vapi-tools/registry.ts` |
| Executor (timeout, sanitized errors, audit) | `src/lib/vapi-tools/executor.ts` |
| Automation catalog (categories A–J, availability) | `src/lib/vapi-tools/automation-catalog.ts` |
| Discovery ranking engine | `src/lib/vapi-tools/discovery.ts` |
| Types | `src/lib/vapi-tools/types.ts` |
| Shared webhook helpers (`extractVapiToolCalls`, `buildVapiToolEventKey`) | `src/lib/vapi-webhook.ts` |
| Idempotency model (+ stored `result`) | `src/models/vapi-webhook-event.ts` |
| Defensive branch | `src/app/api/webhooks/vapi/route.ts` |
| Consultant system prompt | `docs/vapi/business-consultant-prompt.md` |

**Security chain (per request):** rate limit (`vapi:tools:<ip>` 60/min) →
fail-closed shared-secret auth (`X-Vapi-Secret`, 503 when unconfigured, 401 on
mismatch) → 1MB size caps → JSON validation → `tool-calls` type check →
`toolCallList` structural validation → per-`toolCallId` idempotency claim →
registry lookup (default-deny) → Zod strict validation → execution with 8s
timeout → stored outcome replay on duplicates → HTTP 200 always for tool-level
outcomes. No identity, role, or account fields are accepted from the payload.

## 3. Tools to create in the Vapi Dashboard

Create three **Function tools** (Dashboard → Tools → Create Tool → Function
tool). For each: set **Server URL** to `https://www.wall-v.com/api/vapi/tools`
(local testing: your tunnel URL + `/api/vapi/tools`), then paste the name,
description, and parameters below.

### 3.1 `list_automation_categories`

**Description:**
> Lists the automation categories Wall-V can discuss (customer communication, sales/CRM, marketing, operations, HR, education, e-commerce, AI systems, websites/software, industry-specific). Call once early to orient yourself; do not read the whole list to the customer.

**Parameters:**
```json
{
  "type": "object",
  "properties": {
    "requestType": {
      "type": "string",
      "enum": ["personal", "business", "professional", "startup", "software-project", "general"],
      "description": "Optional visitor intent, used to tailor the overview."
    }
  },
  "additionalProperties": false
}
```

### 3.2 `discover_automation`

**Description:**
> Ranks the automation opportunities most relevant to this visitor's profession, industry, problems, and goals. Returns a short list (never a catalogue) with what each solves, how it works, integrations, required input, availability, and the next step — plus what discovery information is still missing. Call after learning the visitor's context, and again if their context changes.

**Parameters:**
```json
{
  "type": "object",
  "properties": {
    "requestType": {
      "type": "string",
      "enum": ["personal", "business", "professional", "startup", "software-project", "general"],
      "description": "What the visitor is looking for. personal=individual need, business=running a business, professional=their profession/industry work, startup=new venture, software-project=building software, general=just asking about Wall-V."
    },
    "profession": { "type": "string", "description": "The visitor's profession or job role, in their own words (e.g. 'dentist', 'real estate agent', 'recruiter'). Omit for personal/general requests." },
    "industry": { "type": "string", "description": "The industry the visitor works in, in their own words (e.g. 'healthcare', 'restaurants', 'e-commerce'). Omit if not discussed." },
    "businessModel": { "type": "string", "description": "What the business sells or does, briefly." },
    "teamSize": { "type": "string", "description": "Team or employee size if mentioned." },
    "challenges": { "type": "array", "items": { "type": "string", "maxLength": 300 }, "maxItems": 10, "description": "Operational problems or repetitive tasks the visitor described." },
    "currentSystems": { "type": "array", "items": { "type": "string", "maxLength": 300 }, "maxItems": 10, "description": "Software or methods the visitor currently uses." },
    "goals": { "type": "array", "items": { "type": "string", "maxLength": 300 }, "maxItems": 10, "description": "What the visitor wants to achieve." }
  },
  "additionalProperties": false
}
```

### 3.3 `get_capability_status`

**Description:**
> Checks whether a specific capability is available now, needs configuration, needs a human team, needs an external subscription, is a custom build, or is unsupported/restricted. Use before promising anything about a capability the customer asked about.

**Parameters:**
```json
{
  "type": "object",
  "properties": {
    "capability": { "type": "string", "description": "Capability id or title from a previous discovery result (e.g. 'ai-voice-agent', 'appointment-booking')." }
  },
  "required": ["capability"],
  "additionalProperties": false
}
```

> The JSON Schemas above are generated from `src/lib/vapi-tools/registry.ts`.
> The server-side Zod schemas are authoritative — if you edit one, edit both
> (a regression test keeps the enum/list fields aligned).

## 4. Assistant wiring

1. Paste `docs/vapi/business-consultant-prompt.md` into the assistant's
   system prompt.
2. Add all three tools to the assistant (Assistants → Tools → Add Tool).
3. Ensure **Tools Calls** is enabled in the assistant's server and client
   messages (Vapi docs: "Make sure to add 'Tools Calls' in both the Server
   and Client messages").
4. Do NOT add any tool that writes data (registration, demo, quotation,
   payment tools belong to Phases 3–5 and must not exist yet).

## 5. Authentication for tool calls

The endpoint authenticates with the same fail-closed shared-secret check as
the webhook: header **`X-Vapi-Secret`** (or the header named by
`VAPI_WEBHOOK_HEADER`) must equal `VAPI_WEBHOOK_SECRET`.

- If Vapi does not attach the secret to tool-server requests automatically,
  configure the tool's static header credential / server credentials in the
  Vapi Dashboard to send `X-Vapi-Secret: <same secret>`.
- Symptoms of missing auth: tool Test/call returns **401** (wrong/absent
  secret) or **503** (secret not configured server-side).
- Never put the secret in the repository, prompt, or assistant config.

## 6. Manual verification checklist (do not skip)

1. **Dashboard Test panel** (Tools → Test → Send Request): note it sends the
   parameters you type as the raw body, NOT a `tool-calls` envelope — a 400
   here is expected. Use it to confirm reachability, then use a real call.
2. **Real test call:** start a call, ask e.g. *"I run a small dental clinic
   and I'm drowning in appointment calls — what could I automate?"* and
   confirm the assistant calls `discover_automation` and speaks a ranked,
   profession-specific answer.
3. Check **Call log → Messages tab** for the tool call + result, and
   **Logs → Webhooks** for the `/api/vapi/tools` request/response pair.
4. Confirm a **duplicate delivery** (use the Test panel against a real
   `tool-calls` body twice with the same `id`) returns the identical stored
   result and does not re-execute (server log shows one `outcome=ok` line).
5. Confirm **unauthorized access**: `curl` without the secret → 401; with a
   wrong secret → 401; with the correct secret and a valid envelope → 200.

## 7. Known limitations (Phase 2)

- **Rate limiting is process-local** (in-memory `Map` in
  `src/lib/security.ts`) — per-instance protection only on Vercel; shared
  cross-instance limiting would need an external store (e.g. Upstash Redis).
  No new dependency was introduced without approval. Recommendation: assess
  before public rollout (approval §4).
- No identity binding yet: tools are read-only discovery, so no customer
  data is touched. Phase 3 adds signed call context.
- The catalog is code-defined (`automation-catalog.ts`) — extending it means
  a code change; DB-driven availability is a possible later enhancement.
- The assistant's tools/prompts live in the Vapi Dashboard, not the repo —
  this document must be kept in sync manually.
