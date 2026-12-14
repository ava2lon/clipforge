import { NextResponse } from "next/server";
import {
  jsonError,
  jsonOk,
  logActivity,
  parseJsonBody,
  requireWorkspace,
} from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  const { id } = await params;
  const ctx = await requireWorkspace(id, "workspace.read");
  if (ctx instanceof NextResponse) return ctx;
  return jsonOk({ workspace: ctx.workspace, membership: ctx.membership });
}

export async function PATCH(request: Request, { params }: Ctx) {
  const { id } = await params;
  const ctx = await requireWorkspace(id, "workspace.settings.manage");
  if (ctx instanceof NextResponse) return ctx;
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  const patch: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 120) return jsonError("Workspace name must be 1-120 characters.", 400);
    patch.name = name;
  }
  if (body.settings !== undefined) {
    if (!body.settings || typeof body.settings !== "object" || Array.isArray(body.settings)) {
      return jsonError("settings must be an object.", 400);
    }
    patch.settings = body.settings;
  }
  if (Object.keys(patch).length === 0) return jsonError("Nothing to update.", 400);
  patch.updated_at = new Date().toISOString();
  const { data, error } = await ctx.admin.from("workspaces").update(patch).eq("id", id).select("*").single();
  if (error || !data) return jsonError("Could not update workspace.", 500);
  await logActivity(ctx.admin, {
    workspaceId: id, actorId: ctx.userId, eventType: "workspace.updated",
    summary: "Workspace settings updated", metadata: { fields: Object.keys(patch) },
  });
  return jsonOk({ workspace: data });
}

/**
 * Archive (never hard-delete) a workspace. Hard deletion is deliberately not
 * offered: dependent projects/clients must be handled explicitly first.
 */
export async function DELETE(_request: Request, { params }: Ctx) {
  const { id } = await params;
  const ctx = await requireWorkspace(id, "workspace.archive");
  if (ctx instanceof NextResponse) return ctx;
  const { error } = await ctx.admin.from("workspaces")
    .update({ archived_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return jsonError("Could not archive workspace.", 500);
  await logActivity(ctx.admin, {
    workspaceId: id, actorId: ctx.userId, eventType: "workspace.archived",
    summary: "Workspace archived",
  });
  return jsonOk({ archived: true });
}
