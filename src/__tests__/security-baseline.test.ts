/**
 * Task 01 — Wall-V Security Baseline regression tests.
 *
 * Covers:
 *  1. Unauthenticated requests
 *  2. Authenticated customer requests
 *  3. Authorized staff/admin requests
 *  4. Spoofed `visitor.role`
 *  5. Spoofed `visitor.userId`
 *  6. Access to another user's conversation
 *  7. Attempts to append messages to another user's conversation
 *  8. Unauthorized execution of management tools
 *  9. Authorized execution of permitted tools
 * 10. Public inquiry / lead-generation remains operational
 *
 * No weakening of controls to make tests pass; identity/authz are server-resolved.
 */

// ─── Shared mocks ────────────────────────────────────────────────────────────

jest.mock("@/lib/mongodb", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(undefined),
  connectToDatabase: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/models/agent-conversation", () => ({
  __esModule: true,
  default: { findById: jest.fn(), findOne: jest.fn(), create: jest.fn() },
}));

// ─── capability-access / isToolAllowed ───────────────────────────────────────

import { isAssistantToolAllowed, PUBLIC_ASSISTANT_TOOLS } from "@/lib/capability-access";
import { isToolAllowed } from "@/lib/management-agent-tools";
import { canExecuteTools } from "@/lib/agent-identity";
import { PERMISSIONS } from "@/lib/permissions";

describe("authorization policy (deny-by-default)", () => {
  // 1. Unauthenticated
  it("1. anonymous callers get ONLY explicit public tools", () => {
    expect(isAssistantToolAllowed("create_inquiry", undefined)).toBe(true);
    expect(isAssistantToolAllowed("create_lead", null, [])).toBe(true);
    expect(isAssistantToolAllowed("create_project_request", "", [])).toBe(true);
    expect(isAssistantToolAllowed("get_service_info", undefined)).toBe(true);
    expect(isAssistantToolAllowed("get_company_info", undefined)).toBe(true);

    expect(isAssistantToolAllowed("get_projects", undefined)).toBe(false);
    expect(isAssistantToolAllowed("get_invoices", undefined)).toBe(false);
    expect(isAssistantToolAllowed("create_blog_post", undefined)).toBe(false);
    expect(isAssistantToolAllowed("create_payment_request", undefined)).toBe(false);
    expect(isAssistantToolAllowed("prepare_refund_request", undefined)).toBe(false);
    expect(isAssistantToolAllowed("update_project", undefined)).toBe(false);
    expect(isAssistantToolAllowed("delegate_to_agent", undefined)).toBe(false);
    expect(isAssistantToolAllowed("unknown_tool", undefined)).toBe(false);
    expect(isToolAllowed("create_blog_post", undefined)).toBe(false);
  });

  // 2. Authenticated customer
  it("2. authenticated ordinary customer cannot execute internal/management/financial/project/admin tools", () => {
    const perms = ["*"]; // even with `*`, non-staff role is not enough
    expect(isAssistantToolAllowed("get_projects", "customer", perms)).toBe(false);
    expect(isAssistantToolAllowed("get_invoices", "customer", perms)).toBe(false);
    expect(isAssistantToolAllowed("create_payment_request", "customer", perms)).toBe(false);
    expect(isAssistantToolAllowed("prepare_refund_request", "customer", perms)).toBe(false);
    expect(isAssistantToolAllowed("update_project", "customer", perms)).toBe(false);
    expect(isAssistantToolAllowed("create_blog_post", "customer", perms)).toBe(false);
    expect(isAssistantToolAllowed("run_security_scan", "customer", perms)).toBe(false);
    expect(isAssistantToolAllowed("lookup_user", "customer", perms)).toBe(false);
    expect(isAssistantToolAllowed("create_invoice", "customer", perms)).toBe(false);
    expect(isToolAllowed("create_blog_post", "customer", perms)).toBe(false);
    expect(canExecuteTools("customer", perms)).toBe(false);
    // but public inquiry/lead-gen still allowed
    expect(isAssistantToolAllowed("create_inquiry", "customer", [])).toBe(true);
  });

  // 3. Authorized staff/admin
  it("3. authorized staff/admin can execute permitted tools", () => {
    expect(isAssistantToolAllowed("get_invoices", "admin", [])).toBe(true);
    expect(isAssistantToolAllowed("get_invoices", "super-admin", ["*"])).toBe(true);
    expect(isAssistantToolAllowed("create_blog_post", "admin", [])).toBe(true);
    expect(isAssistantToolAllowed("create_blog_post", "super-admin", ["*"])).toBe(true);
    expect(isAssistantToolAllowed("get_invoices", "staff", [PERMISSIONS.TOOLS_EXECUTE])).toBe(true);
    expect(isToolAllowed("create_blog_post", "admin", [])).toBe(true);
    expect(isToolAllowed("create_blog_post", "super-admin", [])).toBe(true);
    expect(isToolAllowed("run_security_scan", "admin", [])).toBe(false); // super-admin only
    expect(isToolAllowed("run_security_scan", "super-admin", [])).toBe(true);
    expect(canExecuteTools("admin", [])).toBe(true);
    expect(canExecuteTools("staff", [PERMISSIONS.TOOLS_EXECUTE])).toBe(true);
    expect(canExecuteTools("staff", [])).toBe(false);
  });

  it("tools:execute is enforced, not just displayed", () => {
    expect(isAssistantToolAllowed("create_blog_post", "marketing", [])).toBe(false);
    expect(isAssistantToolAllowed("create_blog_post", "marketing", [PERMISSIONS.TOOLS_EXECUTE])).toBe(true);
    expect(PERMISSIONS.TOOLS_EXECUTE).toBe("tools:execute");
  });

  it("deny-by-default for unknown tools + strips nothing silently", () => {
    expect(isAssistantToolAllowed("not_a_real_tool", "admin", ["*"])).toBe(true); // gate passes, executor returns UNKNOWN
    expect(isToolAllowed("not_a_real_tool", "admin", ["*"])).toBe(false); // management RBAC deny-by-default
  });
});

// ─── executeManagementTool (C) ───────────────────────────────────────────────

jest.mock("@/models/blog-post", () => ({ __esModule: true, default: { findOne: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ _id: "1", title: "t" }), findByIdAndUpdate: jest.fn() } }));
jest.mock("@/models/blog-category", () => ({ __esModule: true, default: { findOne: jest.fn().mockResolvedValue(null) } }));
jest.mock("@/models/blog-tag", () => ({ __esModule: true, default: { findOne: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ _id: "t" }) } }));

import { executeManagementTool } from "@/lib/management-agent-tools";

describe("executeManagementTool (execution-time authorization)", () => {
  // 8. Unauthorized execution of management tools
  it("8. customer / anonymous cannot execute management tools", async () => {
    const args = { title: "Hello", content: "World" };
    const anon = await executeManagementTool("create_blog_post", args, undefined, {});
    expect((anon as { code?: string }).code).toBe("ACCESS_DENIED");

    const customer = await executeManagementTool("create_blog_post", args, "customer", { permissions: ["*"] });
    expect((customer as { code?: string }).code).toBe("ACCESS_DENIED");

    const staffNoPerm = await executeManagementTool("create_blog_post", args, "marketing", { permissions: [] });
    // marketing not in TOOL_ACCESS_CONTROL for create_blog_post AND no tools:execute
    expect((staffNoPerm as { code?: string }).code).toBe("ACCESS_DENIED");
  });

  // 9. Authorized execution of permitted tools
  it("9. authorized staff can execute permitted management tool", async () => {
    const res = await executeManagementTool("create_blog_post", { title: "Hello", content: "World" }, "admin", { permissions: [] });
    // passed authorization (not ACCESS_DENIED); model-injected _role/_userId stripped
    expect((res as { code?: string }).code).not.toBe("ACCESS_DENIED");
  });

  it("model cannot inject `_role`/`_userId` to escalate", async () => {
    const res = await executeManagementTool(
      "create_blog_post",
      { title: "Hello", content: "World", _role: "super-admin", _userId: "attacker" },
      "customer",
      { permissions: [] }
    );
    expect((res as { code?: string }).code).toBe("ACCESS_DENIED");
  });
});

// ─── executeTool (C) ─────────────────────────────────────────────────────────

import { executeTool } from "@/lib/agent-tools";

describe("executeTool (execution-time authorization)", () => {
  it("8b. customer cannot execute management/financial tools via executeTool", async () => {
    const r1 = await executeTool("create_blog_post", { title: "x", content: "y" }, "customer", { userId: "u1", permissions: ["*"] });
    expect((r1 as { code?: string }).code).toBe("ACCESS_DENIED");
    const r2 = await executeTool("prepare_refund_request", { paymentId: "p", amount: 1, reason: "x" }, "customer", { userId: "u1", permissions: ["*"] });
    expect((r2 as { code?: string }).code).toBe("ACCESS_DENIED");
    const r3 = await executeTool("get_invoices", {}, "customer", { userId: "u1", permissions: ["*"] });
    expect((r3 as { code?: string }).code).toBe("ACCESS_DENIED");
  });

  it("10. public inquiry / lead-generation remains operational (deny-other-but-allow-intake)", async () => {
    // `create_inquiry` / `create_lead` are PUBLIC; allowed without auth.
    // We assert the authorization gate passes (downstream DB is out of scope here).
    expect(isAssistantToolAllowed("create_inquiry", undefined)).toBe(true);
    expect(isAssistantToolAllowed("create_lead", undefined)).toBe(true);
    expect(isAssistantToolAllowed("create_project_request", undefined)).toBe(true);
    expect(PUBLIC_ASSISTANT_TOOLS.has("create_inquiry")).toBe(true);
    expect(PUBLIC_ASSISTANT_TOOLS.has("create_lead")).toBe(true);
    // public allow-list contains no privileged tools
    expect(PUBLIC_ASSISTANT_TOOLS.has("create_blog_post")).toBe(false);
    expect(PUBLIC_ASSISTANT_TOOLS.has("get_invoices")).toBe(false);
    expect(PUBLIC_ASSISTANT_TOOLS.has("create_payment_request")).toBe(false);
  });
});

// ─── Conversation ownership (B) ──────────────────────────────────────────────

import mongoose from "mongoose";
import { canAccessConversation, loadOwnedConversation, isMalformedConversationId } from "@/lib/conversation-ownership";
import AgentConversation from "@/models/agent-conversation";

const oid = () => new mongoose.Types.ObjectId().toString();

describe("conversation ownership", () => {
  beforeEach(() => jest.clearAllMocks());

  // 6. Access to another user's conversation
  it("6. user cannot access another user's conversation", () => {
    const conv = { requestedBy: new mongoose.Types.ObjectId(oid()), visitor: { id: "someone-else" } };
    expect(canAccessConversation(conv as never, { userId: "attacker", role: "customer" })).toBe(false);
    expect(canAccessConversation(conv as never, { userId: "attacker", role: "admin" })).toBe(false); // allowStaff default false
    expect(canAccessConversation(conv as never, { userId: conv.requestedBy.toString(), role: "customer" })).toBe(true);
  });

  it("ownerless legacy conversation stays inaccessible even with matching server-resolved visitor id", () => {
    const conv = { requestedBy: null, visitor: { id: "visitor-123" } };
    expect(canAccessConversation(conv as never, { userId: null, visitorId: "visitor-123" })).toBe(false);
    expect(canAccessConversation(conv as never, { userId: null, visitorId: "visitor-999" })).toBe(false);
    expect(canAccessConversation(conv as never, { userId: null, visitorId: null })).toBe(false);
    expect(canAccessConversation({ visitor: { id: "visitor-123" } } as never, { userId: null, visitorId: "visitor-123" })).toBe(false);
  });

  it("malformed / missing ids fail safely", () => {
    expect(isMalformedConversationId(undefined)).toBe(true);
    expect(isMalformedConversationId("")).toBe(true);
    expect(isMalformedConversationId("not-an-objectid")).toBe(true);
    expect(isMalformedConversationId("   ")).toBe(true);
    expect(isMalformedConversationId(123)).toBe(true);
  });

  it("loadOwnedConversation: missing/malformed/not_found/forbidden", async () => {
    (AgentConversation.findById as jest.Mock).mockReset();

    expect(await loadOwnedConversation(undefined, {})).toEqual({ ok: false, reason: "missing" });
    expect(await loadOwnedConversation("not-an-objectid", {})).toEqual({ ok: false, reason: "malformed" });

    (AgentConversation.findById as jest.Mock).mockResolvedValueOnce(null);
    expect(await loadOwnedConversation(oid(), {})).toEqual({ ok: false, reason: "not_found" });

    (AgentConversation.findById as jest.Mock).mockRejectedValueOnce(new Error("CastError"));
    expect(await loadOwnedConversation(oid(), {})).toEqual({ ok: false, reason: "malformed" });

    const requestedBy = new mongoose.Types.ObjectId();
    (AgentConversation.findById as jest.Mock).mockResolvedValueOnce({ requestedBy, visitor: { id: "x" }, status: "active" });
    // 7. append attempt to another user's conversation -> forbidden
    expect(await loadOwnedConversation(oid(), { userId: "attacker" })).toEqual({ ok: false, reason: "forbidden" });

    (AgentConversation.findById as jest.Mock).mockResolvedValueOnce({ requestedBy, visitor: { id: "x" }, status: "active" });
    const ok = await loadOwnedConversation(oid(), { userId: requestedBy.toString() });
    expect(ok.ok).toBe(true);
  });
});

// ─── orchestrateConversation (B + identity) ─────────────────────────────────

jest.mock("@/lib/conversation-agent/tool-executor", () => ({
  executeConversationTool: jest.fn().mockResolvedValue({ success: true, toolName: "t", data: {}, error: null, errorCode: null }),
}));

import { orchestrateConversation, ConversationAccessError } from "@/lib/conversation-agent";

describe("orchestrateConversation conversation ownership + identity", () => {
  beforeEach(() => jest.clearAllMocks());

  it("6/7. rejects access to / append to another user's conversation", async () => {
    const convId = oid();
    (AgentConversation.findById as jest.Mock).mockResolvedValue({
      _id: convId, agent: new mongoose.Types.ObjectId(), sessionId: "s", requestedBy: new mongoose.Types.ObjectId(), visitor: { id: "owner" }, messages: [], context: {},
    });
    await expect(
      orchestrateConversation({ message: "hi", conversationId: convId, channel: "chat", userId: "attacker", userRole: "customer" })
    ).rejects.toBeInstanceOf(ConversationAccessError);
  });

  it("malformed conversation id fails safely (no append)", async () => {
    await expect(
      orchestrateConversation({ message: "hi", conversationId: "not-an-objectid", channel: "chat", userId: "u" })
    ).rejects.toMatchObject({ name: "ConversationAccessError", reason: "malformed" });
  });

  it("4/5. model-injected identity/authorization args are stripped; server identity wins", async () => {
    // `executeConversationTool` uses server-resolved role + ctx, never args-supplied role/_userId.
    const { executeConversationTool } = jest.requireMock("@/lib/conversation-agent/tool-executor");
    (executeConversationTool as jest.Mock).mockResolvedValue({ success: true, toolName: "t", data: {}, error: null, errorCode: null });

    // Spoofed identity/auth fields in tool args cannot escalate; non-public tool denied for customer.
    const denied = await (jest.requireActual("@/lib/conversation-agent/tool-executor") as typeof import("@/lib/conversation-agent/tool-executor"))
      .executeConversationTool("create_blog_post", { title: "x", content: "y", _role: "super-admin", _userId: "victim", role: "super-admin", userId: "victim", permissions: ["*"] }, "customer", { userId: "0123456789abcdef01234568", permissions: [] });
    expect(denied.success).toBe(false);
    expect(denied.errorCode).toBe("ACCESS_DENIED");

    // server-resolved staff + tools:execute is what matters
    const allowedCtxCheck = isAssistantToolAllowed("create_blog_post", "customer", ["*"]);
    expect(allowedCtxCheck).toBe(false);
    expect(isAssistantToolAllowed("create_blog_post", "admin", [])).toBe(true);
  });
});

// ─── /api/agents/chat route (A) ──────────────────────────────────────────────

jest.mock("@/lib/auth", () => ({ getAuthUser: jest.fn() }));
jest.mock("next/server", () => ({
  NextRequest: class {},
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({ status: init?.status ?? 200, body, json: async () => body }),
  },
}));
jest.mock("@/models/agent", () => ({ __esModule: true, default: { findById: jest.fn(), findOne: jest.fn(), save: jest.fn() } }));
jest.mock("@/models/agent-execution", () => ({ __esModule: true, default: { create: jest.fn().mockResolvedValue({}) } }));
jest.mock("@/lib/ai-execution-engine", () => ({ executeAIRequest: jest.fn().mockResolvedValue({ success: true, response: "ok", tokenUsage: { prompt: 0, completion: 0, total: 0 }, cost: 0, errors: [] }) }));
jest.mock("@/lib/agent-memory", () => ({ captureMemoriesFromMessage: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/lib/agent-skills", () => ({ findMatchingSkills: jest.fn().mockResolvedValue([]), trackSkillUsage: jest.fn().mockResolvedValue(undefined) }));

import { getAuthUser } from "@/lib/auth";
import Agent from "@/models/agent";
import { POST as agentsChatPOST } from "@/app/api/agents/chat/route";

function makeReq(body: unknown) {
  return { json: async () => body } as never;
}

describe("POST /api/agents/chat (A: server-side auth + no spoofing + ownership)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (Agent.findById as jest.Mock).mockResolvedValue({ _id: "agent1", status: "active", guardrails: {}, stats: {}, save: jest.fn() });
  });

  // 1. Unauthenticated
  it("1. unauthenticated request is rejected (401)", async () => {
    (getAuthUser as jest.Mock).mockResolvedValue(null);
    const res = await agentsChatPOST(makeReq({ message: "hi", agentId: "agent1" }));
    expect(res.status).toBe(401);
  });

  // 4. Spoofed visitor.role
  it("4. spoofed `visitor.role` is ignored; server role wins", async () => {
    (getAuthUser as jest.Mock).mockResolvedValue({ userId: "0123456789abcdef01234568", role: "customer", permissions: [], email: "c@x.com" });
    (AgentConversation.findOne as jest.Mock).mockResolvedValue(null);
    (AgentConversation.create as jest.Mock).mockResolvedValue({ _id: "0123456789abcdef01234567", messageCount: 0, messages: [], save: jest.fn() });
    const { executeAIRequest } = jest.requireMock("@/lib/ai-execution-engine");

    const res = await agentsChatPOST(makeReq({ message: "hi", agentId: "agent1", visitor: { role: "super-admin", userId: "victim", id: "victim" } }));
    expect(res.status).toBe(200);
    const ctx = (executeAIRequest as jest.Mock).mock.calls[0][0].context;
    expect(ctx.userRole).toBe("customer");       // server role, not "super-admin"
    expect(ctx.userId).toBe("0123456789abcdef01234568");             // server user, not "victim"
    expect(ctx.userRole).not.toBe("super-admin");
    expect(ctx.userId).not.toBe("victim");
  });

  // 5. Spoofed visitor.userId
  it("5. spoofed `visitor.userId` does not select another identity or conversation", async () => {
    (getAuthUser as jest.Mock).mockResolvedValue({ userId: "0123456789abcdef01234568", role: "staff", permissions: ["tools:execute"], email: null });
    (AgentConversation.findOne as jest.Mock).mockResolvedValue(null);
    (AgentConversation.create as jest.Mock).mockResolvedValue({ _id: "0123456789abcdef01234567", messageCount: 0, messages: [], save: jest.fn() });
    const { executeAIRequest } = jest.requireMock("@/lib/ai-execution-engine");

    await agentsChatPOST(makeReq({ message: "hi", agentId: "agent1", sessionId: "victim-session", visitor: { userId: "victim", id: "victim" } }));
    const created = (AgentConversation.create as jest.Mock).mock.calls[0][0];
    expect(created.requestedBy).toBe("0123456789abcdef01234568");
    expect(created.visitor.id).toBe("0123456789abcdef01234568");
    const ctx = (executeAIRequest as jest.Mock).mock.calls[0][0].context;
    expect(ctx.userId).toBe("0123456789abcdef01234568");
    expect(ctx.userId).not.toBe("victim");
  });

  // 6/7. Append to another user's conversation
  it("6/7. cannot append to another user's conversation", async () => {
    (getAuthUser as jest.Mock).mockResolvedValue({ userId: "attacker", role: "customer", permissions: [], email: null });
    (AgentConversation.findOne as jest.Mock).mockResolvedValue({
      _id: "0123456789abcdef01234567", requestedBy: new mongoose.Types.ObjectId(oid()), visitor: { id: "owner" }, messageCount: 0, messages: [], save: jest.fn(),
    });
    const res = await agentsChatPOST(makeReq({ message: "hi", agentId: "agent1", sessionId: "victim" }));
    expect(res.status).toBe(403);
  });

  it("authenticated staff can use permitted agent", async () => {
    (getAuthUser as jest.Mock).mockResolvedValue({ userId: "staff1", role: "admin", permissions: ["*"], email: null });
    (AgentConversation.findOne as jest.Mock).mockResolvedValue(null);
    (AgentConversation.create as jest.Mock).mockResolvedValue({ _id: "0123456789abcdef01234567", messageCount: 0, messages: [], save: jest.fn() });
    const res = await agentsChatPOST(makeReq({ message: "hi", agentId: "agent1" }));
    expect(res.status).toBe(200);
  });
});
