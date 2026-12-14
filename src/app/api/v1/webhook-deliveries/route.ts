import { authenticateDeveloperRequest, migrationPendingV1, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { pageMeta, parsePagination } from "@/lib/developer/policy";
import { isMigrationPendingError } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/webhook-deliveries";
  try {
    const url = new URL(request.url);
    const { limit, offset } = parsePagination(url.searchParams);
    let q = ctx.admin.from("webhook_deliveries")
      .select("id, endpoint_id, event_id, event_type, status, attempts, next_attempt_at, last_status_code, last_error, created_at, updated_at", { count: "exact" })
      .order("created_at", { ascending: false }).range(offset, offset + limit - 1);
    q = ctx.workspaceId ? q.eq("workspace_id", ctx.workspaceId) : q.eq("user_id", ctx.userId);
    const status = url.searchParams.get("status");
    if (status) q = q.eq("status", status);
    const endpointId = url.searchParams.get("endpoint_id");
    if (endpointId) q = q.eq("endpoint_id", endpointId);
    const { data, count, error } = await q;
    if (error) {
      if (isMigrationPendingError(error)) return respond(ctx, request, migrationPendingV1(ctx), route);
      return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Could not list deliveries.", 503), route);
    }
    return respond(ctx, request, v1Json(ctx, { data: { deliveries: data ?? [] }, meta: pageMeta(limit, offset, count ?? null) }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error listing deliveries.", 500), route);
  }
}
