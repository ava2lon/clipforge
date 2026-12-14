import { authenticateDeveloperRequest, migrationPendingV1, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { createWebhookEndpoint, DeveloperAdminError, queueTestEvent } from "@/lib/developer/admin";
import { pageMeta, parsePagination } from "@/lib/developer/policy";
import { isMigrationPendingError } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SELECT = "id, url, description, events, workspace_id, disabled_at, created_at, updated_at";

function visibleQuery(ctx: any) {
  let q = ctx.admin.from("webhook_endpoints")
    .select(SELECT, { count: "exact" })
    .is("disabled_at", null)
    .order("created_at", { ascending: false });
  return ctx.workspaceId
    ? q.eq("workspace_id", ctx.workspaceId)
    : q.eq("user_id", ctx.userId);
}

export async function GET(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/webhooks";
  try {
    const { limit, offset } = parsePagination(new URL(request.url).searchParams);
    const { data, count, error } = await visibleQuery(ctx).range(offset, offset + limit - 1);
    if (error) {
      if (isMigrationPendingError(error)) return respond(ctx, request, migrationPendingV1(ctx), route);
      return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Could not list webhooks.", 503), route);
    }
    return respond(ctx, request, v1Json(ctx, { data: { webhooks: data ?? [] }, meta: pageMeta(limit, offset, count ?? null) }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error listing webhooks.", 500), route);
  }
}

/** Create endpoint. Response includes the signing secret exactly once. */
export async function POST(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/webhooks";
  try {
    const body: any = await request.json().catch(() => null);
    if (typeof body?.url !== "string") return respond(ctx, request, v1Error(ctx, "validation_error", "url is required.", 422), route);
    const created = await createWebhookEndpoint(ctx.admin, {
      userId: ctx.userId,
      workspaceId: typeof body?.workspace_id === "string" ? body.workspace_id : ctx.workspaceId,
      url: body.url,
      description: typeof body?.description === "string" ? body.description : null,
      events: body?.events,
    });
    return respond(ctx, request, v1Json(ctx, { data: { webhook: created.endpoint, secret: created.secret, secret_shown_once: true } }, 201), route);
  } catch (err) {
    if (err instanceof DeveloperAdminError) {
      if (isMigrationPendingError({ message: err.message })) return respond(ctx, request, migrationPendingV1(ctx), route);
      return respond(ctx, request, v1Error(ctx, err.status === 503 ? "upstream_unavailable" : err.status === 403 ? "forbidden" : "validation_error", err.message, err.status), route);
    }
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error creating webhook.", 500), route);
  }
}
