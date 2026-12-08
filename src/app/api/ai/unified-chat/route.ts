import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/security";
import { processRequest } from "@/lib/unified-request-processor";
import Project from "@/models/project";
import Client from "@/models/client";
import connectToDatabase from "@/lib/mongodb";

/**
 * Rate limiting (see @/lib/security): keyed per authenticated user or per
 * anonymous IP so public traffic cannot exhaust a staff member's quota. The
 * store is process-local — per-instance protection only on Vercel. This
 * pipeline runs LLM classification/response generation (and can create
 * projects downstream), so anonymous traffic gets a stricter cap than staff.
 */
const RATE_LIMITS = {
  ANONYMOUS: { max: 15, windowMs: 60_000 },
  AUTHENTICATED: { max: 30, windowMs: 60_000 },
} as const;

function rateLimitedResponse(resetAt: number) {
  const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
  return NextResponse.json(
    { error: "Too many requests. Please try again later.", retryAfterSeconds },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } }
  );
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();

    // Enforced BEFORE body parsing, LLM classification, tool execution, and
    // any downstream writes (client/project creation).
    const ip = getClientIp(request);
    const limit = user ? RATE_LIMITS.AUTHENTICATED : RATE_LIMITS.ANONYMOUS;
    const rl = checkRateLimit(`ai-unified:${user?.userId || ip}`, limit.max, limit.windowMs);
    if (!rl.allowed) {
      return rateLimitedResponse(rl.resetAt);
    }

    const body = await request.json();
    const { message, conversationId, channel, page } = body;

    if (!message || typeof message !== "string" || message.trim().length === 0) {
      return NextResponse.json({ error: "Message is required" }, { status: 400 });
    }

    const result = await processRequest({
      message: message.trim(),
      context: {
        // identity + permissions resolved server-side only
        userId: user?.userId,
        userRole: user?.role,
        permissions: user?.permissions ?? [],
        visitorId: user?.userId || `visitor-${Date.now()}`,
        visitorName: user?.email?.split("@")[0] || "Visitor",
        visitorEmail: user?.email || "",
        channel: (channel as "chat" | "voice" | "website" | "dashboard") || "chat",
        conversationId,
        page,
      },
    });

    let projectCreated = false;
    let projectId = null;

    const projectMarker = "_project_create:";
    if (result.response.includes(projectMarker)) {
      const parts = result.response.split(projectMarker);
      result.response = parts[0].trim();
      try {
        const projectData = JSON.parse(parts[1]);
        await connectToDatabase();

        let client = null;
        if (user?.userId) {
          client = await Client.findOne({ userId: user.userId });
        }
        if (!client && user?.email) {
          client = await Client.findOne({ email: user.email });
        }

        if (!client && user?.email) {
          client = await Client.create({
            name: user.email.split("@")[0],
            email: user.email,
            type: "individual",
            status: "active",
            source: "chat",
            tags: ["ai-created", "chat"],
          });
        }

        if (client) {
          const slug = `${projectData.projectType.toLowerCase().replace(/\s+/g, "-")}-${Date.now()}`;
          const project = await Project.create({
            name: `${projectData.projectType} - ${client.name}`,
            slug,
            title: `${projectData.projectType} Project`,
            description: projectData.objective,
            client: {
              name: client.name,
              email: client.email,
              phone: client.phone || "",
              company: client.company || "",
            },
            status: "planning",
            priority: "medium",
            budget: 0,
            progress: 0,
            milestones: [
              { name: "Discovery & Planning", status: "in-progress" },
              { name: "Design", status: "pending" },
              { name: "Development", status: "pending" },
              { name: "Testing", status: "pending" },
              { name: "Launch", status: "pending" },
            ],
            requirements: {
              projectType: projectData.projectType,
              objective: projectData.objective,
              features: projectData.features,
              budget: projectData.budget,
              timeline: projectData.timeline,
              targetAudience: projectData.targetAudience,
            },
            tags: ["ai-created", "chat", projectData.projectType],
            notes: "Created via AI chat requirement gathering.",
          });

          client.totalProjects = (client.totalProjects || 0) + 1;
          client.lastContact = new Date();
          await client.save();

          projectCreated = true;
          projectId = project._id.toString();

          result.response = `Your project has been created! You can track its progress in your dashboard.\n\n**Project:** ${project.name}\n**Status:** Planning\n\nOur team will review the requirements and get started soon.`;
        }
      } catch { /* project creation failed, continue without it */ }
    }

    return NextResponse.json({
      success: result.success,
      response: result.response,
      classified: result.classified,
      capability: result.capability ? {
        id: result.capability.id,
        name: result.capability.name,
        category: result.capability.category,
      } : null,
      agent: result.agent ? {
        name: result.agent.name,
        role: result.agent.role,
        avatar: result.agent.avatar,
      } : null,
      conversationId: result.conversationId,
      projectCreated,
      projectId,
      requiresConfirmation: result.requiresConfirmation,
    });
  } catch {
    return NextResponse.json({ error: "Chat failed" }, { status: 500 });
  }
}
