import { NextResponse } from "next/server";
import {
  fetchProjectRow, jsonError, jsonOk, logActivity, parseJsonBody, projectAccessForUser, requireWorkspace,
} from "@/lib/workspaces/access";
import { isUuid, isWorkspaceRole, roleRank } from "@/lib/workspaces/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; projectId: string }> };

async function authorizeProject(ctx: Awaited<ReturnType<typeof requireWorkspace>>, projectId: string, action: "read" | "manage") {
  if (ctx instanceof NextResponse) return ctx;
  const project = await fetchProjectRow(ctx.admin, projectId);
  if (!project) return jsonError("Project not found.", 404);
  const access = await projectAccessForUser(ctx.admin, project, ctx.userId);
  if (!access) return jsonError("You do not have access to this project.", 403);
  if (action === "manage") {
    const allowed = access.isOwner || roleRank(access.effectiveRole) >= roleRank("admin");
    if (!allowed) return jsonError("Only the project owner or a workspace admin can manage collaborators.", 403);
  }
  return { project, access };
}

export async function GET(_request: Request, { params }: Ctx) {
  const { id, projectId } = await params;
  if (!isUuid(projectId)) return jsonError("Invalid project reference.", 400);
  const ctx = await requireWorkspace(id, "projects.read");
  const result = await authorizeProject(ctx, projectId, "read");
  if (result instanceof NextResponse) return result;
  if (ctx instanceof NextResponse) return ctx;
  const { data, error } = await ctx.admin.from("project_collaborators")
    .select("user_id, role, added_by, created_at").eq("project_id", projectId);
  if (error) return jsonError("Could not load collaborators.", 500);
  return jsonOk({ collaborators: data ?? [] });
}

export async function POST(request: Request, { params }: Ctx) {
  const { id, projectId } = await params;
  if (!isUuid(projectId)) return jsonError("Invalid project reference.", 400);
  const ctx = await requireWorkspace(id, "collaborators.manage");
  const result = await authorizeProject(ctx, projectId, "manage");
  if (result instanceof NextResponse) return result;
  if (ctx instanceof NextResponse) return ctx;
  const body = await parseJsonBody(request);
  if (!body || !isUuid(body.user_id)) return jsonError("A valid user_id is required.", 400);
  const role = body.role === undefined ? null : body.role;
  if (role !== null && (!isWorkspaceRole(role) || role === "owner")) {
    return jsonError("Collaborator role must be admin, editor, reviewer, or viewer (or omitted to inherit the workspace role).", 400);
  }
  const { data: member } = await ctx.admin.from("workspace_members")
    .select("user_id").eq("workspace_id", id).eq("user_id", body.user_id).maybeSingle();
  if (!member) return jsonError("That user is not a member of this workspace.", 404);
  const { data, error } = await ctx.admin.from("project_collaborators").insert({
    project_id: projectId, user_id: body.user_id, role, added_by: ctx.userId,
  }).select("*").single();
  if (error || !data) return jsonError("Could not add collaborator (they may already be one).", 409);
  await logActivity(ctx.admin, {
    workspaceId: id, projectId, actorId: ctx.userId, eventType: "project.collaborator_added",
    summary: "Project collaborator added", metadata: { user_id: body.user_id, role },
  });
  return jsonOk({ collaborator: data }, 201);
}

export async function DELETE(request: Request, { params }: Ctx) {
  const { id, projectId } = await params;
  if (!isUuid(projectId)) return jsonError("Invalid project reference.", 400);
  const ctx = await requireWorkspace(id, "collaborators.manage");
  const result = await authorizeProject(ctx, projectId, "manage");
  if (result instanceof NextResponse) return result;
  if (ctx instanceof NextResponse) return ctx;
  const body = await parseJsonBody(request).catch(() => null);
  const url = new URL(request.url);
  const userId = (body?.user_id as string) || url.searchParams.get("user_id") || "";
  if (!isUuid(userId)) return jsonError("A valid user_id is required.", 400);
  const { error } = await ctx.admin.from("project_collaborators")
    .delete().eq("project_id", projectId).eq("user_id", userId);
  if (error) return jsonError("Could not remove collaborator.", 500);
  await logActivity(ctx.admin, {
    workspaceId: id, projectId, actorId: ctx.userId, eventType: "project.collaborator_removed",
    summary: "Project collaborator removed", metadata: { user_id: userId },
  });
  return jsonOk({ removed: true });
}
