import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import User from "@/models/user";
import Product from "@/models/product";
import BlogPost from "@/models/blog-post";
import Inquiry from "@/models/inquiry";
import Project from "@/models/project";
import Client from "@/models/client";
import Lead from "@/models/lead";
import Order from "@/models/order";
import Agent from "@/models/agent";
import AgentConversation from "@/models/agent-conversation";
import ProjectRequest from "@/models/project-request";
import { getAuthUser } from "@/lib/auth";
import { requirePermission } from "@/lib/api-middleware";
import { applyConversationScope, getDataScope } from "@/lib/data-isolation";

export async function GET() {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json(
        { success: false, error: "UNAUTHORIZED", message: "Authentication required." },
        { status: 401 }
      );
    }

    await connectToDatabase();

    // Customer role: return their own data only
    if (user.role === "customer") {
      // Find client records linked to this user
      const linkedClients = await Client.find({
        $or: [
          { email: user.email?.toLowerCase() || "" },
          { user: user.userId },
        ],
      }).lean();
      const clientIds = linkedClients.map((c: any) => c._id);

      // Match projects by: embedded client email, clientRef, or client ObjectId
      const clientFilter: any = {
        $or: [
          { "client.email": user.email?.toLowerCase() || "" },
          ...(clientIds.length > 0 ? [{ clientRef: { $in: clientIds } }] : []),
        ],
      };

      const [myProjects, myActiveProjects, myCompletedProjects] = await Promise.all([
        Project.countDocuments(clientFilter),
        Project.countDocuments({ ...clientFilter, status: { $in: ["in-progress", "review", "testing", "new", "planning"] } }),
        Project.countDocuments({ ...clientFilter, status: "completed" }),
      ]);

      const recentProjects = await Project.find(clientFilter)
        .sort({ createdAt: -1 })
        .limit(5)
        .select("name status projectType progress budget currency createdAt description")
        .lean();

      // Customer inquiries (from chat or contact form)
      const inquiryFilter = {
        $or: [
          { email: user.email?.toLowerCase() || "" },
        ],
      };
      const [myInquiries, recentInquiries] = await Promise.all([
        Inquiry.countDocuments(inquiryFilter),
        Inquiry.find(inquiryFilter)
          .sort({ createdAt: -1 })
          .limit(5)
          .select("subject name status priority source createdAt type tags")
          .lean(),
      ]);

      return NextResponse.json({
        success: true,
        data: {
          totalProjects: myProjects,
          activeProjects: myActiveProjects,
          completedProjects: myCompletedProjects,
          recentProjects,
          totalInquiries: myInquiries,
          recentInquiries,
          role: "customer",
        },
      });
    }

    // Admin/manager/staff: require analytics:view permission
    const permissionError = await requirePermission(user, "analytics:view");
    if (permissionError) {
      return permissionError;
    }

    const [
      totalUsers,
      totalProducts,
      totalPosts,
      totalInquiries,
      recentInquiries,
      totalProjects,
      activeProjects,
      completedProjects,
      totalClients,
      activeClients,
      totalLeads,
      qualifiedLeads,
      totalOrders,
      pendingOrders,
      totalRevenue,
      totalAgents,
      activeAgents,
      totalAgentConversations,
      totalProjectRequests,
      pendingProjectRequests,
      projectsByLifecycleStatus,
    ] =
      await Promise.all([
        User.countDocuments(),
        Product.countDocuments({ status: "published" }),
        BlogPost.countDocuments({ status: "published" }),
        Inquiry.countDocuments(),
        Inquiry.find().sort({ createdAt: -1 }).limit(5).select("name email subject status createdAt").lean(),
        Project.countDocuments(),
        Project.countDocuments({ status: { $in: ["in-progress", "review", "testing"] } }),
        Project.countDocuments({ status: "completed" }),
        Client.countDocuments(),
        Client.countDocuments({ status: "active" }),
        Lead.countDocuments(),
        Lead.countDocuments({ status: { $in: ["qualified", "proposal", "negotiation"] } }),
        Order.countDocuments(),
        Order.countDocuments({ status: "pending" }),
        Order.aggregate([
          { $match: { paymentStatus: "paid" } },
          { $group: { _id: null, total: { $sum: "$total" } } },
        ]).then((result) => result[0]?.total || 0),
        Agent.countDocuments(),
        Agent.countDocuments({ status: "active" }),
        AgentConversation.countDocuments(applyConversationScope({}, getDataScope(user))),
        ProjectRequest.countDocuments(),
        ProjectRequest.countDocuments({ status: { $in: ["collecting", "requirements-gathered"] } }),
        Project.aggregate([
          { $group: { _id: "$lifecycleStatus", count: { $sum: 1 } } },
        ]).then((results) => {
          const map: Record<string, number> = {};
          for (const r of results) {
            map[r._id || "other"] = r.count;
          }
          return map;
        }),
      ]);

    return NextResponse.json({
      success: true,
      data: {
        totalUsers,
        totalProducts,
        totalPosts,
        totalInquiries,
        recentInquiries,
        totalProjects,
        activeProjects,
        completedProjects,
        totalClients,
        activeClients,
        totalLeads,
        qualifiedLeads,
        totalOrders,
        pendingOrders,
        totalRevenue,
        totalAgents,
        activeAgents,
        totalAgentConversations,
        totalProjectRequests,
        pendingProjectRequests,
        projectsByLifecycleStatus,
      },
    });
  } catch (error) {
    console.error("Dashboard stats error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
