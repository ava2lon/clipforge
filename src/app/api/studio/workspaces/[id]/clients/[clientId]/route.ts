import { NextResponse } from "next/server";
import { jsonError, jsonOk, logActivity, parseJsonBody, requireWorkspace } from "@/lib/workspaces/access";
import { isUuid, normalizeEmail } from "@/lib/workspaces/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; clientId: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  const { id, clientId } = await params;
  if (!isUuid(clientId)) return jsonError("Invalid client reference.", 400);
  const ctx = await requireWorkspace(id, "clients.manage");
  if (ctx instanceof NextResponse) return ctx;
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  const patch: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 120) return jsonError("Client name must be 1-120 characters.", 400);
    patch.name = name;
  }
  if (body.notes !== undefined) patch.notes = typeof body.notes === "string" ? body.notes.slice(0, 2000) : null;
  if (body.contact_email !== undefined) {
    patch.contact_email = body.contact_email === null ? null : normalizeEmail(body.contact_email);
    if (body.contact_email !== null && !patch.contact_email) return jsonError("contact_email must be a valid email or null.", 400);
  }
  if (body.archived !== undefined) {
    if (typeof body.archived !== "boolean") return jsonError("archived must be true or false.", 400);
    patch.archived_at = body.archived ? new Date().toISOString() : null;
  }
  if (Object.keys(patch).length === 0) return jsonError("Nothing to update.", 400);
  patch.updated_at = new Date().toISOString();
  const { data, error } = await ctx.admin.from("clients").update(patch)
    .eq("workspace_id", id).eq("id", clientId).select("*").single();
  if (error || !data) return jsonError("Could not update client.", 500);
  await logActivity(ctx.admin, {
    workspaceId: id, actorId: ctx.userId, eventType: "client.updated",
    summary: "Client record updated", metadata: { client_id: clientId, fields: Object.keys(patch) },
  });
  return jsonOk({ client: data });
}

/** Archive a client record (projects keep their history; nothing is cascade-deleted). */
export async function DELETE(_request: Request, { params }: Ctx) {
  const { id, clientId } = await params;
  if (!isUuid(clientId)) return jsonError("Invalid client reference.", 400);
  const ctx = await requireWorkspace(id, "clients.manage");
  if (ctx instanceof NextResponse) return ctx;
  const { error } = await ctx.admin.from("clients")
    .update({ archived_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("workspace_id", id).eq("id", clientId);
  if (error) return jsonError("Could not archive client.", 500);
  await logActivity(ctx.admin, {
    workspaceId: id, actorId: ctx.userId, eventType: "client.archived",
    summary: "Client record archived", metadata: { client_id: clientId },
  });
  return jsonOk({ archived: true });
}
