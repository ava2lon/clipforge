import { authenticateDeveloperRequest, respond, v1Json } from "@/lib/developer/auth";
import { pageMeta, parsePagination } from "@/lib/developer/policy";
import { listInstallations } from "@/lib/marketplace/service";
import { marketplaceFail } from "../_shared";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";
const ROUTE = "/api/v1/marketplace/installations";
export async function GET(request: Request) {
  const authn = await authenticateDeveloperRequest(request); if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try {
    const url = new URL(request.url); const { limit, offset } = parsePagination(url.searchParams);
    const all = await listInstallations(ctx.admin, { userId: ctx.userId, workspaceId: ctx.workspaceId });
    return respond(ctx, request, v1Json(ctx, { data: { installations: all.slice(offset, offset + limit) }, meta: pageMeta(limit, offset, all.length) }), ROUTE);
  } catch (e) { return marketplaceFail(ctx, request, e, ROUTE); }
}
