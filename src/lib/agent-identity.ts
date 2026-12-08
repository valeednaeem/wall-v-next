/**
 * Agent identity + authorization helpers (Task 01 security baseline).
 *
 * Core invariant: identity, role, permissions and tenant scope are ALWAYS
 * resolved from the server-side session (`getAuthUser()`), never from
 * client-supplied fields such as `visitor.role`, `visitor.userId`,
 * `visitorState.userId`, tool `args.userId`, etc.
 *
 * Deny-by-default. No new dependencies. No organization/tenant model is
 * introduced here; per-user scoping is applied to existing fields only.
 */
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import type { JWTPayload } from "@/lib/jwt";

// Role constants mirror src/lib/api-middleware (ADMIN_ROLES / INTERNAL_ROLES).
// Defined locally to keep this module free of `next/server` so it can be used
// in pure-policy contexts and lightweight tests. Not a new source of truth for
// auth; API routes still use `requirePermission`/`hasPermission`.
export const ADMIN_ROLES = ["super-admin", "admin"] as const;
export const INTERNAL_ROLES = [
  "super-admin", "admin", "project-manager", "staff", "developer",
  "designer", "marketing", "sales", "support",
] as const;

export interface AgentIdentity {
  /** True only when resolved from a verified server session. */
  authenticated: boolean;
  /** Server-resolved user id (JWT `userId`). Never client-supplied. */
  userId: string | null;
  /** Server-resolved role. Never client-supplied. */
  role: string | null;
  /** Server-resolved permissions. Never client-supplied. */
  permissions: string[];
  /** Server-resolved visitor id for anonymous conversation context (not an auth proof). */
  visitorId: string | null;
}

/** Context passed down to tool execution. Never derived from model args. */
export interface ToolExecContext {
  userId?: string | null;
  role?: string | null;
  permissions?: string[];
}

export function isAnonymousRole(role?: string | null): boolean {
  return !role || role.trim().length === 0;
}

/** Internal staff roles (matches src/lib/api-middleware INTERNAL_ROLES). */
export function isStaffRole(role?: string | null): boolean {
  return !!role && (INTERNAL_ROLES as readonly string[]).includes(role);
}

export function isAdminRole(role?: string | null): boolean {
  return !!role && (ADMIN_ROLES as readonly string[]).includes(role);
}

/** Build identity from a server-verified session. Ignores any client fields. */
export function toAgentIdentity(
  user: JWTPayload | null,
  visitorId?: string | null
): AgentIdentity {
  if (!user) {
    return { authenticated: false, userId: null, role: null, permissions: [], visitorId: visitorId ?? null };
  }
  return {
    authenticated: true,
    userId: user.userId ?? null,
    role: user.role ?? null,
    permissions: Array.isArray(user.permissions) ? user.permissions : [],
    visitorId: user.userId ?? visitorId ?? null,
  };
}

/**
 * May this caller execute non-public tools?
 * Requires staff role AND (super-admin/admin OR explicit `tools:execute` OR `*`).
 */
export function canExecuteTools(role?: string | null, permissions: string[] = []): boolean {
  if (isAnonymousRole(role)) return false;
  if (!isStaffRole(role)) return false; // ordinary customers cannot execute internal operations
  if (hasPermission(permissions ?? [], "*")) return true;
  if (isAdminRole(role)) return true;
  return hasPermission(permissions ?? [], PERMISSIONS.TOOLS_EXECUTE);
}

/** Require a specific permission (with `*` wildcard + admin shortcut). */
export function requirePermissionFlag(permission: string, role?: string | null, permissions: string[] = []): boolean {
  if (isAnonymousRole(role)) return false;
  if (hasPermission(permissions ?? [], "*")) return true;
  if (isAdminRole(role)) return true;
  return hasPermission(permissions ?? [], permission);
}
