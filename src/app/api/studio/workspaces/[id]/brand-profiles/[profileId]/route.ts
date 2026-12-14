import { NextResponse } from "next/server";
import { jsonError, jsonOk, parseJsonBody, requireWorkspace } from "@/lib/workspaces/access";
import { isUuid } from "@/lib/workspaces/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; profileId: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  const { id, profileId } = await params;
  if (!isUuid(profileId)) return jsonError("Invalid brand profile reference.", 400);
  const ctx = await requireWorkspace(id, "brand.manage");
  if (ctx instanceof NextResponse) return ctx;
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  const patch: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 80) return jsonError("Brand profile name must be 1-80 characters.", 400);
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
  const { data, error } = await ctx.admin.from("workspace_brand_profiles").update(patch)
    .eq("workspace_id", id).eq("id", profileId).select("*").single();
  if (error || !data) return jsonError("Brand profile not found.", 404);
  return jsonOk({ profile: data });
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const { id, profileId } = await params;
  if (!isUuid(profileId)) return jsonError("Invalid brand profile reference.", 400);
  const ctx = await requireWorkspace(id, "brand.manage");
  if (ctx instanceof NextResponse) return ctx;
  const { error } = await ctx.admin.from("workspace_brand_profiles")
    .delete().eq("workspace_id", id).eq("id", profileId);
  if (error) return jsonError("Could not delete brand profile.", 500);
  return jsonOk({ deleted: true });
}
