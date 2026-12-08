/** Conversation security remediation regressions. */
jest.mock("@/lib/mongodb", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(undefined),
  connectToDatabase: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/models/agent-conversation", () => ({
  __esModule: true,
  default: { findOneAndUpdate: jest.fn(), updateOne: jest.fn() },
}));

import mongoose from "mongoose";
import AgentConversation from "@/models/agent-conversation";
import { applyConversationScope, applyUserScope, getDataScope } from "@/lib/data-isolation";
import { appendConversationMessages, canAccessConversation, conversationOwnershipQuery, ConversationOwnershipError } from "@/lib/conversation-ownership";
import { saveSatisfaction } from "@/lib/agent-conversation-enhancements";

const oid = "0123456789abcdef01234567";

beforeEach(() => jest.clearAllMocks());

// 1. Ownerless records are not visible + applyUserScope restrictions.
describe("applyUserScope ownership", () => {
  it("scopes ordinary users to explicitly owned records; ownerless/missing records don't match", () => {
    const query = applyUserScope({ status: "active" }, { userId: oid, includeAll: false }, "requestedBy");
    const serialized = JSON.stringify(query);
    expect(query.requestedBy).toBeDefined();
    expect(serialized).not.toContain('"$exists":false');
    expect(serialized).not.toContain('"requestedBy":null');
    expect(serialized).not.toContain('"$or"'); // no ownerless branches
  });

  it("anonymous + invalid user ids match nothing; no ownerless fallback", () => {
    expect(applyUserScope({}, { includeAll: false }, "requestedBy")).toEqual({ requestedBy: { $in: [] } });
    expect(applyUserScope({}, { userId: "not-objectid", includeAll: false }, "requestedBy")).toEqual({ requestedBy: { $in: [] } });
  });

  it("preserves existing `$or` filters while ANDing ownership", () => {
    const query = applyUserScope({ $or: [{ name: "x" }, { name: "y" }] }, { userId: oid, includeAll: false });
    expect(query.$and).toEqual(expect.arrayContaining([{ $or: [{ name: "x" }, { name: "y" }] }, { requestedBy: expect.any(mongoose.Types.ObjectId) }]));
    expect(query.$or).toBeUndefined();
  });

  it("conversation `includeAll` exposes only explicitly owned records; ownerless legacy excluded", () => {
    const query = applyConversationScope({ agent: oid }, { includeAll: true });
    expect(query.requestedBy).toEqual({ $exists: true, $ne: null, $type: "objectId" });
    const serialized = JSON.stringify(query);
    expect(serialized).not.toContain("requestedBy\":null");
    expect(serialized).not.toContain("$in");
  });

  // 4/5. Admin explicit; project-manager no automatic global.
  it("project-manager does not receive automatic global access", () => {
    expect(getDataScope({ userId: oid, role: "project-manager", permissions: ["*"] }).includeAll).toBe(true); // explicit wildcard
    expect(getDataScope({ userId: oid, role: "project-manager", permissions: [] }).includeAll).toBe(false);
    expect(getDataScope({ userId: oid, role: "project-manager", permissions: ["agents:view"] }).includeAll).toBe(false);
    expect(getDataScope({ userId: oid, role: "manager", permissions: [] }).includeAll).toBe(false);
    expect(getDataScope({ userId: oid, role: "admin", permissions: [] }).includeAll).toBe(true);
    expect(getDataScope({ userId: oid, role: "super-admin", permissions: [] }).includeAll).toBe(true);
  });
});

it("conversation ownership rejects malformed matching ids; admin can read foreign only, not ownerless", () => {
  expect(canAccessConversation({ requestedBy: "bad" as never }, { userId: "bad" })).toBe(false);
  expect(canAccessConversation({ requestedBy: null }, { userId: oid })).toBe(false);
  expect(canAccessConversation({ requestedBy: null }, { userId: oid, role: "admin", allowStaff: true })).toBe(false);
  expect(canAccessConversation({ requestedBy: "0123456789abcdef01234568" as never }, { userId: oid, role: "admin", allowStaff: true })).toBe(true);
  expect(canAccessConversation({ requestedBy: oid as never }, { userId: oid })).toBe(true); // `_id` checked separately by `loadOwnedConversation`.
});

// Atomic shared writer.
describe("appendConversationMessages", () => {
  it("ownership-conditioned `$push` + `$inc`, not read-modify-save", async () => {
    (AgentConversation.findOneAndUpdate as jest.Mock).mockResolvedValue({ messageCount: 3 });
    const result = await appendConversationMessages(
      oid,
      { userId: oid, role: "customer" },
      [
        { role: "user", content: "a", timestamp: new Date() },
        { role: "assistant", content: "b", timestamp: new Date() },
      ],
      { outcome: "resolved" }
    );
    expect(result?.messageCount).toBe(3);
    const [query, update, options] = (AgentConversation.findOneAndUpdate as jest.Mock).mock.calls[0];
    expect(query._id).toBe(oid);
    expect(query.requestedBy).toBeDefined();
    expect(query.status).toBe("active");
    expect(JSON.stringify(query)).toContain(oid);
    expect(update.$push.messages.$each).toHaveLength(2);
    expect(update.$inc).toEqual({ messageCount: 2 });
    expect(update.$set).toEqual({ outcome: "resolved" });
    expect(options.new).toBe(true);
    expect(update.$setOnInsert).toBeUndefined();
  });

  it("failed conditional updates return null; callers can't treat as success", async () => {
    (AgentConversation.findOneAndUpdate as jest.Mock).mockResolvedValue(null);
    const otherOwner = "0123456789abcdef01234568";
    await expect(appendConversationMessages(oid, { userId: otherOwner }, [{ role: "user", content: "x", timestamp: new Date() }])).resolves.toBeNull();
    // ownership in query + atomic match failure is not silently `save`.
    const query = (AgentConversation.findOneAndUpdate as jest.Mock).mock.calls[0][0];
    expect(JSON.stringify(query)).toContain(oid); // conversation id
    expect(JSON.stringify(query)).toContain(otherOwner); // ownership id
  });

  it("conversation id alone is insufficient + ownerless legacy isn't implicitly claimable", () => {
    const query = conversationOwnershipQuery(oid, { userId: oid, role: "customer" });
    const serialized = JSON.stringify(query);
    expect(serialized).toContain("requestedBy");
    expect(serialized).not.toContain("visitor.id");
    expect(serialized).not.toContain("requestedBy\":null");
    expect(serialized).not.toContain('"$exists":false');
    expect(serialized).not.toContain('"$or"');
    expect(serialized).toContain(oid); // conversation + ownership id
    expect(query._id).toBe(oid);
    expect(query.requestedBy).toBeDefined();
  });
});

// SaveSatisfaction.
describe("saveSatisfaction", () => {
  it("unauthorized callers rejected; DB update includes ownership predicate", async () => {
    (AgentConversation.updateOne as jest.Mock).mockResolvedValue({ acknowledged: true, matchedCount: 0, modifiedCount: 0 });
    await expect(saveSatisfaction(oid, 4, "good", { userId: oid, role: "customer" })).rejects.toBeInstanceOf(ConversationOwnershipError);
    const [query, update] = (AgentConversation.updateOne as jest.Mock).mock.calls[0];
    expect(query._id).toBe(oid);
    expect(JSON.stringify(query)).toContain(oid); // ownership
    expect(update.$set["satisfaction.score"]).toBe(4);
  });

  it("unauthenticated cannot update; invalid + foreign are rejected", async () => {
    await expect(saveSatisfaction(oid, 4, undefined, { userId: null, role: "customer" })).rejects.toBeInstanceOf(ConversationOwnershipError);
    await expect(saveSatisfaction("bad", 4, undefined, { userId: oid })).rejects.toBeInstanceOf(ConversationOwnershipError);
    expect(AgentConversation.updateOne).not.toHaveBeenCalled();
    (AgentConversation.updateOne as jest.Mock).mockResolvedValue({ acknowledged: true, matchedCount: 0 });
    await expect(saveSatisfaction(oid, 4, undefined, { userId: "other" })).rejects.toBeInstanceOf(ConversationOwnershipError);
  });

  it("requires `acknowledged=true` + `matchedCount=1`; rejects omitted + false results", async () => {
    for (const result of [
      {},
      { acknowledged: false, matchedCount: 1 },
      { acknowledged: true },
      { acknowledged: true, matchedCount: undefined },
      { acknowledged: true, matchedCount: 0 },
      { acknowledged: true, matchedCount: 1 }, // control handled separately
    ]) {
      (AgentConversation.updateOne as jest.Mock).mockResolvedValue(result);
      if (result.acknowledged === true && result.matchedCount === 1) continue;
      await expect(saveSatisfaction(oid, 4, undefined, { userId: oid })).rejects.toBeInstanceOf(ConversationOwnershipError);
    }
    (AgentConversation.updateOne as jest.Mock).mockResolvedValue({ acknowledged: true, matchedCount: 1 });
    await expect(saveSatisfaction(oid, 4, undefined, { userId: oid })).resolves.toBeUndefined();
  });

  it("authenticated owner can save; authorized admin requires `allowStaff`, not just role string", async () => {
    (AgentConversation.updateOne as jest.Mock).mockResolvedValue({ acknowledged: true, matchedCount: 1 });
    await saveSatisfaction(oid, 5, "great", { userId: oid, role: "customer" });
    await saveSatisfaction(oid, 5, "great", { userId: "0123456789abcdef01234568", role: "admin", allowStaff: true });
    expect(AgentConversation.updateOne).toHaveBeenCalledTimes(2);
  });
});
