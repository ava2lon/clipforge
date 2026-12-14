import { NextResponse } from "next/server";
import {
  fetchProjectRow, jsonError, jsonOk, logActivity, parseJsonBody, projectAccessForUser, requireWorkspace,
} from "@/lib/workspaces/access";
import { isUuid, roleRank } from "@/lib/workspaces/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; projectId: string }> };

/**
 * Assign a project to this workspace (or update its client/restriction).
 * The project keeps its id and all existing relationships; only the new
 * workspace association columns change.
 */
export async function PATCH(request: Request, { params }: Ctx) {
  const { id, projectId } = await params;
  if (!isUuid(projectId)) return jsonError("Invalid project reference.", 400);
  const ctx = await requireWorkspace(id, "projects.assign");
  if (ctx instanceof NextResponse) return ctx;
  const project = await fetchProjectRow(ctx.admin, projectId);
  if (!project) return jsonError("Project not found.", 404);
  const access = await projectAccessForUser(ctx.admin, project, ctx.userId);
  if (!access || roleRank(access.effectiveRole) < roleRank("editor")) {
    return jsonError("Your role cannot edit this project in this workspace.", 403);
  }
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  const patch: Record<string, unknown> = {};
  if (body.client_id !== undefined) {
    if (body.client_id !== null && !isUuid(body.client_id)) return jsonError("Invalid client reference.", 400);
    if (body.client_id) {
      const { data: client } = await ctx.admin.from("clients").select("id")
        .eq("id", body.client_id).eq("workspace_id", id).maybeSingle();
      if (!client) return jsonError("Client not found in this workspace.", 404);
    }
    patch.client_id = body.client_id;
  }
  if (body.access_restricted !== undefined) {
    if (typeof body.access_restricted !== "boolean") return jsonError("access_restricted must be true or false.", 400);
    patch.access_restricted = body.access_restricted;
  }
  if (body.assign !== undefined) {
    if (typeof body.assign !== "boolean") return jsonError("assign must be true or false.", 400);
    patch.workspace_id = body.assign ? id : null;
    if (!body.assign) {
      patch.client_id = null;
      patch.access_restricted = false;
    }
  }
  if (Object.keys(patch).length === 0) return jsonError("Nothing to update.", 400);
  const { data, error } = await ctx.admin.from("projects").update(patch).eq("id", projectId)
    .select("id, title, workspace_id, client_id, access_restricted").single();
  if (error || !data) return jsonError("Could not update project assignment.", 500);
  await logActivity(ctx.admin, {
    workspaceId: id, projectId, actorId: ctx.userId, eventType: "project.assigned",
    summary: patch.workspace_id ? "Project added to workspace" : "Project workspace settings updated",
    metadata: patch,
  });
  return jsonOk({ project: data });
}
