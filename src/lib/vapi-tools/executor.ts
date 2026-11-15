/**
 * Vapi Function tool executor — Phase 2 (voice-to-project recovery).
 *
 * Executes one validated tool call and always yields a flat string, keeping
 * the Vapi contract (result XOR error, HTTP 200 at the route layer) and the
 * security posture:
 * - unknown tools are denied by default (not present in the registry),
 * - arguments are validated server-side (Zod) before execution,
 * - a per-call timeout bounds execution so the assistant is never left hanging,
 * - failures return a generic message; details go to logs, never to the model,
 * - audit trail: every execution is logged sanitized (tool name, outcome,
 *   duration, call id — never arguments) and persisted on the idempotency
 *   event row by the route.
 */
import { getVapiTool } from "./registry";
import type { ToolExecutionOutcome, VapiToolDefinition } from "./types";

const DEFAULT_TIMEOUT_MS = 8_000;
const MAX_RESULT_CHARS = 8_000;

export interface ExecuteToolCallOptions {
  /** Injected for tests; defaults to the production registry. */
  registry?: Record<string, VapiToolDefinition>;
  timeoutMs?: number;
  /** Vapi call id, for sanitized audit lines only. */
  callId?: string;
}

type AuditOutcome = "ok" | "validation_error" | "unknown_tool" | "error" | "timeout";

function flatten(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

async function withTimeout(work: Promise<string> | string, timeoutMs: number): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<string>((_, reject) => {
    timer = setTimeout(() => reject(new Error("tool_timeout")), timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve(work), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Sanitized audit line — tool name, outcome, duration only (no arguments). */
function audit(name: string, outcome: AuditOutcome, durationMs: number, callId?: string): void {
  console.log(
    `[Vapi Tools] tool=${name} outcome=${outcome} durationMs=${durationMs}${callId ? ` call=${callId}` : ""}`
  );
}

/**
 * Execute a single tool call. Never throws — every failure path becomes an
 * `error` outcome so the route can answer Vapi with HTTP 200 either way.
 */
export async function executeToolCall(
  name: string,
  rawArgs: unknown,
  options: ExecuteToolCallOptions = {}
): Promise<ToolExecutionOutcome> {
  const startedAt = Date.now();
  const tool = options.registry ? options.registry[name] : getVapiTool(name);

  if (!tool) {
    // Default-deny: anything not explicitly registered is refused.
    audit(name, "unknown_tool", Date.now() - startedAt, options.callId);
    return { toolCallId: "", name, ok: false, kind: "unknown_tool", value: "Unknown tool." };
  }

  const validation = tool.validate(rawArgs);
  if (!validation.ok) {
    audit(name, "validation_error", Date.now() - startedAt, options.callId);
    return {
      toolCallId: "",
      name,
      ok: false,
      kind: "validation_error",
      value: validation.reason.slice(0, 300),
    };
  }

  try {
    const output = await withTimeout(tool.execute(validation.value), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const flat = flatten(output).slice(0, MAX_RESULT_CHARS);
    if (!flat) {
      audit(name, "error", Date.now() - startedAt, options.callId);
      return { toolCallId: "", name, ok: false, kind: "error", value: "The tool returned no content." };
    }
    audit(name, "ok", Date.now() - startedAt, options.callId);
    return { toolCallId: "", name, ok: true, kind: "ok", value: flat };
  } catch (error) {
    // Never leak stack traces, DB errors, or internals to the model.
    const message = error instanceof Error ? error.message : "";
    const kind: AuditOutcome = message === "tool_timeout" ? "timeout" : "error";
    audit(name, kind, Date.now() - startedAt, options.callId);
    if (kind === "timeout") {
      return {
        toolCallId: "",
        name,
        ok: false,
        kind: "timeout",
        value: "The tool took too long to respond. Try again or continue without it.",
      };
    }
    return { toolCallId: "", name, ok: false, kind: "error", value: "Unable to complete that tool request." };
  }
}
