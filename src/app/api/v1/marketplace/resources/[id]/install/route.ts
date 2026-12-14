import { authenticateDeveloperRequest, respond, v1Json, v1Error } from "@/lib/developer/auth";
import { installResource } from "@/lib/marketplace/service";
import { marketplaceFail, resolveResourceId } from "../../../_shared";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";
const ROUTE = "/api/v1/marketplace/resources/{id}/install";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authn = await authenticateDeveloperRequest(request); if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try {
    const body: any = await request.json().catch(() => ({}));
    if (body?.workspace_id && ctx.workspaceId && body.workspace_id !== ctx.workspaceId) return respond(ctx, request, v1Error(ctx, "forbidden", "This API key is scoped to a different workspace.", 403), ROUTE);
    const { id } = await params; const decoded = decodeURIComponent(id);
    const resourceId = await resolveResourceId(ctx.admin, decoded);
    if (!resourceId) return respond(ctx, request, v1Error(ctx, "not_found", "Resource not found.", 404), ROUTE);
    // Idempotency: installation is one active row per scope (service re-install is idempotent).
    const installation = await installResource(ctx.admin, { userId: ctx.userId, workspaceId: ctx.workspaceId, resourceId, versionId: typeof body?.version_id === "string" ? body.version_id : undefined });
    return respond(ctx, request, v1Json(ctx, { data: { installation } }, 201), ROUTE);
  } catch (e) { return marketplaceFail(ctx, request, e, ROUTE); }
}
