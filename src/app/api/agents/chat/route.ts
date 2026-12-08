import { NextRequest, NextResponse } from "next/server";
import Agent from "@/models/agent";
import AgentConversation from "@/models/agent-conversation";
import AgentExecution from "@/models/agent-execution";
import connectToDatabase from "@/lib/mongodb";
import { executeAIRequest } from "@/lib/ai-execution-engine";
import { captureMemoriesFromMessage } from "@/lib/agent-memory";
import { findMatchingSkills, trackSkillUsage } from "@/lib/agent-skills";
import { getAuthUser } from "@/lib/auth";
import { canAccessConversation, conversationOwnershipQuery, isValidConversationSessionId, withConversationSessionLock, type ConversationIdentity } from "@/lib/conversation-ownership";

export async function POST(request: NextRequest) {
  try {
    // ── Server-side authentication ────────────────────────────────────
    // Identity, role and permissions come ONLY from the verified session.
    // Client-supplied `visitor.role`, `visitor.userId`, `visitor.id`,
    // `context.userRole`, etc. are NEVER trusted for authorization.
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await connectToDatabase();
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const { message, agentId, sessionId, visitor, context } = body as {
      message?: unknown;
      agentId?: unknown;
      sessionId?: unknown;
      visitor?: { name?: unknown; email?: unknown };
      context?: { page?: unknown };
    };

    if (typeof message !== "string" || message.trim().length === 0 || typeof agentId !== "string" || agentId.trim().length === 0) {
      return NextResponse.json({ error: "Message and agentId are required" }, { status: 400 });
    }
    if (sessionId !== undefined && (typeof sessionId !== "string" || !isValidConversationSessionId(sessionId))) {
      return NextResponse.json({ error: "Invalid sessionId" }, { status: 400 });
    }

    let agent;
    try { agent = await Agent.findById(agentId); } catch { return NextResponse.json({ error: "Invalid agentId" }, { status: 400 }); }
    if (!agent || agent.status !== "active") {
      return NextResponse.json({ error: "Agent not available" }, { status: 404 });
    }

    const chatSessionId = typeof sessionId === "string" && sessionId.trim()
      ? sessionId.trim()
      : `chat-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    // server-resolved identity for ownership + tool authorization
    const convIdentity: ConversationIdentity = { userId: user.userId, role: user.role, allowStaff: false };
    // `visitor` may only carry display context; identity/authz fields are stripped
    const safeVisitor = {
      id: user.userId,
      name: typeof visitor?.name === "string" ? visitor.name : undefined,
      email: typeof visitor?.email === "string" ? visitor.email : (user.email || ""),
    };

    const conversation = await withConversationSessionLock(
      agent._id.toString(),
      chatSessionId,
      async () => {
        const existing = await AgentConversation.findOne({ agent: agent._id, sessionId: chatSessionId });
        if (existing) {
          // Conversation ownership + inactive checks across every status.
          if (!canAccessConversation(existing, convIdentity)) return null;
          // Inactive session identifiers are not silently replaced.
          if (existing.status !== "active") return null;
          return existing;
        }
        return AgentConversation.create({
          agent: agent._id,
          sessionId: chatSessionId,
          channel: "website",
          visitor: safeVisitor,
          requestedBy: user.userId,
          context: (context && typeof context === "object" ? context : {}) as Record<string, unknown>,
          startedAt: new Date(),
          messageCount: 0,
          tokenUsage: { prompt: 0, completion: 0, total: 0 },
          cost: 0,
        });
      }
    );
    if (!conversation) return NextResponse.json({ error: "Conversation not found or you do not have access to it" }, { status: 403 });

    if (conversation.messageCount >= (agent.guardrails?.maxConversationLength || 100)) {
      return NextResponse.json({
        response: agent.guardrails?.fallbackMessage || "I've reached the maximum conversation length. Please start a new session or contact support.",
        conversationId: conversation._id,
        sessionId: chatSessionId,
      });
    }

    // Shared `executeAIRequest` owns atomic `$push` + `$inc`.
    captureMemoriesFromMessage(
      agent._id.toString(),
      message,
      conversation._id.toString(),
      chatSessionId
    ).catch(() => {});

    const conversationHistory = conversation.messages.slice(-19).map(
      (m: { role: string; content: string }) => ({ role: m.role as "user" | "assistant", content: m.content })
    );

    const matchedSkills = await findMatchingSkills(agent._id.toString(), message);
    for (const skill of matchedSkills) {
      await trackSkillUsage(skill.skillId, true);
    }

    const startTime = Date.now();

    const result = await executeAIRequest({
      message,
      context: {
        userId: user.userId,
        userRole: user.role,
        permissions: user.permissions ?? [],
        visitorId: user.userId,
        visitorName: safeVisitor.name || "Visitor",
        visitorEmail: safeVisitor.email || "",
        channel: "website",
        conversationId: conversation._id.toString(),
        page: typeof context?.page === "string" ? context.page : "",
      },
      conversationHistory,
      agentId,
    });

    if (!result.success) {
      const conversationFailure = result.errors.some((e) => e.startsWith("conversation_") || e.startsWith("conversation"));
      return NextResponse.json(
        { error: conversationFailure ? "Conversation not found or you do not have access to it" : "AI execution failed" },
        { status: conversationFailure ? 403 : 500 }
      );
    }

    const responseText = result.response;
    const duration = Date.now() - startTime;

    // `executeAIRequest` has already atomically appended user + assistant.
    const appendedConversation = await AgentConversation.findOne(
      conversationOwnershipQuery(conversation._id, convIdentity)
    );
    await AgentExecution.create({
      agent: agent._id,
      conversation: conversation._id,
      type: "chat",
      status: "completed",
      input: { message },
      output: { response: responseText },
      tokens: result.tokenUsage || { prompt: 0, completion: 0, total: 0 },
      cost: result.cost || 0,
      duration,
      retryCount: 0,
      maxRetries: 3,
      startedAt: new Date(Date.now() - duration),
      completedAt: new Date(),
    });

    agent.stats.totalConversations = (agent.stats.totalConversations || 0) + (conversation.messageCount === 1 ? 1 : 0);
    agent.stats.totalMessages = (agent.stats.totalMessages || 0) + 1;
    agent.stats.lastActive = new Date();
    await agent.save();

    return NextResponse.json({
      response: responseText,
      conversationId: conversation._id,
      sessionId: chatSessionId,
      messageCount: appendedConversation?.messageCount ?? conversation.messageCount,
    });
  } catch {
    return NextResponse.json({ error: "Chat failed" }, { status: 500 });
  }
}
