/**
 * Conversation ownership verification (Task 01 security baseline).
 *
 * A conversation may only be read or appended to by:
 *   - its authenticated owner (`requestedBy` === session userId), or
 *   - authorized staff (super-admin / admin) when `allowStaff` is explicitly enabled.
 *
 * An existing ObjectId is NOT proof of ownership. Missing, malformed and
 * unauthorized ids fail safely. No client-supplied role/user id is trusted.
 */
import mongoose from "mongoose";
import AgentConversation, { type IAgentConversation } from "@/models/agent-conversation";
import { isAdminRole } from "@/lib/agent-identity";

export class ConversationOwnershipError extends Error {
  constructor(message = "Conversation not found or you do not have access to it") {
    super(message);
    this.name = "ConversationOwnershipError";
  }
}

export type ConversationAccessFailure = "missing" | "malformed" | "not_found" | "forbidden";

export const CONVERSATION_SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/;

export function isValidConversationSessionId(value: unknown): value is string {
  return typeof value === "string" && CONVERSATION_SESSION_ID_PATTERN.test(value.trim());
}

export type ConversationAccessResult =
  | { ok: true; conversation: IAgentConversation }
  | { ok: false; reason: ConversationAccessFailure };

export interface ConversationIdentity {
  /** server-resolved user id, or null for anonymous */
  userId?: string | null;
  /** server-resolved role */
  role?: string | null;
  /** server-resolved visitor id for anonymous context (not a client auth claim) */
  visitorId?: string | null;
  /** allow super-admin/admin to access others' conversations; default false */
  allowStaff?: boolean;
}

/** `null`/empty/malformed ids are not ownership. */
export function isMalformedConversationId(id: unknown): boolean {
  if (id == null) return true;
  if (typeof id === "string") {
    const trimmed = id.trim();
    if (trimmed.length === 0) return true;
    return !mongoose.isValidObjectId(trimmed);
  }
  if (id instanceof mongoose.Types.ObjectId) return false;
  return true;
}

/**
 * Whether `identity` may read or append to `conversation`.
 * `requestedBy` (user-owned) and `visitor.id` (anonymous) are both checked.
 */
export function canAccessConversation(
  conversation: Pick<IAgentConversation, "requestedBy">,
  identity: ConversationIdentity
): boolean {
  // Ownerless legacy records are never exposed, including to admins. Foreign
  // conversations require verified admin + explicit `allowStaff` + caller checks.
  const convUserRaw = conversation.requestedBy ? conversation.requestedBy.toString().trim() : null;
  const convUser = convUserRaw && !isMalformedConversationId(convUserRaw) ? convUserRaw : null;
  if (!convUser) return false;

  if (identity.allowStaff && isAdminRole(identity.role)) return true;

  // Ordinary callers require explicit ownership; matching visitor ids aren't enough.
  const uid = typeof identity.userId === "string" ? identity.userId.trim() : null;
  return !!uid && !isMalformedConversationId(uid) && uid === convUser;
}

/**
 * Safely load a conversation by id and verify ownership.
 * Never appends; callers append only on `ok`.
 */
export async function loadOwnedConversation(
  conversationId: unknown,
  identity: ConversationIdentity
): Promise<ConversationAccessResult> {
  if (conversationId == null || (typeof conversationId === "string" && conversationId.trim().length === 0)) {
    return { ok: false, reason: "missing" };
  }
  if (isMalformedConversationId(conversationId)) {
    return { ok: false, reason: "malformed" };
  }

  let conversation: IAgentConversation | null = null;
  try {
    conversation = await AgentConversation.findById(conversationId as string);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (!conversation) return { ok: false, reason: "not_found" };
  if (conversation.status !== "active") return { ok: false, reason: "forbidden" };

  if (!canAccessConversation(conversation, identity)) return { ok: false, reason: "forbidden" };
  return { ok: true, conversation };
}

/**
 * DB query predicate for conversation writes. Conversation id alone is never
 * sufficient; ownership must hold at the database atomic-operation boundary.
 * Ownerless legacy records are NOT implicitly claimable.
 */
export function conversationOwnershipQuery(
  conversationId: unknown,
  identity: ConversationIdentity,
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  const query: Record<string, unknown> = { ...extra, _id: conversationId };
  if (identity.allowStaff && isAdminRole(identity.role)) {
    // Verified admins may access foreign explicitly owned conversations;
    // ownerless legacy + invalid ownership remain unavailable. No reassignment.
    return {
      ...query,
      requestedBy: { $exists: true, $nin: [null], $type: "objectId" },
    };
  }

  const uid = identity.userId ?? null;
  if (!uid) return { ...query, _id: { $in: [] } };

  let objectId: mongoose.Types.ObjectId;
  try {
    objectId = new mongoose.Types.ObjectId(uid);
  } catch {
    return { ...query, _id: { $in: [] } };
  }

  // Ordinary atomic operation requires conversation id + explicit owner.
  // No `$or`, ownerless, invalid, or `requestedBy=null` legacy fallback.
  return { ...query, _id: conversationId, requestedBy: objectId };
}

/** Serialize session lookup+creation within this process. */
const conversationCreationLocks = new Map<string, Promise<void>>();

export async function withConversationSessionLock<T>(
  agentId: string,
  sessionId: string,
  work: () => Promise<T>
): Promise<T> {
  const key = `${agentId}\u0000${sessionId}`;
  const previous = conversationCreationLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  const tail = previous.then(() => current);
  conversationCreationLocks.set(key, tail);

  try {
    await previous;
    return await work();
  } finally {
    release();
    if (conversationCreationLocks.get(key) === tail) conversationCreationLocks.delete(key);
  }
}

export interface ConversationAppendMessage {
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  timestamp: Date;
}

/**
 * Atomic, ownership-conditioned append. One writer owns `$push` + `$inc`.
 * `mongoose` version checks are irrelevant; the ownership filter is rechecked
 * by MongoDB as part of the same atomic `findOneAndUpdate`.
 */
export async function appendConversationMessages(
  conversationId: unknown,
  identity: ConversationIdentity,
  messages: ConversationAppendMessage[],
  extraSet: Record<string, unknown> = {}
): Promise<IAgentConversation | null> {
  if (messages.length === 0) return null;
  if (isMalformedConversationId(conversationId)) return null;

  const query = conversationOwnershipQuery(conversationId, identity);
  query.status = "active"; // atomic recheck; inactive conversations cannot append
  const update: Record<string, unknown> = {
    $push: { messages: { $each: messages } },
    $inc: { messageCount: messages.length },
  };
  if (Object.keys(extraSet).length > 0) update.$set = extraSet;

  return AgentConversation.findOneAndUpdate(query, update, { new: true });
}
