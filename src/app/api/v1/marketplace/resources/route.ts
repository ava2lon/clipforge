import { authenticateDeveloperRequest, respond, v1Json } from "@/lib/developer/auth";
import { pageMeta, parsePagination } from "@/lib/developer/policy";
import { listResources, submitResource, submitVersion } from "@/lib/marketplace/service";
import { marketplaceFail } from "../_shared";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";
const ROUTE = "/api/v1/marketplace/resources";
export async function GET(request: Request) {
  const authn = await authenticateDeveloperRequest(request); if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try {
    const url = new URL(request.url); const { limit, offset } = parsePagination(url.searchParams);
    const result = await listResources(ctx.admin, { search: url.searchParams.get("search") ?? undefined, category: url.searchParams.get("category") ?? undefined, tag: url.searchParams.get("tag") ?? undefined, pricing: url.searchParams.get("pricing") ?? undefined, sort: url.searchParams.get("sort") ?? undefined, featuredOnly: url.searchParams.get("featured") === "true", limit, offset });
    return respond(ctx, request, v1Json(ctx, { data: { resources: result.resources }, meta: pageMeta(limit, offset, result.total) }), ROUTE);
  } catch (e) { return marketplaceFail(ctx, request, e, ROUTE); }
}
export async function POST(request: Request) {
  const authn = await authenticateDeveloperRequest(request); if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try {
    const body: any = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return respond(ctx, request, (await import("@/lib/developer/auth")).v1Error(ctx, "validation_error", "Request body must be a JSON object.", 422), ROUTE);
    if (body.action === "version") {
      const r = await submitVersion(ctx.admin, { userId: ctx.userId, resourceId: String(body.resource_id ?? ""), version: String(body.version ?? ""), payload: body.payload, changelog: typeof body.changelog === "string" ? body.changelog : undefined });
      return respond(ctx, request, v1Json(ctx, { data: { version: r } }, 201), ROUTE);
    }
    const r = await submitResource(ctx.admin, { userId: ctx.userId, slug: String(body.slug ?? ""), name: String(body.name ?? ""), description: String(body.description ?? ""), category: String(body.category ?? ""), tags: Array.isArray(body.tags) ? body.tags.map(String) : [], pricingModel: String(body.pricing_model ?? ""), priceMinor: body.price_minor ?? null, currency: typeof body.currency === "string" ? body.currency : undefined, license: String(body.license ?? ""), attestation: body.attestation === true });
    return respond(ctx, request, v1Json(ctx, { data: { resource: r } }, 201), ROUTE);
  } catch (e) { return marketplaceFail(ctx, request, e, ROUTE); }
}
