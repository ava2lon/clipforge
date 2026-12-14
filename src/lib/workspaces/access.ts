import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  can,
  isWorkspaceRole,
  roleRank,
  type WorkspacePermission,
  type WorkspaceRole,
} from "./roles";

export { can, roleRank };
export type { WorkspacePermission, WorkspaceRole };

export const noStore = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } as const;

type ServerClient = Awaited<ReturnType<typeof createClient>>;
type AdminClient = ReturnType<typeof createAdminClient>;

export function jsonOk(payload: unknown, status = 200): NextResponse {
  return NextResponse.json(payload, { status, headers: noStore });
}

export function jsonError(message: string, status: number, extra: Record<string, unknown> = {}): NextResponse {
  return NextResponse.json({ error: message, ...extra }, { status, headers: noStore });
}

/** True when a PostgREST/Postgres error means the Phase 10 migration is not applied yet. */
export function isMigrationPendingError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const code = typeof record.code === "string" ? record.code : "";
  if (["42P01", "42703", "PGRST205", "PGRST204"].includes(code)) return true;
  const text = `${String(record.message ?? "")} ${String(record.details ?? "")} ${String(record.hint ?? "")}`;
  return /does not exist|could not find the table|schema cache|workspace_members|workspaces/i.test(text)
    && /relation|column|table|schema|workspace/i.test(text);
}

export function migrationPendingResponse(): NextResponse {
  return jsonError(
    "Workspace collaboration tables are not installed yet. Apply supabase/migrations/workspace_phase10.sql, then reload.",
    503,
    { code: "WORKSPACE_MIGRATION_PENDING", migrationPending: true },
  );
}

export type SessionContext = { supabase: ServerClient; userId: string; email: string | null };

export async function requireUser(): Promise<SessionContext | NextResponse> {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return jsonError("Unauthorized", 401);
  return { supabase, userId: user.id, email: user.email ?? null };
}

export function parseJsonObject(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  return body as Record<string, unknown>;
}

export async function parseJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    return parseJsonObject(await request.json());
  } catch {
    return null;
  }
}

export type MembershipRow = {
  workspace_id: string;
  user_id: string;
  role: WorkspaceRole;
  is_external: boolean;
  client_id: string | null;
};

export async function getMembership(
  admin: AdminClient,
  workspaceId: string,
  userId: string,
): Promise<MembershipRow | null> {
  const { data, error } = await admin
    .from("workspace_members")
    .select("workspace_id, user_id, role, is_external, client_id")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data || !isWorkspaceRole(data.role)) return null;
  return data as MembershipRow;
}

export type WorkspaceContext = {
  admin: AdminClient;
  userId: string;
  email: string | null;
  workspace: Record<string, unknown>;
  membership: MembershipRow;
};

/**
 * Authenticate, load the workspace, and require a minimum permission.
 * Authorization is always decided here (and by RLS), never by the client.
 */
export async function requireWorkspace(
  workspaceId: string,
  permission: WorkspacePermission,
): Promise<WorkspaceContext | NextResponse> {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  let admin: AdminClient;
  try {
    admin = createAdminClient();
  } catch {
    return jsonError("Workspace service is not configured.", 503);
  }
  const { data: workspace, error: wsError } = await admin
    .from("workspaces")
    .select("*")
    .eq("id", workspaceId)
    .maybeSingle();
  if (wsError) {
    return isMigrationPendingError(wsError) ? migrationPendingResponse() : jsonError("Could not load workspace.", 500);
  }
  if (!workspace) return jsonError("Workspace not found.", 404);
  if (workspace.archived_at) return jsonError("This workspace is archived.", 410);
  const membership = await getMembership(admin, workspaceId, session.userId);
  if (!membership) return jsonError("You are not a member of this workspace.", 403);
  if (membership.is_external && permission !== "workspace.read" && permission !== "projects.read"
      && permission !== "clients.read" && permission !== "activity.read" && permission !== "brand.read"
      && permission !== "comments.create" && permission !== "members.read") {
    return jsonError("External client accounts cannot perform this action.", 403);
  }
  if (!can(membership.role, permission)) return jsonError("Your role does not permit this action.", 403);
  return { admin, userId: session.userId, email: session.email, workspace: workspace as Record<string, unknown>, membership };
}

export type ProjectRow = {
  id: string;
  user_id: string;
  title?: string | null;
  workspace_id: string | null;
  client_id: string | null;
  access_restricted: boolean;
};

export async function fetchProjectRow(admin: AdminClient, projectId: string): Promise<ProjectRow | null> {
  const { data, error } = await admin
    .from("projects")
    .select("id, user_id, title, workspace_id, client_id, access_restricted")
    .eq("id", projectId)
    .maybeSingle();
  if (error || !data) return null;
  return data as ProjectRow;
}

export type ProjectAccess = {
  effectiveRole: WorkspaceRole;
  isOwner: boolean;
  isExternal: boolean;
  membership: MembershipRow | null;
};

/** Mirror of the SQL can_access_project() logic for server-side gating. */
export async function projectAccessForUser(
  admin: AdminClient,
  project: ProjectRow,
  userId: string,
): Promise<ProjectAccess | null> {
  if (project.user_id === userId) {
    return { effectiveRole: "owner", isOwner: true, isExternal: false, membership: null };
  }
  if (!project.workspace_id) return null;
  const membership = await getMembership(admin, project.workspace_id, userId);
  if (!membership) return null;
  if (membership.is_external) {
    if (!project.client_id || project.client_id !== membership.client_id) return null;
  }
  let effectiveRole = membership.role;
  if (project.access_restricted && membership.role !== "owner" && membership.role !== "admin") {
    const { data: collaborator } = await admin
      .from("project_collaborators")
      .select("role")
      .eq("project_id", project.id)
      .eq("user_id", userId)
      .maybeSingle();
    if (!collaborator) return null;
    if (isWorkspaceRole(collaborator.role)) effectiveRole = collaborator.role;
  } else if (project.access_restricted) {
    const { data: collaborator } = await admin
      .from("project_collaborators")
      .select("role")
      .eq("project_id", project.id)
      .eq("user_id", userId)
      .maybeSingle();
    if (isWorkspaceRole(collaborator?.role)) effectiveRole = collaborator.role;
  }
  return { effectiveRole, isOwner: false, isExternal: membership.is_external, membership };
}

export type AccessibleProject = { id: string; effectiveRole: WorkspaceRole; isOwner: boolean };

/**
 * Shared replacement for the legacy `.eq("user_id", user.id)` project check in
 * studio proxy routes. Uses the session (RLS) client: owners pass immediately;
 * otherwise the project's workspace membership decides. Before the Phase 10
 * migration is applied the workspace columns do not exist and only owners
 * pass, preserving prior behavior exactly.
 */
export async function fetchAccessibleProject(
  supabase: ServerClient,
  projectId: string,
  userId: string,
  minimumRole: WorkspaceRole = "viewer",
): Promise<AccessibleProject | null> {
  const { data: owned } = await supabase
    .from("projects").select("id").eq("id", projectId).eq("user_id", userId).maybeSingle();
  if (owned) return { id: projectId, effectiveRole: "owner", isOwner: true };

  const { data: project, error } = await supabase
    .from("projects").select("id, workspace_id, client_id, access_restricted")
    .eq("id", projectId)
    .maybeSingle();
  if (error || !project?.workspace_id) return null;

  const { data: membership } = await supabase
    .from("workspace_members")
    .select("role, is_external, client_id")
    .eq("workspace_id", project.workspace_id)
    .eq("user_id", userId)
    .maybeSingle();
  if (!membership || !isWorkspaceRole(membership.role)) return null;
  if (membership.is_external && (!project.client_id || project.client_id !== membership.client_id)) return null;

  let effectiveRole: WorkspaceRole = membership.role;
  if (project.access_restricted && membership.role !== "owner" && membership.role !== "admin") {
    const { data: collaborator } = await supabase
      .from("project_collaborators").select("role")
      .eq("project_id", projectId).eq("user_id", userId).maybeSingle();
    if (!collaborator) return null;
    if (isWorkspaceRole(collaborator.role)) effectiveRole = collaborator.role;
  }
  if (roleRank(effectiveRole) < roleRank(minimumRole)) return null;
  return { id: projectId, effectiveRole, isOwner: false };
}

export async function logActivity(
  admin: AdminClient,
  entry: {
    workspaceId?: string | null;
    projectId?: string | null;
    actorId: string;
    eventType: string;
    summary: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    await admin.from("project_activity").insert({
      workspace_id: entry.workspaceId ?? null,
      project_id: entry.projectId ?? null,
      actor_id: entry.actorId,
      event_type: entry.eventType,
      summary: entry.summary.slice(0, 500),
      metadata: entry.metadata ?? {},
    });
  } catch {
    // Activity logging must never break the primary operation.
  }
}

export async function notifyUsers(
  admin: AdminClient,
  userIds: string[],
  entry: {
    workspaceId?: string | null;
    projectId?: string | null;
    eventType: string;
    title: string;
    body?: string;
    dedupeKey: string;
  },
): Promise<void> {
  let unique = [...new Set(userIds)].filter(Boolean);
  if (unique.length === 0) return;
  try {
    const { data: prefs } = await admin.from("notification_preferences")
      .select("user_id, enabled").in("user_id", unique);
    const optedOut = new Set((prefs ?? []).filter((row: { enabled: boolean }) => row.enabled === false).map((row: { user_id: string }) => row.user_id));
    unique = unique.filter((userId) => !optedOut.has(userId));
    if (unique.length === 0) return;
    await admin.from("notifications").upsert(
      unique.map((userId) => ({
        user_id: userId,
        workspace_id: entry.workspaceId ?? null,
        project_id: entry.projectId ?? null,
        event_type: entry.eventType,
        title: entry.title.slice(0, 200),
        body: (entry.body ?? "").slice(0, 500),
        dedupe_key: entry.dedupeKey,
      })),
      { onConflict: "user_id,dedupe_key", ignoreDuplicates: true },
    );
  } catch {
    // Notifications are best-effort; the underlying action already succeeded.
  }
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function generateInviteToken(): string {
  return randomBytes(32).toString("base64url");
}
