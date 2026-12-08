import mongoose from "mongoose";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";

export interface DataScope {
  userId?: string;
  userRole?: string;
  includeAll: boolean;
}

/** Only explicit admins / explicitly granted system-wide permission see all. */
const PRIVILEGED_ROLES = ["super-admin", "admin"];

export function getDataScope(user: { userId: string; role: string; permissions?: string[] } | null): DataScope {
  if (!user) return { includeAll: false };
  const permissions = Array.isArray(user.permissions) ? user.permissions : [];
  return {
    userId: user.userId,
    userRole: user.role,
    includeAll:
      PRIVILEGED_ROLES.includes(user.role) ||
      hasPermission(permissions, PERMISSIONS.SYSTEM_MANAGE),
  };
}

/**
 * Scope to records explicitly owned by `scope.userId`. Legacy ownerless
 * records are preserved in the DB but never returned to ordinary callers.
 */
export function applyUserScope(
  baseQuery: Record<string, unknown>,
  scope: DataScope,
  userField = "requestedBy"
): Record<string, unknown> {
  if (scope.includeAll) return baseQuery;

  // Non-owned / anonymous callers match nothing; `field:null` would match
  // ownerless legacy records and is deliberately not used.
  const noMatch = { ...baseQuery, [userField]: { $in: [] } };
  if (!scope.userId) return noMatch;

  let objectId: mongoose.Types.ObjectId;
  try {
    objectId = new mongoose.Types.ObjectId(scope.userId);
  } catch {
    return noMatch;
  }

  const userCondition = { [userField]: objectId };
  if (!baseQuery.$or && !baseQuery.$and) {
    return { ...baseQuery, [userField]: objectId };
  }

  // Preserve caller filters without overwriting `$or`; user scope is ANDed.
  const base: Record<string, unknown> = { ...baseQuery };
  const existingOr = base.$or;
  const existingAnd = Array.isArray(base.$and) ? [...(base.$and as unknown[])] : [];
  delete base.$or;
  if (existingOr) existingAnd.push({ $or: existingOr });
  existingAnd.push(userCondition);
  base.$and = existingAnd;
  return base;
}

/**
 * Conversation-specific scope. `includeAll` must never implicitly include
 * ownerless legacy records or invalid ownership. Verified admins can see all
 * explicitly owned (including foreign) conversations only.
 */
export function applyConversationScope(
  baseQuery: Record<string, unknown>,
  scope: DataScope
): Record<string, unknown> {
  if (!scope.includeAll) return applyUserScope(baseQuery, scope, "requestedBy");
  return {
    ...baseQuery,
    requestedBy: { $exists: true, $ne: null, $type: "objectId" },
  };
}

export function applyVisitorScope(
  baseQuery: Record<string, unknown>,
  visitorId: string,
  visitorEmail?: string
): Record<string, unknown> {
  const conditions: Record<string, unknown>[] = [
    { "visitor.id": visitorId },
  ];
  if (visitorEmail) {
    conditions.push({ "visitor.email": visitorEmail });
  }
  return {
    ...baseQuery,
    $or: conditions,
  };
}

export function filterSensitiveFields<T extends Record<string, unknown>>(
  obj: T,
  userRole: string
): Partial<T> {
  if (PRIVILEGED_ROLES.includes(userRole)) return obj;

  const filtered = { ...obj };
  const sensitiveFields = ["ip", "userAgent", "tokenUsage", "cost"];
  for (const field of sensitiveFields) {
    if (field in filtered) delete filtered[field];
  }
  return filtered;
}
