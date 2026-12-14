import { NextResponse } from "next/server";

import { authenticateDeveloperRequest, requireProjectRole, resolveDeveloperProject, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { sha256Hex } from "@/lib/developer/crypto";
import { emitDeveloperEvent } from "@/lib/developer/events";
import { isUuid } from "@/lib/developer/policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function validateMediaUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.length > 2048) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash) return null;
    return value;
  } catch { return null; }
}

/** GET: source state for a project. POST: validate + register a public URL source. */
export async function GET(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try {
    const projectId = new URL(request.url).searchParams.get("project_id");
    if (!projectId || !isUuid(projectId)) return respond(ctx, request, v1Error(ctx, "validation_error", "project_id (UUID) is required.", 422), "/api/v1/sources");
    const resolved = await resolveDeveloperProject(ctx, projectId);
    if ("response" in resolved) return respond(ctx, request, resolved.response, "/api/v1/sources");
    return respond(ctx, request, v1Json(ctx, { data: { project_id: projectId, storage_path: (resolved.project as any).storage_path ?? null, has_uploaded_source: Boolean((resolved.project as any).storage_path) } }), "/api/v1/sources");
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error loading source.", 500), "/api/v1/sources");
  }
}

export async function POST(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try {
    const body: any = await request.json().catch(() => null);
    if (!isUuid(body?.project_id)) return respond(ctx, request, v1Error(ctx, "validation_error", "project_id (UUID) is required.", 422), "/api/v1/sources");
    const mediaUrl = validateMediaUrl(body?.url ?? body?.media_url);
    if (!mediaUrl) return respond(ctx, request, v1Error(ctx, "validation_error", "url must be a public HTTPS URL without credentials or fragments. Full ingestion-safety validation runs in the worker at job submission.", 422), "/api/v1/sources");
    const resolved = await resolveDeveloperProject(ctx, body.project_id);
    if ("response" in resolved) return respond(ctx, request, resolved.response, "/api/v1/sources");
    if (!requireProjectRole(resolved.access, "editor")) return respond(ctx, request, v1Error(ctx, "forbidden", "Editor access is required to register sources.", 403), "/api/v1/sources");
    const workspaceId = ctx.workspaceId ?? (resolved.project as any).workspace_id ?? null;
    await emitDeveloperEvent(ctx.admin, {
      userId: ctx.userId, workspaceId, type: "source.received", projectId: body.project_id,
      resourceType: "source_url", status: "registered", correlationId: ctx.correlationId,
      payload: { project_id: body.project_id },
      dedupeKey: `source-url:${body.project_id}:${sha256Hex(mediaUrl).slice(0, 32)}`,
    });
    return respond(ctx, request, v1Json(ctx, { data: { project_id: body.project_id, media_url: mediaUrl, validated: true } }, 201), "/api/v1/sources");
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error registering source.", 500), "/api/v1/sources");
  }
}
