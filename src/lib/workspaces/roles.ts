/**
 * Phase 10 workspace roles and permissions (pure helpers, browser-safe).
 *
 * Mirrors the backend matrix in `renderer/workspaces.py`. These helpers gate
 * UI affordances only; every protected operation is re-checked server-side.
 */

export type WorkspaceRole = "owner" | "admin" | "editor" | "reviewer" | "viewer";

export type WorkspaceKind = "personal" | "team" | "agency" | "client";

export const WORKSPACE_ROLES: WorkspaceRole[] = ["owner", "admin", "editor", "reviewer", "viewer"];

export const INVITABLE_ROLES: WorkspaceRole[] = ["admin", "editor", "reviewer", "viewer"];

export const ROLE_RANK: Record<WorkspaceRole, number> = {
  viewer: 1,
  reviewer: 2,
  editor: 3,
  admin: 4,
  owner: 5,
};

/** Minimum role required for each permission. */
export const PERMISSIONS = {
  "workspace.read": "viewer",
  "workspace.settings.manage": "admin",
  "workspace.archive": "owner",
  "members.read": "viewer",
  "members.manage": "admin",
  "invites.manage": "admin",
  "projects.read": "viewer",
  "projects.create": "editor",
  "projects.edit": "editor",
  "projects.assign": "editor",
  "collaborators.manage": "admin",
  "clients.read": "viewer",
  "clients.manage": "admin",
  "comments.create": "reviewer",
  "comments.moderate": "admin",
  "reviews.request": "editor",
  "reviews.decide": "admin",
  "jobs.create": "editor",
  "brand.read": "viewer",
  "brand.manage": "editor",
  "publishing.prepare": "editor",
  "usage.read": "admin",
  "activity.read": "viewer",
} as const satisfies Record<string, WorkspaceRole>;

export type WorkspacePermission = keyof typeof PERMISSIONS;

export function isWorkspaceRole(value: unknown): value is WorkspaceRole {
  return typeof value === "string" && value in ROLE_RANK;
}

export function roleRank(role: unknown): number {
  return isWorkspaceRole(role) ? ROLE_RANK[role] : 0;
}

export function can(role: unknown, permission: WorkspacePermission): boolean {
  return roleRank(role) >= ROLE_RANK[PERMISSIONS[permission]];
}

export function canGrantRole(actorRole: unknown, newRole: unknown): boolean {
  if (!isWorkspaceRole(newRole) || newRole === "owner") return false;
  if (actorRole === "owner") return true;
  if (actorRole === "admin") return true;
  return false;
}

export function canManageMember(actorRole: unknown, targetRole: unknown): boolean {
  if (!isWorkspaceRole(actorRole) || !isWorkspaceRole(targetRole)) return false;
  if (targetRole === "owner") return actorRole === "owner";
  return actorRole === "admin" || actorRole === "owner";
}

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return null;
  return email;
}

export function inviteEmailMatches(inviteEmail: unknown, userEmail: unknown): boolean {
  const invite = normalizeEmail(inviteEmail);
  const user = normalizeEmail(userEmail);
  return invite !== null && user !== null && invite === user;
}

export const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}
