import { NextResponse } from "next/server";
import { jsonError, jsonOk, logActivity, parseJsonBody, requireWorkspace } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

function validSettings(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export async function GET(_request: Request, { params }: Ctx) {
  const { id } = await params;
  const ctx = await requireWorkspace(id, "brand.read");
  if (ctx instanceof NextResponse) return ctx;
  const { data, error } = await ctx.admin.from("workspace_brand_profiles")
    .select("*").eq("workspace_id", id).order("name");
  if (error) return jsonError("Could not load workspace brand profiles.", 500);
  return jsonOk({ profiles: data ?? [] });
}

export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  const ctx = await requireWorkspace(id, "brand.manage");
  if (ctx instanceof NextResponse) return ctx;
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 80) return jsonError("Brand profile name must be 1-80 characters.", 400);
  const settings = validSettings(body.settings);
  if (!settings) return jsonError("settings must be an object.", 400);
  const { data, error } = await ctx.admin.from("workspace_brand_profiles").insert({
    workspace_id: id, name, settings, created_by: ctx.userId,
  }).select("*").single();
  if (error || !data) return jsonError("Could not create brand profile (name may already exist).", 409);
  await logActivity(ctx.admin, {
    workspaceId: id, actorId: ctx.userId, eventType: "brand_profile.created",
    summary: `Brand profile "${name}" created`, metadata: { profile_id: data.id },
  });
  return jsonOk({ profile: data }, 201);
}
