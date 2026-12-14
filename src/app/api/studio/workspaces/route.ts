import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  isMigrationPendingError,
  jsonError,
  jsonOk,
  logActivity,
  migrationPendingResponse,
  parseJsonBody,
  requireUser,
} from "@/lib/workspaces/access";
import { isWorkspaceRole, type WorkspaceKind } from "@/lib/workspaces/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KINDS: WorkspaceKind[] = ["personal", "team", "agency", "client"];

/** List every workspace the signed-in user belongs to, with their role. */
export async function GET() {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return jsonError("Workspace service is not configured.", 503);
  }
  const { data: memberships, error } = await admin
    .from("workspace_members")
    .select("workspace_id, role, is_external, client_id")
    .eq("user_id", session.userId)
    .order("created_at", { ascending: true });
  if (error) {
    return isMigrationPendingError(error) ? migrationPendingResponse() : jsonError("Could not load your workspaces.", 500);
  }
  const ids = (memberships ?? []).map((m: { workspace_id: string }) => m.workspace_id);
  if (ids.length === 0) return jsonOk({ workspaces: [] });
  const { data: workspaces, error: wsError } = await admin
    .from("workspaces")
    .select("id, name, kind, owner_id, archived_at")
    .in("id", ids);
  if (wsError) {
    return isMigrationPendingError(wsError) ? migrationPendingResponse() : jsonError("Could not load your workspaces.", 500);
  }
  const byId = new Map((workspaces ?? []).map((w: { id: string }) => [w.id, w]));
  const list = (memberships ?? [])
    .filter((m: { workspace_id: string }) => byId.has(m.workspace_id))
    .map((m: { workspace_id: string; role: string; is_external: boolean; client_id: string | null }) => ({
      workspace_id: m.workspace_id,
      role: isWorkspaceRole(m.role) ? m.role : "viewer",
      is_external: Boolean(m.is_external),
      client_id: m.client_id,
      ...(byId.get(m.workspace_id) as Record<string, unknown>),
    }));
  return jsonOk({ workspaces: list });
}

/** Create a workspace owned by the caller (kind: personal | team | agency | client). */
export async function POST(request: Request) {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 120) return jsonError("Workspace name must be 1-120 characters.", 400);
  const kind = (typeof body.kind === "string" && KINDS.includes(body.kind as WorkspaceKind) ? body.kind : "team") as WorkspaceKind;
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return jsonError("Workspace service is not configured.", 503);
  }
  const { data: workspace, error } = await admin
    .from("workspaces")
    .insert({ name, kind, owner_id: session.userId })
    .select("id, name, kind, owner_id")
    .single();
  if (error || !workspace) {
    return isMigrationPendingError(error) ? migrationPendingResponse() : jsonError("Could not create workspace.", 500);
  }
  const { error: memberError } = await admin.from("workspace_members").insert({
    workspace_id: workspace.id,
    user_id: session.userId,
    role: "owner",
  });
  if (memberError) {
    // Roll back the orphaned workspace row so a failed membership never
    // leaves an unmanageable workspace behind.
    await admin.from("workspaces").delete().eq("id", workspace.id);
    return jsonError("Could not create workspace membership.", 500);
  }
  await logActivity(admin, {
    workspaceId: workspace.id,
    actorId: session.userId,
    eventType: "workspace.created",
    summary: `Workspace "${name}" created`,
    metadata: { kind },
  });
  return jsonOk({ workspace }, 201);
}
