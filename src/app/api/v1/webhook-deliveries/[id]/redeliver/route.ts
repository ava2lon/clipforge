import { authenticateDeveloperRequest, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { DeveloperAdminError, redeliverWebhookDelivery } from "@/lib/developer/admin";
import { isUuid } from "@/lib/developer/policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/webhook-deliveries/{id}/redeliver";
  try {
    const { id } = await params;
    if (!isUuid(id)) return respond(ctx, request, v1Error(ctx, "validation_error", "Delivery id must be a UUID.", 422), route);
    const { data: delivery } = await ctx.admin.from("webhook_deliveries").select("id, user_id, workspace_id").eq("id", id).maybeSingle();
    if (!delivery) return respond(ctx, request, v1Error(ctx, "not_found", "Delivery not found.", 404), route);
    if (ctx.workspaceId ? delivery.workspace_id !== ctx.workspaceId : delivery.user_id !== ctx.userId) {
      return respond(ctx, request, v1Error(ctx, "forbidden", "Delivery is outside this key's scope.", 403), route);
    }
    await redeliverWebhookDelivery(ctx.admin, id, String(delivery.user_id));
    return respond(ctx, request, v1Json(ctx, { data: { delivery_id: id, queued: true, note: "Attempt budget reset; delivery is asynchronous." } }, 202), route);
  } catch (err) {
    if (err instanceof DeveloperAdminError) return respond(ctx, request, v1Error(ctx, err.status === 409 ? "conflict" : "validation_error", err.message, err.status), route);
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected redelivery failure.", 500), route);
  }
}
