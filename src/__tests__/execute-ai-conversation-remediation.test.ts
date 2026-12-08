/** executeAIRequest conversation persistence + failure remediation. */
const mockChat = jest.fn();
const mockAppendConversationMessages = jest.fn();
const mockLoadOwnedConversation = jest.fn();

jest.mock("@/lib/mongodb", () => ({ __esModule: true, default: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/models/agent-conversation", () => ({
  __esModule: true,
  default: { countDocuments: jest.fn().mockResolvedValue(0), create: jest.fn() },
}));
jest.mock("@/models/agent-execution", () => ({ __esModule: true, default: { create: jest.fn().mockResolvedValue({ _id: "execution-1" }) } }));
jest.mock("@/models/agent", () => ({ __esModule: true, default: { findByIdAndUpdate: jest.fn().mockResolvedValue({}) } }));
jest.mock("@/lib/ai-provider-adapter", () => ({
  detectProvider: jest.fn().mockReturnValue("openai"),
  validateProviderConfig: jest.fn().mockReturnValue({ valid: true }),
  getProviderAdapter: jest.fn().mockReturnValue({ chat: mockChat }),
}));
jest.mock("@/lib/conversation-ownership", () => ({
  appendConversationMessages: (...args: unknown[]) => mockAppendConversationMessages(...args),
  loadOwnedConversation: (...args: unknown[]) => mockLoadOwnedConversation(...args),
}));

import mongoose from "mongoose";
import Agent from "@/models/agent";
import AgentExecution from "@/models/agent-execution";
import { executeAIRequest, type ExecutionInput } from "@/lib/ai-execution-engine";

const agentId = new mongoose.Types.ObjectId();
const conversationId = new mongoose.Types.ObjectId().toString();
const userId = new mongoose.Types.ObjectId().toString();
type AgentMock = { findById: jest.Mock; findByIdAndUpdate: jest.Mock };
const agentModel = Agent as unknown as AgentMock;
const executionModel = AgentExecution as unknown as { create: jest.Mock };

function agentDoc() {
  const doc = {
    _id: agentId,
    name: "Test Agent",
    slug: "test-agent",
    description: "",
    role: "custom",
    division: "",
    avatar: "",
    status: "active",
    systemPrompt: "help",
    instructions: [],
    aiModel: "gpt-4o",
    temperature: 0.7,
    maxTokens: 100,
  };
  return { ...doc, lean: jest.fn().mockResolvedValue(doc) };
}

function providerResult(content = "assistant") {
  return {
    provider: "openai" as const,
    model: "gpt-4o",
    content,
    toolCalls: [],
    usage: { prompt: 1, completion: 1, total: 2 },
    finishReason: "stop",
  };
}

function input(overrides: Partial<ExecutionInput> = {}): ExecutionInput {
  return {
    message: "current question",
    context: { userId, userRole: "customer", channel: "chat", conversationId },
    conversationHistory: [
      { role: "user", content: "earlier question" },
      { role: "assistant", content: "earlier answer" },
    ],
    agentId: agentId.toString(),
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  const doc = agentDoc();
  agentModel.findById = jest.fn().mockReturnValue(doc);
  agentModel.findByIdAndUpdate = jest.fn().mockResolvedValue({});
  executionModel.create = jest.fn().mockResolvedValue({ _id: "execution-1" });
  mockChat.mockResolvedValue(providerResult());
  mockAppendConversationMessages.mockResolvedValue({ messageCount: 4 });
  mockLoadOwnedConversation.mockResolvedValue({ ok: true, conversation: { _id: conversationId } });
});

it("appends one user + one assistant; LLM receives current message exactly once; no stale pre-append", async () => {
  const result = await executeAIRequest(input());
  expect(result.success).toBe(true);
  expect(mockAppendConversationMessages).toHaveBeenCalledTimes(1);

  const [id, identity, messages] = mockAppendConversationMessages.mock.calls[0];
  expect(id).toBe(conversationId);
  expect(identity).toEqual(expect.objectContaining({ userId, role: "customer" }));
  expect(messages).toEqual([
    expect.objectContaining({ role: "user", content: "current question" }),
    expect.objectContaining({ role: "assistant", content: "assistant" }),
  ]);

  expect(mockChat).toHaveBeenCalledTimes(1);
  const chatMessages = mockChat.mock.calls[0][0].messages as { role: string; content: string }[];
  expect(chatMessages.filter((m) => m.role === "user" && m.content === "current question")).toHaveLength(1);
  expect(chatMessages.filter((m) => m.content === "current question")).toHaveLength(1);
});

it("provider failure returns `success=false`; no conversation append", async () => {
  mockChat.mockRejectedValue(new Error("provider secret"));
  const result = await executeAIRequest(input());
  expect(result.success).toBe(false);
  expect(mockAppendConversationMessages).not.toHaveBeenCalled();
  expect(JSON.stringify(result)).not.toContain("provider secret");
});

it("failed conditional update returns `success=false` + no assistant append claimed", async () => {
  mockAppendConversationMessages.mockResolvedValue(null);
  const result = await executeAIRequest(input());
  expect(result.success).toBe(false);
  expect(result.errors).toContain("conversation_append_failed");
  expect(result.response).not.toBe("assistant");
});

it("conversation append throw returns `success=false`", async () => {
  mockAppendConversationMessages.mockRejectedValue(new Error("DB secret"));
  const result = await executeAIRequest(input());
  expect(result.success).toBe(false);
  expect(JSON.stringify(result)).not.toContain("DB secret");
});

it("failed `AgentExecution` creation adds no conversation append + `success=false`", async () => {
  executionModel.create.mockRejectedValue(new Error("execution secret"));
  const result = await executeAIRequest(input());
  expect(result.success).toBe(false);
  expect(mockAppendConversationMessages).not.toHaveBeenCalled();
});

it("failed agent stats update adds no conversation append + `success=false`", async () => {
  agentModel.findByIdAndUpdate.mockRejectedValue(new Error("stats secret"));
  const result = await executeAIRequest(input());
  expect(result.success).toBe(false);
  expect(mockAppendConversationMessages).not.toHaveBeenCalled();
});

it("foreign / malformed / invalid conversation id rejected; no append + no replacement", async () => {
  mockLoadOwnedConversation.mockResolvedValue({ ok: false, reason: "forbidden" });
  const result = await executeAIRequest(input());
  expect(result.success).toBe(false);
  expect(result.errors).toContain("conversation_forbidden");
  expect(mockAppendConversationMessages).not.toHaveBeenCalled();
});

it("explicitly supplied invalid conversation ids reject before provider; no replacement", async () => {
  for (const invalidId of ["", " ", null, 123, "bad", "0123456789abcdef0123456x"]) {
    mockChat.mockClear();
    mockAppendConversationMessages.mockClear();
    const testInput = input();
    testInput.context.conversationId = invalidId as string;
    const result = await executeAIRequest(testInput);
    expect(result.success).toBe(false);
    expect(result.errors[0]).toMatch(/^conversation_/);
    expect(mockChat).not.toHaveBeenCalled();
    expect(mockAppendConversationMessages).not.toHaveBeenCalled();
  }
});

it("invalid conversation id rejected safely", async () => {
  mockLoadOwnedConversation.mockResolvedValue({ ok: false, reason: "malformed" });
  const result = await executeAIRequest(input({ context: { userId, userRole: "customer", channel: "chat", conversationId: "bad" } }));
  expect(result.success).toBe(false);
  expect(result.errors).toContain("conversation_malformed");
  expect(mockAppendConversationMessages).not.toHaveBeenCalled();
});
