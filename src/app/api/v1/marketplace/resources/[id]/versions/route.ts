import { authenticateDeveloperRequest, respond, v1Json } from "@/lib/developer/auth";
import { listResourceVersions } from "@/lib/marketplace/service";
import { marketplaceFail } from "../../../_shared";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";
const ROUTE = "/api/v1/marketplace/resources/{id}/versions";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authn = await authenticateDeveloperRequest(request); if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try { const { id } = await params; const versions = await listResourceVersions(ctx.admin, decodeURIComponent(id), { userId: ctx.userId }); return respond(ctx, request, v1Json(ctx, { data: { versions } }), ROUTE); }
  catch (e) { return marketplaceFail(ctx, request, e, ROUTE); }
}
