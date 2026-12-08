import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import Agent from "@/models/agent";
import AgentConversation from "@/models/agent-conversation";
import AgentExecution from "@/models/agent-execution";
import AgentMemory from "@/models/agent-memory";
import connectToDatabase from "@/lib/mongodb";
import { runAgentWithTools } from "@/lib/agent-tools";
import { appendConversationMessages, canAccessConversation, isValidConversationSessionId, withConversationSessionLock } from "@/lib/conversation-ownership";
import { findMatchingSkills, buildSkillContext, trackSkillUsage } from "@/lib/agent-skills";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user.permissions || [], PERMISSIONS.AGENTS_EDIT)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    await connectToDatabase();
    const { id } = await params;
    const body: unknown = await request.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const { message, sessionId } = body as { message?: unknown; sessionId?: unknown };

    if (typeof message !== "string" || message.trim().length === 0) {
      return NextResponse.json({ error: "Message is required" }, { status: 400 });
    }
    if (sessionId !== undefined && (typeof sessionId !== "string" || !isValidConversationSessionId(sessionId))) {
      return NextResponse.json({ error: "Invalid sessionId" }, { status: 400 });
    }

    const agent = await Agent.findById(id);
    if (!agent) return NextResponse.json({ error: "Agent not found" }, { status: 404 });

    const testSessionId = typeof sessionId === "string" && sessionId.trim()
      ? sessionId.trim()
      : `test-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    // Create or get conversation; check all statuses + serialize per process.
    const conversationIdentity = { userId: user.userId, role: user.role, visitorId: user.userId, allowStaff: true };
    const conversation = await withConversationSessionLock(
      agent._id.toString(),
      testSessionId,
      async () => {
        const existing = await AgentConversation.findOne({ agent: agent._id, sessionId: testSessionId });
        if (existing) {
          // conversation ownership + inactive checks; never replace.
          if (!canAccessConversation(existing, conversationIdentity)) return null;
          return existing.status === "active" ? existing : null;
        }
        return AgentConversation.create({
          agent: agent._id,
          sessionId: testSessionId,
          channel: "dashboard",
          context: { language: "en" },
          visitor: { id: user.userId, name: user.email },
          requestedBy: user.userId,
          startedAt: new Date(),
          messageCount: 0,
          tokenUsage: { prompt: 0, completion: 0, total: 0 },
          cost: 0,
        });
      }
    );
    if (!conversation) return NextResponse.json({ error: "Conversation not found or you do not have access to it" }, { status: 403 });

    // Shared atomic append; current message + assistant are persisted once.

    // Create execution
    const execution = await AgentExecution.create({
      agent: agent._id,
      conversation: conversation._id,
      type: "chat",
      status: "running",
      input: { message },
      tokens: { prompt: 0, completion: 0, total: 0 },
      cost: 0,
      duration: 0,
      retryCount: 0,
      maxRetries: 3,
      startedAt: new Date(),
    });

    // Build context for AI response
    const conversationHistory = conversation.messages.slice(-19).map(
      (m: { role: string; content: string }) => ({ role: m.role, content: m.content })
    );

    // Get relevant memories
    const memories = await AgentMemory.find({
      agent: agent._id,
      type: { $in: ["long-term", "semantic"] },
    })
      .sort({ relevance: -1, accessCount: -1 })
      .limit(10);

    const memoryContext = memories.map((m) => `${m.category}: ${m.key} = ${JSON.stringify(m.value)}`).join("\n");

    // Find matching skills for this message
    const matchedSkills = await findMatchingSkills(agent._id.toString(), message);
    const skillContext = buildSkillContext(matchedSkills);

    // Track skill usage
    for (const skill of matchedSkills) {
      await trackSkillUsage(skill.skillId, true);
    }

    // User context for the system prompt
    const userContext = conversation.visitor?.id
      ? `\n\n## Current User Context\n- User ID: ${conversation.visitor.id}\n- Email: ${conversation.visitor.name || "unknown"}\nYou are speaking with a logged-in admin user.`
      : "";

    // Build system prompt — tool instructions FIRST for maximum priority
    const fullSystemPrompt = `## CRITICAL: You MUST use your tools
You have database tools available. When the user asks about ANY of these topics, you MUST call the appropriate tool BEFORE responding:
- Projects → call get_projects or get_project
- Clients → call get_clients or get_client
- Leads → call get_leads
- Invoices/Payments → call get_invoices
- Quotes → call get_quotes
- Company info/pricing → call get_company_info
- Project requests → call get_project_requests

NEVER say "I don't have access" or "I can't see". You DO have access. USE YOUR TOOLS.
If a tool returns empty results, say "No records found" — never claim you lack access.

${agent.systemPrompt}

${skillContext}

${userContext}

${memoryContext ? `Relevant memories:\n${memoryContext}` : ""}`;

    const startTime = Date.now();

    // Run agent with tool-calling loop
    const { response: responseText, toolCalls } = await runAgentWithTools({
      systemPrompt: fullSystemPrompt,
      messages: [...conversationHistory, { role: "user", content: message }],
      model: agent.aiModel || "gpt-4o",
      temperature: agent.temperature || 0.7,
      maxTokens: agent.maxTokens || 2048,
      // server-resolved identity for tool authorization
      userRole: user.role,
      userId: user.userId,
      permissions: user.permissions ?? [],
    });

    const duration = Date.now() - startTime;

    const appended = await appendConversationMessages(
      conversation._id,
      { userId: user.userId, role: user.role, visitorId: user.userId, allowStaff: true },
      [
        { role: "user", content: message, timestamp: new Date() },
        { role: "assistant", content: responseText, timestamp: new Date() },
      ]
    );
    if (!appended) return NextResponse.json({ error: "Conversation not found or you do not have access to it" }, { status: 403 });

    // Update execution
    execution.status = "completed";
    execution.output = { response: responseText, toolCalls };
    execution.duration = duration;
    execution.completedAt = new Date();
    await execution.save();

    // Update agent stats
    agent.stats.totalConversations = (agent.stats.totalConversations || 0) + 1;
    agent.stats.totalMessages = (agent.stats.totalMessages || 0) + 2;
    agent.stats.lastActive = new Date();
    await agent.save();

    return NextResponse.json({
      response: responseText,
      conversation: {
        id: conversation._id,
        sessionId: testSessionId,
        messageCount: appended.messageCount,
      },
      execution: {
        id: execution._id,
        duration,
        tokens: execution.tokens,
      },
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
    });
  } catch {
    return NextResponse.json({ error: "Failed to test agent" }, { status: 500 });
  }
}
