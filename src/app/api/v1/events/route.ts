import { authenticateDeveloperRequest, migrationPendingV1, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { buildEventEnvelope } from "@/lib/developer/events";
import { pageMeta, parsePagination } from "@/lib/developer/policy";
import { isMigrationPendingError } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Pollable event feed (same outbox webhooks deliver). */
export async function GET(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/events";
  try {
    const url = new URL(request.url);
    const { limit, offset } = parsePagination(url.searchParams);
    let q = ctx.admin.from("developer_events").select("*", { count: "exact" })
      .order("created_at", { ascending: false }).range(offset, offset + limit - 1);
    q = ctx.workspaceId ? q.eq("workspace_id", ctx.workspaceId) : q.eq("user_id", ctx.userId);
    const type = url.searchParams.get("type");
    if (type) q = q.eq("type", type);
    const projectId = url.searchParams.get("project_id");
    if (projectId) q = q.eq("project_id", projectId);
    const { data, count, error } = await q;
    if (error) {
      if (isMigrationPendingError(error)) return respond(ctx, request, migrationPendingV1(ctx), route);
      return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Could not list events.", 503), route);
    }
    return respond(ctx, request, v1Json(ctx, { data: { events: (data ?? []).map(buildEventEnvelope) }, meta: pageMeta(limit, offset, count ?? null) }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error listing events.", 500), route);
  }
}
