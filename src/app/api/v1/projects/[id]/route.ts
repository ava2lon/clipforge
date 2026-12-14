import { NextResponse } from "next/server";

import { authenticateDeveloperRequest, resolveDeveloperProject, respond, v1Error, v1Json, requireProjectRole } from "@/lib/developer/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try {
    const { id } = await params;
    const resolved = await resolveDeveloperProject(ctx, id);
    if ("response" in resolved) return respond(ctx, request, resolved.response, "/api/v1/projects/{id}");
    if (!requireProjectRole(resolved.access, "viewer")) return respond(ctx, request, v1Error(ctx, "forbidden", "You do not have access to this project.", 403), "/api/v1/projects/{id}");
    const p: any = resolved.project;
    return respond(ctx, request, v1Json(ctx, { data: { project: { id: p.id, title: p.title, status: p.status, workspace_id: p.workspace_id, client_id: p.client_id, storage_path: p.storage_path, created_at: p.created_at, updated_at: p.updated_at, effective_role: resolved.access.effectiveRole } } }), "/api/v1/projects/{id}");
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error loading project.", 500), "/api/v1/projects/{id}");
  }
}
