import { authenticateDeveloperRequest, migrationPendingV1, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { isMigrationPendingError } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** API usage summary for the authenticated key (counts only, no payloads). */
export async function GET(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/usage";
  try {
    const since24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const since7d = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    const countSince = async (since: string) => {
      const { count, error } = await ctx.admin.from("developer_api_usage")
        .select("id", { count: "exact", head: true }).eq("api_key_id", ctx.apiKeyId).gte("created_at", since);
      if (error) throw error;
      return count ?? 0;
    };
    const [lastHour, lastDay, last7d] = await Promise.all([countSince(new Date(Date.now() - 3600 * 1000).toISOString()), countSince(since24h), countSince(since7d)]);
    const { data: recent, error } = await ctx.admin.from("developer_api_usage")
      .select("method, route, status, correlation_id, created_at").eq("api_key_id", ctx.apiKeyId)
      .order("created_at", { ascending: false }).limit(25);
    if (error) {
      if (isMigrationPendingError(error)) return respond(ctx, request, migrationPendingV1(ctx), route);
      return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Could not load usage.", 503), route);
    }
    return respond(ctx, request, v1Json(ctx, {
      data: {
        api_key_id: ctx.apiKeyId,
        rate_limit_per_minute: ctx.rateLimit,
        requests_last_hour: lastHour, requests_last_24h: lastDay, requests_last_7d: last7d,
        recent: recent ?? [],
        note: "Processing quota is the key owner's ClipForge allocation (shared across keys), enforced at job submission.",
      },
    }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error loading usage.", 500), route);
  }
}
