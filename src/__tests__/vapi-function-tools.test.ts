/**
 * Route-level tests for POST /api/vapi/tools — Phase 2 Function Tool endpoint.
 *
 * Guards the Vapi contract (HTTP 200, one entry per toolCallId, flat-string
 * result XOR error), the security boundaries (fail-closed auth, rate limit,
 * structural validation, default-deny registry, per-toolCallId idempotency
 * with stored-result replay), and the Phase 2 read-only freeze (no write
 * tools, no sensitive data in results).
 * Reference: https://docs.vapi.ai/tools/custom-tools
 */
import { POST } from "@/app/api/vapi/tools/route";
import { checkRateLimit, logSecurityEvent } from "@/lib/security";
import VapiWebhookEvent from "@/models/vapi-webhook-event";
import { READ_ONLY_TOOL_NAMES, VAPI_TOOLS } from "@/lib/vapi-tools/registry";
import { executeToolCall } from "@/lib/vapi-tools/executor";

// ─── Module mocks ───────────────────────────────────────────────────────────

jest.mock("next/server", () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number; headers?: Record<string, string> }) => ({
      body,
      status: init?.status ?? 200,
      headers: init?.headers ?? {},
    }),
  },
}));

jest.mock("@/lib/cors", () => ({
  corsHeaders: jest.fn().mockReturnValue({}),
  handleOPTIONS: jest.fn().mockReturnValue({ status: 204 }),
}));

jest.mock("@/lib/error-logger", () => ({
  logError: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/lib/security", () => ({
  checkRateLimit: jest.fn().mockReturnValue({ allowed: true, remaining: 59, resetAt: Date.now() + 60_000 }),
  getClientIp: jest.fn().mockReturnValue("203.0.113.50"),
  logSecurityEvent: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/models/vapi-webhook-event", () => ({
  __esModule: true,
  default: {
    create: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    updateOne: jest.fn(),
  },
}));

// ─── Fixtures ───────────────────────────────────────────────────────────────

interface ToolResponse {
  status: number;
  body: Record<string, unknown>;
  headers: Record<string, string>;
}

const SECRET = "unit-test-tool-secret";

function makeRequest(payload: unknown, headers: Record<string, string> = {}): Request {
  const bodyText = typeof payload === "string" ? payload : JSON.stringify(payload);
  const allHeaders: Record<string, string> = { "X-Vapi-Secret": SECRET, ...headers };
  return {
    headers: {
      get: (name: string) => (name in allHeaders ? allHeaders[name] : null),
    },
    text: async () => bodyText,
  } as unknown as Request;
}

function toolCallsPayload(entries: Array<{ id: string; name: string; arguments: unknown }>, callId = "call-tools") {
  return {
    message: {
      type: "tool-calls",
      call: { id: callId },
      toolCallList: entries.map((e) => ({
        id: e.id,
        type: "function",
        function: { name: e.name, arguments: e.arguments },
      })),
    },
  };
}

const singleEntry = (overrides: Partial<{ id: string; name: string; arguments: unknown }> = {}) => [
  { id: "toolu_01", name: "list_automation_categories", arguments: {}, ...overrides },
];

const eventCreateMock = VapiWebhookEvent.create as unknown as jest.Mock;
const eventFindOneMock = VapiWebhookEvent.findOne as unknown as jest.Mock;
const eventFindOneAndUpdateMock = VapiWebhookEvent.findOneAndUpdate as unknown as jest.Mock;
const eventUpdateOneMock = VapiWebhookEvent.updateOne as unknown as jest.Mock;
const checkRateLimitMock = jest.mocked(checkRateLimit);
const logSecurityEventMock = jest.mocked(logSecurityEvent);

// ─── In-memory VapiWebhookEvent store (claim/replay semantics) ──────────────

interface StoredEvent {
  _id: string;
  status: "processing" | "processed" | "failed" | "incomplete";
  result?: string;
  error?: string;
  updatedAt: number;
}

const eventStore = new Map<string, StoredEvent>();
let eventSeq = 0;

function duplicateKeyError(): Error & { code: number } {
  const err = new Error("E11000 duplicate key error collection: vapiwebhookevents") as Error & { code: number };
  err.code = 11000;
  return err;
}

const ORIGINAL_SECRET = process.env.VAPI_WEBHOOK_SECRET;

beforeAll(() => {
  process.env.VAPI_WEBHOOK_SECRET = SECRET;
});

afterAll(() => {
  if (ORIGINAL_SECRET === undefined) delete process.env.VAPI_WEBHOOK_SECRET;
  else process.env.VAPI_WEBHOOK_SECRET = ORIGINAL_SECRET;
});

beforeEach(() => {
  jest.clearAllMocks();
  checkRateLimitMock.mockReturnValue({ allowed: true, remaining: 59, resetAt: Date.now() + 60_000 });
  logSecurityEventMock.mockResolvedValue(undefined);

  eventStore.clear();
  eventSeq = 0;
  eventCreateMock.mockImplementation(
    async (doc: { eventKey: string; status?: StoredEvent["status"]; result?: string; error?: string }) => {
      if (eventStore.has(doc.eventKey)) throw duplicateKeyError();
      eventSeq += 1;
      const record: StoredEvent = {
        _id: `evt-${eventSeq}`,
        status: doc.status ?? "processing",
        result: doc.result,
        error: doc.error,
        updatedAt: Date.now(),
      };
      eventStore.set(doc.eventKey, record);
      return { ...doc, _id: record._id };
    }
  );
  eventFindOneMock.mockImplementation(async ({ eventKey }: { eventKey: string }) => {
    const record = eventStore.get(eventKey);
    return record ? { eventKey, ...record } : null;
  });
  eventFindOneAndUpdateMock.mockImplementation(
    async (
      filter: { eventKey: string; $or?: Array<Record<string, unknown>> },
      update: { $set?: Record<string, unknown>; $unset?: Record<string, 1> }
    ) => {
      const record = eventStore.get(filter.eventKey);
      if (!record) return null;
      const matches = (filter.$or || []).some((clause) => {
        if (clause.status !== record.status) return false;
        const updatedAtCond = clause.updatedAt as { $lt?: Date } | undefined;
        if (updatedAtCond?.$lt) return record.updatedAt < updatedAtCond.$lt.getTime();
        return true;
      });
      if (!matches) return null;
      const next: StoredEvent = { ...record, updatedAt: Date.now() };
      if (update.$set) Object.assign(next, update.$set);
      if (update.$unset?.result) delete next.result;
      if (update.$unset?.error) delete next.error;
      eventStore.set(filter.eventKey, next);
      return { eventKey: filter.eventKey, ...next };
    }
  );
  eventUpdateOneMock.mockImplementation(
    async (filter: { _id?: string }, update: { $set?: Record<string, unknown>; $unset?: Record<string, 1> }) => {
      if (filter._id) {
        for (const [key, record] of eventStore) {
          if (record._id === filter._id) {
            const next: StoredEvent = { ...record, updatedAt: Date.now() };
            if (update.$set) Object.assign(next, update.$set);
            if (update.$unset?.result) delete next.result;
            if (update.$unset?.error) delete next.error;
            eventStore.set(key, next);
            return { acknowledged: true, matchedCount: 1 };
          }
        }
      }
      return { acknowledged: true, matchedCount: 0 };
    }
  );
});

/** Structural invariant of the Vapi tool response contract. */
function expectContractShape(res: ToolResponse, expectedIds: string[]) {
  expect(res.status).toBe(200);
  const results = res.body.results as Array<Record<string, unknown>>;
  expect(Array.isArray(results)).toBe(true);
  expect(results).toHaveLength(expectedIds.length);
  const ids = results.map((r) => r.toolCallId).sort();
  expect(ids).toEqual([...expectedIds].sort());
  for (const entry of results) {
    expect(typeof entry.name).toBe("string");
    expect(typeof entry.toolCallId).toBe("string");
    const hasResult = "result" in entry;
    const hasError = "error" in entry;
    expect(hasResult !== hasError).toBe(true); // result XOR error
    const value = hasResult ? entry.result : entry.error;
    expect(typeof value).toBe("string"); // flat string, never an object
    expect((value as string).length).toBeLessThanOrEqual(8000);
  }
}

// ─── Authentication (fail-closed) ───────────────────────────────────────────

describe("POST /api/vapi/tools — authentication", () => {
  it("returns 503 when the shared secret is not configured (fail closed)", async () => {
    delete process.env.VAPI_WEBHOOK_SECRET;
    try {
      const res = (await POST(makeRequest(toolCallsPayload(singleEntry())))) as unknown as ToolResponse;
      expect(res.status).toBe(503);
      expect(eventCreateMock).not.toHaveBeenCalled();
    } finally {
      process.env.VAPI_WEBHOOK_SECRET = SECRET;
    }
  });

  it("returns 401 for a wrong secret before any database work", async () => {
    const res = (await POST(
      makeRequest(toolCallsPayload(singleEntry()), { "X-Vapi-Secret": "wrong-secret" })
    )) as unknown as ToolResponse;

    expect(res.status).toBe(401);
    expect(eventCreateMock).not.toHaveBeenCalled();
    expect(logSecurityEventMock).toHaveBeenCalled();
    const event = logSecurityEventMock.mock.calls[0][0];
    expect(event.type).toBe("webhook_signature_invalid");
  });

  it("returns 401 when the secret header is missing entirely", async () => {
    const res = (await POST(
      makeRequest(toolCallsPayload(singleEntry()), { "X-Vapi-Secret": "" })
    )) as unknown as ToolResponse;
    expect(res.status).toBe(401);
    expect(eventCreateMock).not.toHaveBeenCalled();
  });
});

// ─── Rate limiting ──────────────────────────────────────────────────────────

describe("POST /api/vapi/tools — rate limiting", () => {
  it("returns 429 when the tool rate limit is exhausted", async () => {
    checkRateLimitMock.mockReturnValue({ allowed: false, remaining: 0, resetAt: Date.now() + 30_000 });
    const res = (await POST(makeRequest(toolCallsPayload(singleEntry())))) as unknown as ToolResponse;
    expect(res.status).toBe(429);
    expect(eventCreateMock).not.toHaveBeenCalled();
    expect(logSecurityEventMock).toHaveBeenCalled();
  });
});

// ─── Structural payload validation ──────────────────────────────────────────

describe("POST /api/vapi/tools — payload validation", () => {
  it("returns 400 for invalid JSON", async () => {
    const res = (await POST(makeRequest("{not-json"))) as unknown as ToolResponse;
    expect(res.status).toBe(400);
    expect(eventCreateMock).not.toHaveBeenCalled();
  });

  it("returns 400 for a payload without a message object", async () => {
    const res = (await POST(makeRequest({ foo: 1 }))) as unknown as ToolResponse;
    expect(res.status).toBe(400);
  });

  it("rejects non tool-calls message types (no other event executes here)", async () => {
    const res = (await POST(
      makeRequest({ message: { type: "end-of-call-report", call: { id: "c1" }, artifact: { transcript: "x" } } })
    )) as unknown as ToolResponse;
    expect(res.status).toBe(400);
    expect(String(res.body.error)).toContain("tool-calls");
    expect(eventCreateMock).not.toHaveBeenCalled();
  });

  it("returns 400 when toolCallList is missing or empty", async () => {
    const missing = (await POST(
      makeRequest({ message: { type: "tool-calls", call: { id: "c2" } } })
    )) as unknown as ToolResponse;
    expect(missing.status).toBe(400);

    const empty = (await POST(
      makeRequest({ message: { type: "tool-calls", call: { id: "c3" }, toolCallList: [] } })
    )) as unknown as ToolResponse;
    expect(empty.status).toBe(400);
    expect(eventCreateMock).not.toHaveBeenCalled();
  });

  it("returns 400 for entries without a valid id or function details", async () => {
    const noId = (await POST(
      makeRequest({
        message: { type: "tool-calls", toolCallList: [{ type: "function", function: { name: "x", arguments: {} } }] },
      })
    )) as unknown as ToolResponse;
    expect(noId.status).toBe(400);

    const noFn = (await POST(
      makeRequest({ message: { type: "tool-calls", toolCallList: [{ id: "a1" }] } })
    )) as unknown as ToolResponse;
    expect(noFn.status).toBe(400);
    expect(eventCreateMock).not.toHaveBeenCalled();
  });

  it("returns 400 for duplicate toolCallIds within one request", async () => {
    const res = (await POST(
      makeRequest(
        toolCallsPayload([
          { id: "dup-1", name: "list_automation_categories", arguments: {} },
          { id: "dup-1", name: "get_capability_status", arguments: { capability: "x" } },
        ])
      )
    )) as unknown as ToolResponse;
    expect(res.status).toBe(400);
    expect(eventCreateMock).not.toHaveBeenCalled();
  });

  it("returns 400 for more than 8 tool calls in one request", async () => {
    const entries = Array.from({ length: 9 }, (_, i) => ({
      id: `t-${i}`,
      name: "list_automation_categories",
      arguments: {},
    }));
    const res = (await POST(makeRequest(toolCallsPayload(entries)))) as unknown as ToolResponse;
    expect(res.status).toBe(400);
    expect(eventCreateMock).not.toHaveBeenCalled();
  });

  it("returns 400 when arguments are not an object", async () => {
    const res = (await POST(
      makeRequest(
        toolCallsPayload([{ id: "bad-args", name: "discover_automation", arguments: "not-an-object-array" }])
      )
    )) as unknown as ToolResponse;
    expect(res.status).toBe(400);
  });
});

// ─── Execution and response contract ────────────────────────────────────────

describe("POST /api/vapi/tools — execution and contract", () => {
  it("answers a valid tool call with HTTP 200 and a flat-string result", async () => {
    const res = (await POST(
      makeRequest(toolCallsPayload(singleEntry({ id: "toolu_ok" })))
    )) as unknown as ToolResponse;

    expectContractShape(res, ["toolu_ok"]);
    const entry = (res.body.results as Array<Record<string, unknown>>)[0];
    expect(entry.name).toBe("list_automation_categories");
    const parsed = JSON.parse(entry.result as string);
    expect(parsed.categories).toHaveLength(10); // categories A–J
    expect(eventStore.get("vapi:tool:toolu_ok")?.status).toBe("processed");
    expect(eventStore.get("vapi:tool:toolu_ok")?.result).toBe(entry.result);
  });

  it("denies unknown tools by default with an error entry (HTTP 200)", async () => {
    const res = (await POST(
      makeRequest(
        toolCallsPayload([{ id: "toolu_bad", name: "create_project", arguments: {} }])
      )
    )) as unknown as ToolResponse;

    expectContractShape(res, ["toolu_bad"]);
    const entry = (res.body.results as Array<Record<string, unknown>>)[0];
    expect(entry.error).toBe("Unknown tool.");
    expect(entry.result).toBeUndefined();
    // Stored as terminal outcome so duplicates replay the same refusal.
    expect(eventStore.get("vapi:tool:toolu_bad")?.status).toBe("processed");
    expect(eventStore.get("vapi:tool:toolu_bad")?.error).toBe("Unknown tool.");
    // Security audit recorded, sanitized (tool name only — no arguments).
    const audit = logSecurityEventMock.mock.calls.map((c) => c[0]).find((e) => e.type === "input_validation_failed");
    expect(audit?.details).toMatchObject({ source: "vapi-tools", reason: "unknown_tool", tool: "create_project" });
    expect(JSON.stringify(audit)).not.toContain(SECRET);
  });

  it("rejects missing required parameters with an error entry", async () => {
    const res = (await POST(
      makeRequest(
        toolCallsPayload([{ id: "toolu_missing", name: "get_capability_status", arguments: {} }])
      )
    )) as unknown as ToolResponse;

    expectContractShape(res, ["toolu_missing"]);
    const entry = (res.body.results as Array<Record<string, unknown>>)[0];
    expect(String(entry.error)).toContain("Invalid arguments");
    expect(String(entry.error)).toContain("capability");
  });

  it("rejects wrong-typed and unknown (unexpected) arguments", async () => {
    const wrongType = (await POST(
      makeRequest(
        toolCallsPayload([{ id: "toolu_type", name: "get_capability_status", arguments: { capability: 12345 } }])
      )
    )) as unknown as ToolResponse;
    expectContractShape(wrongType, ["toolu_type"]);
    expect(String((wrongType.body.results as Array<Record<string, unknown>>)[0].error)).toContain("Invalid arguments");

    const unknownKey = (await POST(
      makeRequest(
        toolCallsPayload([
          { id: "toolu_extra", name: "discover_automation", arguments: { userId: "attacker-claimed-id" } },
        ])
      )
    )) as unknown as ToolResponse;
    expectContractShape(unknownKey, ["toolu_extra"]);
    // Identity claims in arguments are rejected, never trusted.
    const entry = (unknownKey.body.results as Array<Record<string, unknown>>)[0];
    expect(String(entry.error)).toContain("Invalid arguments");
    expect(JSON.stringify(entry)).not.toContain("attacker-claimed-id");
  });

  it("returns one result per toolCallId for multiple calls in one request", async () => {
    const res = (await POST(
      makeRequest(
        toolCallsPayload([
          { id: "m-1", name: "list_automation_categories", arguments: {} },
          { id: "m-2", name: "discover_automation", arguments: { requestType: "business" } },
          { id: "m-3", name: "not_a_tool", arguments: {} },
        ])
      )
    )) as unknown as ToolResponse;

    expectContractShape(res, ["m-1", "m-2", "m-3"]);
    const byId = Object.fromEntries(
      (res.body.results as Array<Record<string, unknown>>).map((r) => [r.toolCallId, r])
    );
    expect(byId["m-1"].result).toBeDefined();
    expect(byId["m-2"].result).toBeDefined();
    expect(byId["m-3"].error).toBe("Unknown tool.");
    expect(eventStore.size).toBe(3);
  });

  it("parses arguments delivered as a JSON string", async () => {
    const res = (await POST(
      makeRequest({
        message: {
          type: "tool-calls",
          call: { id: "call-str" },
          toolCallList: [
            {
              id: "s-1",
              type: "function",
              function: { name: "discover_automation", arguments: JSON.stringify({ industry: "restaurants" }) },
            },
          ],
        },
      })
    )) as unknown as ToolResponse;

    expectContractShape(res, ["s-1"]);
    const parsed = JSON.parse((res.body.results as Array<Record<string, unknown>>)[0].result as string);
    expect(parsed.recommendations.length).toBeGreaterThan(0);
    expect(parsed.normalizedIndustry).toBe("restaurants");
  });
});

// ─── Idempotency: duplicate deliveries replay, never re-execute ─────────────

describe("POST /api/vapi/tools — idempotency", () => {
  it("replays the stored result on duplicate delivery without re-executing", async () => {
    const payload = toolCallsPayload([{ id: "toolu_dup", name: "list_automation_categories", arguments: {} }]);

    const first = (await POST(makeRequest(payload))) as unknown as ToolResponse;
    const second = (await POST(makeRequest(payload))) as unknown as ToolResponse;

    expectContractShape(first, ["toolu_dup"]);
    expectContractShape(second, ["toolu_dup"]);
    expect((second.body.results as Array<Record<string, unknown>>)[0].result).toBe(
      (first.body.results as Array<Record<string, unknown>>)[0].result
    );
    expect(eventStore.size).toBe(1);
    expect(eventStore.get("vapi:tool:toolu_dup")?.status).toBe("processed");
  });

  it("answers an in-flight duplicate with an error instead of double-executing", async () => {
    eventStore.set("vapi:tool:toolu_inflight", {
      _id: "evt-inflight",
      status: "processing",
      updatedAt: Date.now(),
    });

    const res = (await POST(
      makeRequest(toolCallsPayload([{ id: "toolu_inflight", name: "list_automation_categories", arguments: {} }]))
    )) as unknown as ToolResponse;

    expectContractShape(res, ["toolu_inflight"]);
    expect(String((res.body.results as Array<Record<string, unknown>>)[0].error)).toContain("already in progress");
    expect(eventStore.get("vapi:tool:toolu_inflight")?.status).toBe("processing"); // untouched
  });

  it("reclaims a failed row and re-executes on redelivery", async () => {
    eventStore.set("vapi:tool:toolu_retry", {
      _id: "evt-retry",
      status: "failed",
      error: "boom",
      updatedAt: Date.now(),
    });

    const res = (await POST(
      makeRequest(toolCallsPayload([{ id: "toolu_retry", name: "list_automation_categories", arguments: {} }]))
    )) as unknown as ToolResponse;

    expectContractShape(res, ["toolu_retry"]);
    expect((res.body.results as Array<Record<string, unknown>>)[0].result).toBeDefined();
    expect(eventStore.get("vapi:tool:toolu_retry")?.status).toBe("processed");
  });

  it("replays a stored error on duplicate delivery of a failed tool call", async () => {
    const payload = toolCallsPayload([{ id: "toolu_errdup", name: "get_capability_status", arguments: {} }]);
    const first = (await POST(makeRequest(payload))) as unknown as ToolResponse;
    const second = (await POST(makeRequest(payload))) as unknown as ToolResponse;

    const err1 = (first.body.results as Array<Record<string, unknown>>)[0].error;
    const err2 = (second.body.results as Array<Record<string, unknown>>)[0].error;
    expect(typeof err1).toBe("string");
    expect(err2).toBe(err1);
    expect(eventStore.size).toBe(1);
  });
});

// ─── No sensitive data exposure ─────────────────────────────────────────────

describe("POST /api/vapi/tools — data exposure", () => {
  it("never leaks the shared secret, env values, or internal ids in responses or audits", async () => {
    const res = (await POST(
      makeRequest(
        toolCallsPayload([
          { id: "x-1", name: "discover_automation", arguments: { industry: "healthcare", profession: "doctor" } },
          { id: "x-2", name: "no_such_tool", arguments: {} },
        ])
      )
    )) as unknown as ToolResponse;

    expectContractShape(res, ["x-1", "x-2"]);
    const serializedResponse = JSON.stringify(res);
    expect(serializedResponse).not.toContain(SECRET);
    expect(serializedResponse).not.toContain("VAPI_WEBHOOK_SECRET");
    expect(serializedResponse).not.toContain("process.env");
    expect(serializedResponse).not.toMatch(/"_id"/);
    expect(serializedResponse).not.toContain("ObjectId");

    const serializedAudits = JSON.stringify(logSecurityEventMock.mock.calls);
    expect(serializedAudits).not.toContain(SECRET);
    // Audit details carry tool name/reason only — never the visitor's arguments.
    expect(serializedAudits).not.toContain("healthcare");
  });
});

// ─── Phase 2 read-only freeze ───────────────────────────────────────────────

describe("Phase 2 registry freeze", () => {
  it("exposes exactly the three read-only discovery tools", () => {
    expect([...READ_ONLY_TOOL_NAMES].sort()).toEqual([
      "discover_automation",
      "get_capability_status",
      "list_automation_categories",
    ]);
  });

  it("marks every tool read-only and free of write verbs in the name", () => {
    const forbidden = /create|register|save|submit|approve|reject|pay|invoice|delete|update|reset/i;
    for (const name of READ_ONLY_TOOL_NAMES) {
      expect(VAPI_TOOLS[name].readOnly).toBe(true);
      expect(name).not.toMatch(forbidden);
    }
  });
});

// ─── Executor-level guarantees (timeout, error sanitization, caps) ──────────

describe("executor guarantees", () => {
  const slowRegistry = {
    slow_tool: {
      name: "slow_tool",
      description: "never resolves",
      parameters: { type: "object", properties: {} },
      validate: () => ({ ok: true as const, value: {} }),
      execute: () => new Promise<string>(() => {}),
      readOnly: true as const,
    },
    throwing_tool: {
      name: "throwing_tool",
      description: "throws internals",
      parameters: { type: "object", properties: {} },
      validate: () => ({ ok: true as const, value: {} }),
      execute: () => {
        throw new Error("MongoServerError: auth failed for db user with password hunter2");
      },
      readOnly: true as const,
    },
    huge_tool: {
      name: "huge_tool",
      description: "returns a huge string",
      parameters: { type: "object", properties: {} },
      validate: () => ({ ok: true as const, value: {} }),
      execute: () => "x".repeat(20_000),
      readOnly: true as const,
    },
  };

  it("times out a hanging tool with a generic, contract-safe message", async () => {
    const outcome = await executeToolCall("slow_tool", {}, { registry: slowRegistry, timeoutMs: 25 });
    expect(outcome.ok).toBe(false);
    expect(outcome.kind).toBe("timeout");
    expect(outcome.value).toContain("too long");
  });

  it("never leaks internals from a throwing tool", async () => {
    const outcome = await executeToolCall("throwing_tool", {}, { registry: slowRegistry });
    expect(outcome.ok).toBe(false);
    expect(outcome.kind).toBe("error");
    expect(outcome.value).toBe("Unable to complete that tool request.");
    expect(outcome.value).not.toContain("hunter2");
    expect(outcome.value).not.toContain("MongoServerError");
  });

  it("caps oversized results at 8000 characters", async () => {
    const outcome = await executeToolCall("huge_tool", {}, { registry: slowRegistry });
    expect(outcome.ok).toBe(true);
    expect(outcome.value).toHaveLength(8000);
  });
});
