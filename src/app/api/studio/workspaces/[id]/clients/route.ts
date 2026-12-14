import { NextResponse } from "next/server";
import { jsonError, jsonOk, logActivity, parseJsonBody, requireWorkspace } from "@/lib/workspaces/access";
import { normalizeEmail } from "@/lib/workspaces/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  const { id } = await params;
  const ctx = await requireWorkspace(id, "clients.read");
  if (ctx instanceof NextResponse) return ctx;
  let query = ctx.admin.from("clients").select("*").eq("workspace_id", id).order("name");
  if (ctx.membership.is_external) {
    query = ctx.membership.client_id ? query.eq("id", ctx.membership.client_id) : query.eq("id", "00000000-0000-0000-0000-000000000000");
  }
  const { data, error } = await query;
  if (error) return jsonError("Could not load clients.", 500);
  return jsonOk({ clients: data ?? [] });
}

export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  const ctx = await requireWorkspace(id, "clients.manage");
  if (ctx instanceof NextResponse) return ctx;
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 120) return jsonError("Client name must be 1-120 characters.", 400);
  const contactEmail = body.contact_email === undefined || body.contact_email === null
    ? null
    : normalizeEmail(body.contact_email);
  if (body.contact_email && !contactEmail) return jsonError("contact_email must be a valid email or omitted.", 400);
  const { data, error } = await ctx.admin.from("clients").insert({
    workspace_id: id,
    name,
    contact_email: contactEmail,
    notes: typeof body.notes === "string" ? body.notes.slice(0, 2000) : null,
    created_by: ctx.userId,
  }).select("*").single();
  if (error || !data) return jsonError("Could not create client (name may already exist in this workspace).", 409);
  await logActivity(ctx.admin, {
    workspaceId: id, actorId: ctx.userId, eventType: "client.created",
    summary: `Client "${name}" added`, metadata: { client_id: data.id },
  });
  return jsonOk({ client: data }, 201);
}
