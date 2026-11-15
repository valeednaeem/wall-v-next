import { NextResponse } from "next/server";
import type { QueryFilter, Types, UpdateQuery } from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import VapiWebhookEvent, { IVapiWebhookEvent } from "@/models/vapi-webhook-event";
import { corsHeaders, handleOPTIONS } from "@/lib/cors";
import { logError } from "@/lib/error-logger";
import { checkRateLimit, getClientIp, logSecurityEvent } from "@/lib/security";
import {
  authenticateVapiWebhook,
  validateVapiWebhookBody,
  buildVapiToolEventKey,
  extractVapiToolCalls,
  MAX_VAPI_WEBHOOK_BYTES,
} from "@/lib/vapi-webhook";
import { executeToolCall } from "@/lib/vapi-tools/executor";

/**
 * ARCHITECTURE DECISION (Phase 2 approval §"Critical Vapi integration"):
 * a DEDICATED Function Tool endpoint, separate from the end-of-call webhook.
 *
 * Rationale:
 * - Vapi Function tools carry their own `server.url`, so tools can target
 *   this route without touching the proven `/api/webhooks/vapi` handler
 *   (whose F-1/F-5 idempotency and persistence logic must not change).
 * - The response contracts differ fundamentally: this route MUST answer
 *   `{ results: [{ toolCallId, result | error }] }` with HTTP 200 per
 *   https://docs.vapi.ai/tools/custom-tools, while the webhook route answers
 *   `{ success, ... }` acks.
 * - Separate rate-limit key, separate validation (toolCallList shape), and a
 *   single execution path for tools — no handler assumes every event type
 *   belongs to it.
 *
 * Security posture: fail-closed shared-secret auth, size caps, structural
 * validation, per-toolCallId idempotency (replay, never re-execute), Zod
 * argument validation, execution timeout, sanitized errors, and default-deny
 * against the read-only Phase 2 registry. Identity is NOT accepted from the
 * payload — Phase 3 binds callers server-side.
 */

const RATE_LIMIT_MAX = 60; // per minute per caller IP (Vapi egress IPs)
const RATE_LIMIT_WINDOW = 60 * 1000;

export async function OPTIONS() {
  return handleOPTIONS();
}

async function safeUpdateEvent(
  filter: QueryFilter<IVapiWebhookEvent>,
  update: UpdateQuery<IVapiWebhookEvent>
): Promise<void> {
  try {
    await VapiWebhookEvent.updateOne(filter, update);
  } catch {
    // diagnostics only — never fail the response on bookkeeping
  }
}

function errorResult(name: string, toolCallId: string, error: string) {
  return { name, toolCallId, error };
}

function successResult(name: string, toolCallId: string, result: string) {
  return { name, toolCallId, result };
}

export async function POST(request: Request) {
  const headers = corsHeaders(request);
  const ip = getClientIp(request);
  let activeEventId: Types.ObjectId | null = null;

  try {
    const rl = checkRateLimit("vapi:tools:" + ip, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW);
    if (!rl.allowed) {
      await logSecurityEvent({
        type: "webhook_rate_limit",
        severity: "medium",
        ip,
        path: "/api/vapi/tools",
        method: "POST",
        blocked: true,
      });
      return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429, headers });
    }

    const auth = authenticateVapiWebhook(request);
    if (!auth.ok) {
      await logSecurityEvent({
        type: "webhook_signature_invalid",
        severity: auth.status === 503 ? "high" : "critical",
        ip,
        path: "/api/vapi/tools",
        method: "POST",
        blocked: true,
        details: { reason: auth.reason },
      });
      return NextResponse.json({ error: auth.reason }, { status: auth.status, headers });
    }

    const contentLength = Number(request.headers.get("content-length") || 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_VAPI_WEBHOOK_BYTES) {
      return NextResponse.json({ error: "Payload is too large" }, { status: 413, headers });
    }

    let rawBody: unknown;
    try {
      const rawText = await request.text();
      if (new TextEncoder().encode(rawText).byteLength > MAX_VAPI_WEBHOOK_BYTES) {
        return NextResponse.json({ error: "Payload is too large" }, { status: 413, headers });
      }
      rawBody = JSON.parse(rawText);
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400, headers });
    }

    const bodyValidation = validateVapiWebhookBody(rawBody);
    if (!bodyValidation.valid) {
      return NextResponse.json({ error: bodyValidation.reason }, { status: 400, headers });
    }

    const messageType = String(
      (rawBody as { message?: Record<string, unknown> }).message?.type ?? ""
    );
    if (messageType !== "tool-calls") {
      return NextResponse.json(
        { error: "This endpoint only accepts tool-calls messages." },
        { status: 400, headers }
      );
    }

    const extraction = extractVapiToolCalls(rawBody);
    if (!extraction.ok) {
      await logSecurityEvent({
        type: "input_validation_failed",
        severity: "low",
        ip,
        path: "/api/vapi/tools",
        method: "POST",
        blocked: true,
        details: { source: "vapi-tools", reason: extraction.reason },
      });
      return NextResponse.json({ error: extraction.reason }, { status: 400, headers });
    }

    const message = (rawBody as { message: Record<string, unknown> }).message;
    const call = message.call && typeof message.call === "object" ? (message.call as Record<string, unknown>) : undefined;
    const callId = typeof call?.id === "string" ? (call.id as string) : "";

    await connectToDatabase();

    const results: Array<ReturnType<typeof successResult> | ReturnType<typeof errorResult>> = [];

    for (const entry of extraction.entries) {
      const eventKey = buildVapiToolEventKey(entry.id);
      activeEventId = null;

      // ── Idempotency claim (same claim/reclaim pattern as the webhook) ──
      try {
        const claimed = await VapiWebhookEvent.create({
          eventKey,
          callId: callId || entry.id,
          type: "tool-calls",
          status: "processing",
        });
        activeEventId = claimed._id as Types.ObjectId;
      } catch (claimError) {
        const isDuplicateKey = (claimError as { code?: number })?.code === 11000;
        if (!isDuplicateKey) throw claimError;

        const existingEvent = await VapiWebhookEvent.findOne({ eventKey });
        if (existingEvent?.status === "processed") {
          // Replay the stored outcome — never re-execute a delivered tool call.
          if (existingEvent.result) {
            results.push(successResult(entry.name, entry.id, existingEvent.result));
          } else if (existingEvent.error) {
            results.push(errorResult(entry.name, entry.id, existingEvent.error));
          } else {
            results.push(
              successResult(
                entry.name,
                entry.id,
                "This tool call already completed for this call. Continue without re-running it."
              )
            );
          }
          continue;
        }

        const staleProcessingAt = new Date(Date.now() - 10 * 60 * 1000);
        const reclaimed = await VapiWebhookEvent.findOneAndUpdate(
          {
            eventKey,
            $or: [
              { status: "failed" },
              { status: "incomplete" },
              { status: "processing", updatedAt: { $lt: staleProcessingAt } },
            ],
          },
          { $set: { status: "processing" }, $unset: { error: 1, result: 1 } },
          { new: true }
        );
        if (!reclaimed) {
          // A concurrent delivery is executing this exact tool call right now.
          results.push(
            errorResult(entry.name, entry.id, "This tool call is already in progress.")
          );
          continue;
        }
        activeEventId = reclaimed._id as Types.ObjectId;
      }

      // ── Execute (read-only registry; validation + timeout inside) ──
      const outcome = await executeToolCall(entry.name, entry.arguments, { callId });

      if (outcome.ok) {
        results.push(successResult(entry.name, entry.id, outcome.value));
        await safeUpdateEvent(
          { _id: activeEventId },
          {
            $set: { status: "processed", result: outcome.value.slice(0, 8000), processedAt: new Date() },
            $unset: { error: 1 },
          }
        );
      } else {
        results.push(errorResult(entry.name, entry.id, outcome.value));
        // Deterministic tool-level failures are terminal: store them so a
        // duplicate delivery replays the same answer instead of re-running.
        await safeUpdateEvent(
          { _id: activeEventId },
          {
            $set: { status: "processed", error: outcome.value.slice(0, 500), processedAt: new Date() },
            $unset: { result: 1 },
          }
        );
        if (outcome.kind === "unknown_tool") {
          await logSecurityEvent({
            type: "input_validation_failed",
            severity: "medium",
            ip,
            path: "/api/vapi/tools",
            method: "POST",
            blocked: true,
            details: { source: "vapi-tools", reason: "unknown_tool", tool: entry.name.slice(0, 100) },
          });
        }
      }
      activeEventId = null;
    }

    // Vapi contract: HTTP 200 with one entry per toolCallId, flat strings,
    // `result` XOR `error`. Failures do NOT change the status code.
    return NextResponse.json({ results }, { status: 200, headers });
  } catch (error) {
    await safeUpdateEvent(
      { _id: activeEventId },
      {
        $set: {
          status: "failed",
          error: error instanceof Error ? error.message.slice(0, 500) : "Tool execution failed",
        },
      }
    );
    await logError({
      level: "error",
      message: "Error processing Vapi tool call",
      source: "api/vapi/tools",
      stack: error instanceof Error ? error.stack : undefined,
    });
    // Infrastructure failure (e.g. DB unavailable): non-200 so Vapi can retry;
    // tool-level failures never reach here — they answer 200 with `error`.
    return NextResponse.json({ error: "Tool processing failed" }, { status: 500, headers });
  }
}
