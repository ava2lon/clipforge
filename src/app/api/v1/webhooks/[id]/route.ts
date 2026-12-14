import { authenticateDeveloperRequest, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { DeveloperAdminError, queueTestEvent, rotateWebhookSecret } from "@/lib/developer/admin";
import { isUuid } from "@/lib/developer/policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function loadVisible(ctx: any, id: string) {
  let q = ctx.admin.from("webhook_endpoints").select("*").eq("id", id);
  q = ctx.workspaceId ? q.eq("workspace_id", ctx.workspaceId) : q.eq("user_id", ctx.userId);
  const { data } = await q.maybeSingle();
  return data ?? null;
}

const PUBLIC_FIELDS = ["id", "url", "description", "events", "workspace_id", "disabled_at", "created_at", "updated_at"];
function pub(row: any) { return Object.fromEntries(PUBLIC_FIELDS.map((f) => [f, row[f] ?? null])); }

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/webhooks/{id}";
  try {
    const { id } = await params;
    if (!isUuid(id)) return respond(ctx, request, v1Error(ctx, "validation_error", "Webhook id must be a UUID.", 422), route);
    const row = await loadVisible(ctx, id);
    if (!row) return respond(ctx, request, v1Error(ctx, "not_found", "Webhook endpoint not found.", 404), route);
    return respond(ctx, request, v1Json(ctx, { data: { webhook: pub(row) } }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error loading webhook.", 500), route);
  }
}

/** Disable (soft-delete) an endpoint. Deliveries stop; history is retained. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/webhooks/{id}";
  try {
    const { id } = await params;
    if (!isUuid(id)) return respond(ctx, request, v1Error(ctx, "validation_error", "Webhook id must be a UUID.", 422), route);
    const row = await loadVisible(ctx, id);
    if (!row) return respond(ctx, request, v1Error(ctx, "not_found", "Webhook endpoint not found.", 404), route);
    const { error } = await ctx.admin.from("webhook_endpoints").update({ disabled_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", id);
    if (error) return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Could not disable webhook.", 503), route);
    return respond(ctx, request, v1Json(ctx, { data: { webhook_id: id, disabled: true } }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error disabling webhook.", 500), route);
  }
}

/** Actions: rotate_secret (returns new secret once), test (queues test.ping). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/webhooks/{id}";
  try {
    const { id } = await params;
    if (!isUuid(id)) return respond(ctx, request, v1Error(ctx, "validation_error", "Webhook id must be a UUID.", 422), route);
    const row = await loadVisible(ctx, id);
    if (!row) return respond(ctx, request, v1Error(ctx, "not_found", "Webhook endpoint not found.", 404), route);
    const body: any = await request.json().catch(() => ({}));
    const action = String(body?.action ?? "");
    if (action === "rotate_secret") {
      const rotated = await rotateWebhookSecret(ctx.admin, id, String(row.user_id));
      return respond(ctx, request, v1Json(ctx, { data: { webhook: rotated.endpoint, secret: rotated.secret, secret_shown_once: true, previous_secret_valid_hours: 24 } }), route);
    }
    if (action === "test") {
      const queued = await queueTestEvent(ctx.admin, id, String(row.user_id));
      return respond(ctx, request, v1Json(ctx, { data: { queued: true, ...queued, note: "Delivery is asynchronous; watch /api/v1/webhook-deliveries." } }, 202), route);
    }
    return respond(ctx, request, v1Error(ctx, "validation_error", "action must be rotate_secret or test.", 422), route);
  } catch (err) {
    if (err instanceof DeveloperAdminError) return respond(ctx, request, v1Error(ctx, err.status === 503 ? "upstream_unavailable" : "validation_error", err.message, err.status), route);
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected webhook action failure.", 500), route);
  }
}
