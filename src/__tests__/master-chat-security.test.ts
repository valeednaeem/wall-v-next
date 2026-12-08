/**
 * Task 01A — /api/agents/master-chat authentication + conversation ownership.
 */

jest.mock("@/lib/mongodb", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(undefined),
  connectToDatabase: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/models/agent-conversation", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn(), findById: jest.fn(), findOneAndUpdate: jest.fn() },
}));

jest.mock("@/models/agent", () => ({
  __esModule: true,
  default: { findById: jest.fn() },
}));

jest.mock("@/models/agent-execution", () => ({
  __esModule: true,
  default: { create: jest.fn().mockResolvedValue({}) },
}));

jest.mock("@/models/project-request", () => ({ __esModule: true, default: { create: jest.fn() } }));
jest.mock("@/models/user", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn(), findById: jest.fn() },
}));
jest.mock("@/models/client", () => ({ __esModule: true, default: { findOne: jest.fn(), create: jest.fn(), save: jest.fn() } }));
jest.mock("@/models/project", () => ({ __esModule: true, default: { create: jest.fn() } }));
jest.mock("@/models/invoice", () => ({ __esModule: true, default: { countDocuments: jest.fn(), create: jest.fn() } }));
jest.mock("@/lib/agent-memory", () => ({ captureMemoriesFromMessage: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/lib/ai-execution-engine", () => ({ executeAIRequest: jest.fn().mockResolvedValue({ success: true, response: "ok", duration: 1, tokenUsage: {}, cost: 0, errors: [] }) }));
jest.mock("@/lib/auth", () => ({ getAuthUser: jest.fn() }));
jest.mock("@/lib/security", () => ({
  checkRateLimit: jest.fn().mockReturnValue({ allowed: true }),
  getClientIp: jest.fn().mockReturnValue("127.0.0.1"),
  RATE_LIMITS: { MASTER_CHAT: { maxRequests: 30, windowMs: 60_000 } },
  logSecurityEvent: jest.fn().mockResolvedValue(undefined),
  sanitizeString: (v: string) => v,
  validateEmail: () => true,
}));
jest.mock("next/server", () => ({
  NextRequest: class {},
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({ status: init?.status ?? 200, body, json: async () => body }),
  },
}));

import AgentConversation from "@/models/agent-conversation";
import Agent from "@/models/agent";
import User from "@/models/user";
import { executeAIRequest } from "@/lib/ai-execution-engine";
import { getAuthUser } from "@/lib/auth";
import { PUBLIC_ASSISTANT_TOOLS } from "@/lib/capability-access";
import { POST as masterChatPOST } from "@/app/api/agents/master-chat/route";

type Conversation = {
  _id: string;
  agent: string;
  sessionId: string;
  channel: string;
  status: string;
  requestedBy?: string | null;
  visitor?: { id?: string; name?: string; email?: string; role?: string; userId?: string };
  context: Record<string, unknown>;
  messages: { role: string; content: string; timestamp: Date }[];
  messageCount: number;
  tokenUsage: { prompt: number; completion: number; total: number };
  cost: number;
  startedAt: Date;
  outcome?: string;
  outcomeDetails?: Record<string, unknown>;
  save: jest.Mock;
};

function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    _id: "0123456789abcdef01234567",
    agent: "0123456789abcdef01234567",
    sessionId: "owned-session",
    channel: "website",
    status: "active",
    requestedBy: "0123456789abcdef01234570",
    visitor: { id: "0123456789abcdef01234570" },
    context: {},
    messages: [],
    messageCount: 0,
    tokenUsage: { prompt: 0, completion: 0, total: 0 },
    cost: 0,
    startedAt: new Date(),
    save: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function req(body: unknown) {
  return { headers: { get: () => null }, json: async () => body } as never;
}

function authenticated(overrides: Record<string, unknown> = {}) {
  (getAuthUser as jest.Mock).mockResolvedValue({
    userId: "0123456789abcdef01234570",
    email: "real@example.com",
    role: "customer",
    permissions: [],
    ...overrides,
  });
}

function agent() {
  return {
    _id: "0123456789abcdef01234567",
    name: "Master",
    status: "active",
    stats: { totalConversations: 0, totalMessages: 0, lastActive: new Date() },
    save: jest.fn().mockResolvedValue(undefined),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  authenticated();
  (Agent.findById as jest.Mock).mockResolvedValue(agent());
  (AgentConversation.findOne as jest.Mock).mockResolvedValue(null);
  (AgentConversation.findOneAndUpdate as jest.Mock).mockResolvedValue(makeConversation({ messageCount: 2 }));
  (AgentConversation.create as jest.Mock).mockImplementation(async (data: Record<string, unknown>) =>
    makeConversation({
      ...data,
      _id: "0123456789abcdef01234568",
      sessionId: String(data.sessionId || ""),
      requestedBy: (data.requestedBy as string | null) ?? null,
      visitor: data.visitor as Conversation["visitor"],
      context: (data.context as Record<string, unknown>) ?? {},
      messages: [],
      messageCount: 0,
    })
  );
  (User.findById as jest.Mock).mockReturnValue({
    select: () => ({ lean: async () => ({ name: "Real User", email: "real@example.com" }) }),
  });
});

// 1. Unauthenticated POST requests receive 401.
it("rejects unauthenticated POST requests with 401", async () => {
  (getAuthUser as jest.Mock).mockResolvedValue(null);
  const res = await masterChatPOST(req({ message: "hello", agentId: "0123456789abcdef01234567" }));
  expect(res.status).toBe(401);
  expect(AgentConversation.findOne).not.toHaveBeenCalled();
  expect(executeAIRequest).not.toHaveBeenCalled();
});

// 2. Authenticated users can create their own valid conversations.
it("authenticated users can create their own valid conversations", async () => {
  const res = await masterChatPOST(req({ message: "hello", agentId: "0123456789abcdef01234567", sessionId: "new-session" }));
  expect(res.status).toBe(200);
  expect(AgentConversation.create).toHaveBeenCalled();
  expect(executeAIRequest).toHaveBeenCalled();
});

// 3. Authenticated users can continue their own conversations.
it("authenticated users can continue their own conversations", async () => {
  const conversation = makeConversation({
    sessionId: "owned-session",
    requestedBy: "0123456789abcdef01234570",
    visitor: { id: "0123456789abcdef01234570" },
    messages: [{ role: "user", content: "earlier", timestamp: new Date() }],
    messageCount: 1,
  });
  (AgentConversation.findOne as jest.Mock).mockResolvedValue(conversation);

  const res = await masterChatPOST(req({ message: "continue", agentId: "0123456789abcdef01234567", sessionId: "owned-session" }));
  expect(res.status).toBe(200);
  const appendCalls = (AgentConversation.findOneAndUpdate as jest.Mock).mock.calls;
  expect(JSON.stringify(appendCalls)).toContain('"content":"continue"');
  expect(executeAIRequest).toHaveBeenCalledWith(expect.objectContaining({ message: "continue" }));
  expect(executeAIRequest).toHaveBeenCalledWith(expect.objectContaining({ conversationHistory: expect.any(Array) }));
});

// 4. A user cannot read or append to another user's conversation.
it("a user cannot read or append to another user's conversation", async () => {
  const victim = makeConversation({
    sessionId: "victim-session",
    requestedBy: "0123456789abcdef01234571",
    visitor: { id: "victim" },
    messages: [{ role: "user", content: "private victim history", timestamp: new Date() }],
    messageCount: 1,
  });
  (AgentConversation.findOne as jest.Mock).mockResolvedValue(victim);

  const res = await masterChatPOST(req({ message: "inject", agentId: "0123456789abcdef01234567", sessionId: "victim-session" }));
  expect(res.status).toBe(403);
  expect(victim.messages).toHaveLength(1);
  expect(victim.messages[0].content).toBe("private victim history");
  expect(victim.save).not.toHaveBeenCalled();
  expect(executeAIRequest).not.toHaveBeenCalled();
});

// 5. Client-supplied visitor.userId cannot impersonate another user.
it("client-supplied visitor.userId cannot impersonate another user", async () => {
  (AgentConversation.create as jest.Mock).mockImplementation(async (data: Record<string, unknown>) => makeConversation(data));
  await masterChatPOST(req({
    message: "hello",
    agentId: "0123456789abcdef01234567",
    sessionId: "new-session",
    visitor: { userId: "victim", id: "0123456789abcdef01234570", role: "customer", email: "victim@example.com" },
  }));

  const created = (AgentConversation.create as jest.Mock).mock.calls[0][0];
  expect(created.requestedBy).toBe("0123456789abcdef01234570");
  expect(created.visitor.id).toBe("0123456789abcdef01234570");
  expect(created.visitor.userId).toBeUndefined();
  expect(created.visitor.email).not.toBe("victim@example.com");
  const ctx = (executeAIRequest as jest.Mock).mock.calls[0][0].context;
  expect(ctx.userId).toBe("0123456789abcdef01234570");
  expect(ctx.visitorId).toBe("0123456789abcdef01234570");
  expect(ctx.userId).not.toBe("victim");
});

// 6. Client-supplied visitor.id cannot impersonate another user.
it("client-supplied visitor.id cannot impersonate another user", async () => {
  await masterChatPOST(req({
    message: "hello",
    agentId: "0123456789abcdef01234567",
    sessionId: "new-session",
    visitor: { id: "victim" },
  }));

  const created = (AgentConversation.create as jest.Mock).mock.calls[0][0];
  expect(created.visitor.id).toBe("0123456789abcdef01234570");
  expect(created.visitor.id).not.toBe("victim");
  const ctx = (executeAIRequest as jest.Mock).mock.calls[0][0].context;
  expect(ctx.visitorId).toBe("0123456789abcdef01234570");
  expect(ctx.visitorId).not.toBe("victim");
});

// 7. Client-supplied visitor.role cannot elevate privileges.
it("client-supplied visitor.role cannot elevate privileges", async () => {
  await masterChatPOST(req({
    message: "hello",
    agentId: "0123456789abcdef01234567",
    sessionId: "new-session",
    visitor: { role: "super-admin", id: "victim", userId: "victim" },
  }));

  const created = (AgentConversation.create as jest.Mock).mock.calls[0][0];
  expect(created.visitor.role).toBeUndefined();
  const ctx = (executeAIRequest as jest.Mock).mock.calls[0][0].context;
  expect(ctx.userRole).toBe("customer");
  expect(ctx.userRole).not.toBe("super-admin");
  expect(ctx.permissions).toEqual([]);
});

// 8. Invalid or foreign session identifiers are rejected rather than silently creating.
it("malformed session identifiers are rejected rather than silently creating", async () => {
  for (const sessionId of ["", " ", "not a session", "x".repeat(201), "$ne", 123, null]) {
    jest.clearAllMocks();
    authenticated();
    (Agent.findById as jest.Mock).mockResolvedValue(agent());
    (AgentConversation.findOne as jest.Mock).mockResolvedValue(null);
    const res = await masterChatPOST(req({ message: "hello", agentId: "0123456789abcdef01234567", sessionId }));
    expect(res.status).toBe(400);
    expect(AgentConversation.create).not.toHaveBeenCalled();
    expect(executeAIRequest).not.toHaveBeenCalled();
  }
});

it("foreign session identifiers are rejected rather than silently creating", async () => {
  const victim = makeConversation({ sessionId: "victim-session", requestedBy: "0123456789abcdef01234571", visitor: { id: "victim" } });
  (AgentConversation.findOne as jest.Mock).mockResolvedValue(victim);
  const res = await masterChatPOST(req({ message: "hello", agentId: "0123456789abcdef01234567", sessionId: "victim-session" }));
  expect(res.status).toBe(403);
  expect(AgentConversation.create).not.toHaveBeenCalled();
  expect(executeAIRequest).not.toHaveBeenCalled();
});

it("checks sessionId across active, ended, archived, escalated; inactive own + foreign + ownerless rejected", async () => {
  // `findOne` intentionally has no `status` filter; route checks returned status.
  const findOne = AgentConversation.findOne as jest.Mock;
  await masterChatPOST(req({ message: "hello", agentId: "0123456789abcdef01234567", sessionId: "same-session" }));
  expect(findOne.mock.calls[0][0].status).toBeUndefined();

  for (const requestedBy of ["0123456789abcdef01234570", "victim", null]) {
    for (const status of ["ended", "archived", "escalated"]) {
      jest.clearAllMocks();
      authenticated();
      (Agent.findById as jest.Mock).mockResolvedValue(agent());
      (AgentConversation.findOne as jest.Mock).mockResolvedValue(makeConversation({ sessionId: "same-session", requestedBy, status }));
      const res = await masterChatPOST(req({ message: "hello", agentId: "0123456789abcdef01234567", sessionId: "same-session" }));
      expect(res.status).toBe(403);
      expect(AgentConversation.create).not.toHaveBeenCalled();
      expect(executeAIRequest).not.toHaveBeenCalled();
    }
  }
  // Active was tested separately; reject foreign + ownerless active too.
  for (const requestedBy of ["victim", null]) {
    jest.clearAllMocks();
    authenticated();
    (Agent.findById as jest.Mock).mockResolvedValue(agent());
    (AgentConversation.findOne as jest.Mock).mockResolvedValue(makeConversation({ sessionId: "same-session", requestedBy, status: "active" }));
    const res = await masterChatPOST(req({ message: "hello", agentId: "0123456789abcdef01234567", sessionId: "same-session" }));
    expect(res.status).toBe(403);
    expect(AgentConversation.create).not.toHaveBeenCalled();
  }
});

it("concurrent creation for same agent + session id creates only one conversation", async () => {
  const created: Conversation[] = [];
  (AgentConversation.findOne as jest.Mock).mockImplementation(async () => created[0] ?? null);
  (AgentConversation.create as jest.Mock).mockImplementation(async (data: Record<string, unknown>) => {
    const conversation = makeConversation({
      ...data,
      _id: "0123456789abcdef01234569",
      sessionId: String(data.sessionId || ""),
      requestedBy: (data.requestedBy as string | null) ?? null,
      messages: [],
      messageCount: 0,
    });
    created.push(conversation);
    return conversation;
  });
  (AgentConversation.findOneAndUpdate as jest.Mock).mockResolvedValue(makeConversation({ messageCount: 2 }));

  const [a, b] = await Promise.all([
    masterChatPOST(req({ message: "one", agentId: "0123456789abcdef01234567", sessionId: "race-session" })),
    masterChatPOST(req({ message: "two", agentId: "0123456789abcdef01234567", sessionId: "race-session" })),
  ]);
  expect(a.status).toBe(200);
  expect(b.status).toBe(200);
  expect(AgentConversation.create).toHaveBeenCalledTimes(1);
  expect(created).toHaveLength(1);
});

// 9. New conversations store authenticated server-derived ownership identity.
it("new conversations store authenticated server-derived ownership identity", async () => {
  await masterChatPOST(req({
    message: "hello",
    agentId: "0123456789abcdef01234567",
    sessionId: "new-session",
    visitor: { id: "victim", userId: "victim", name: "Victim", email: "victim@example.com", role: "admin" },
    context: { page: "evil", metadata: { injected: true } },
  }));

  const created = (AgentConversation.create as jest.Mock).mock.calls[0][0];
  expect(created.requestedBy).toBe("0123456789abcdef01234570");
  expect(created.visitor).toEqual(expect.objectContaining({ id: "0123456789abcdef01234570", name: "Real User", email: "real@example.com" }));
  expect(created.visitor.id).not.toBe("victim");
  expect(created.visitor.userId).toBeUndefined();
  expect(created.visitor.role).toBeUndefined();
  expect(created.context).not.toEqual(expect.objectContaining({ page: "evil" }));
  expect(created.context.metadata?.injected).not.toBe(true);
});

// Malformed unrelated request fields are rejected.
it("malformed message, agentId, visitor, context, or sessionId are rejected safely", async () => {
  const badBodies = [
    { message: "", agentId: "0123456789abcdef01234567" },
    { message: 123, agentId: "0123456789abcdef01234567" },
    { message: "hello", agentId: "" },
    { message: "hello", agentId: 123 },
    { message: "hello", agentId: "not-an-objectid" },
    { message: "hello", agentId: "0123456789abcdef01234567", visitor: "not-object" },
    { message: "hello", agentId: "0123456789abcdef01234567", context: "not-object" },
    { message: "hello", agentId: "0123456789abcdef01234567", context: { page: "x".repeat(501) } },
  ];

  for (const body of badBodies) {
    jest.clearAllMocks();
    authenticated();
    (Agent.findById as jest.Mock).mockResolvedValue(agent());
    (AgentConversation.findOne as jest.Mock).mockResolvedValue(null);
    const res = await masterChatPOST(req(body));
    expect(res.status).toBe(400);
    expect(AgentConversation.create).not.toHaveBeenCalled();
    expect(executeAIRequest).not.toHaveBeenCalled();
  }
});

it("malformed JSON is rejected safely", async () => {
  const badReq = { headers: { get: () => null }, json: async () => { throw new Error("bad json"); } } as never;
  const res = await masterChatPOST(badReq);
  expect(res.status).toBe(400);
});

// 10. Existing intended public inquiry/lead-generation paths remain functional.
it("existing intended public inquiry/lead-generation paths remain functional", () => {
  expect([...PUBLIC_ASSISTANT_TOOLS].sort()).toEqual(
    ["get_service_info", "get_company_info", "create_inquiry", "create_lead", "create_project_request"].sort()
  );
});
