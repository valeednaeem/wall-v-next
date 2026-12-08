import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
import Agent from "@/models/agent";
import AgentConversation from "@/models/agent-conversation";
import AgentExecution from "@/models/agent-execution";
import connectToDatabase from "@/lib/mongodb";
import { invalidateAgentConfig } from "@/lib/agent-registry";
import { applyConversationScope, getDataScope } from "@/lib/data-isolation";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user.permissions || [], PERMISSIONS.AGENTS_VIEW)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    await connectToDatabase();
    const { id } = await params;

    const agent = await Agent.findById(id)
      .populate("skills")
      .populate("tools")
      .populate("hooks")
      .populate("createdBy", "name email");

    if (!agent) return NextResponse.json({ error: "Agent not found" }, { status: 404 });

    const scope = getDataScope(user);
    const conversationScope = applyConversationScope({ agent: agent._id }, scope);
    const conversations = await AgentConversation.countDocuments(conversationScope);
    const executions = await AgentExecution.countDocuments({ agent: agent._id });
    const recentConversations = await AgentConversation.find(conversationScope)
      .sort({ createdAt: -1 })
      .limit(10)
      .select("sessionId channel status outcome sentiment startedAt messageCount");

    return NextResponse.json({
      agent,
      stats: {
        totalConversations: conversations,
        totalExecutions: executions,
        recentConversations,
      },
    });
  } catch {
    return NextResponse.json({ error: "Failed to fetch agent" }, { status: 500 });
  }
}

export async function PUT(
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
    const body = await request.json();

    const agent = await Agent.findById(id);
    if (!agent) return NextResponse.json({ error: "Agent not found" }, { status: 404 });

    const allowedUpdates = [
      "name", "description", "type", "role", "status", "avatar", "personality",
      "systemPrompt", "instructions", "model", "temperature", "maxTokens",
      "skills", "tools", "hooks", "memory", "guardrails", "channels",
      "integrations", "isClientFacing", "isMasterAgent", "masterConfig",
    ];

    for (const key of allowedUpdates) {
      if (body[key] !== undefined) {
        (agent as Record<string, unknown>)[key] = body[key];
      }
    }

    await agent.save();

    // Invalidate registry cache so runtime sees updated config
    invalidateAgentConfig(id);

    return NextResponse.json({ agent });
  } catch {
    return NextResponse.json({ error: "Failed to update agent" }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user.permissions || [], PERMISSIONS.AGENTS_DELETE)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    await connectToDatabase();
    const { id } = await params;

    const agent = await Agent.findById(id);
    if (!agent) return NextResponse.json({ error: "Agent not found" }, { status: 404 });

    if (agent.isMasterAgent) {
      return NextResponse.json({ error: "Cannot delete the master agent" }, { status: 400 });
    }

    await Agent.findByIdAndDelete(id);

    return NextResponse.json({ message: "Agent deleted" });
  } catch {
    return NextResponse.json({ error: "Failed to delete agent" }, { status: 500 });
  }
}
