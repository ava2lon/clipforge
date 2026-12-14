import { authenticateDeveloperRequest, respond, v1Json } from "@/lib/developer/auth";
import { getResourceDetail } from "@/lib/marketplace/service";
import { marketplaceFail } from "../../_shared";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";
const ROUTE = "/api/v1/marketplace/resources/{id}";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authn = await authenticateDeveloperRequest(request); if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try { const { id } = await params; const result = await getResourceDetail(ctx.admin, decodeURIComponent(id), { userId: ctx.userId, workspaceId: ctx.workspaceId }); return respond(ctx, request, v1Json(ctx, { data: result }), ROUTE); }
  catch (e) { return marketplaceFail(ctx, request, e, ROUTE); }
}
