import { authenticateDeveloperRequest, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { isMigrationPendingError } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Aggregate view over stored publish_posts + performance_snapshots only.
 * Metrics are returned exactly as recorded (with provenance fields);
 * nothing is estimated or fabricated. Unavailable data is reported as
 * unavailable, never as zero.
 */
export async function GET(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/analytics";
  try {
    const { data: posts, error } = await ctx.admin.from("publish_posts")
      .select("id, provider, status, provider_post_id, published_at, created_at")
      .eq("user_id", ctx.userId).order("created_at", { ascending: false }).limit(500);
    if (error) {
      if (isMigrationPendingError(error)) return respond(ctx, request, v1Error(ctx, "migration_pending", "Publishing/analytics store is not installed (apply publishing_phase5.sql).", 503, { migration_pending: true }), route);
      return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Could not load analytics.", 503), route);
    }
    const rows = posts ?? [];
    const byStatus: Record<string, number> = {};
    const byProvider: Record<string, number> = {};
    for (const p of rows as any[]) {
      byStatus[String(p.status)] = (byStatus[String(p.status)] ?? 0) + 1;
      byProvider[String(p.provider)] = (byProvider[String(p.provider)] ?? 0) + 1;
    }
    const publishedIds = (rows as any[]).filter((p) => p.status === "published" && p.provider_post_id).map((p) => p.id);
    let snapshots: any[] = [];
    let snapshotsAvailable = true;
    if (publishedIds.length) {
      const { data, error: snapError } = await ctx.admin.from("performance_snapshots")
        .select("post_id, metric, value, source, retrieved_at").in("post_id", publishedIds)
        .order("retrieved_at", { ascending: false }).limit(1000);
      if (snapError) snapshotsAvailable = false;
      else snapshots = data ?? [];
    }
    const latestByPost: Record<string, any[]> = {};
    for (const s of snapshots) {
      (latestByPost[String(s.post_id)] ??= []).push(s);
    }
    const perPost = (rows as any[]).slice(0, 100).map((p) => ({
      post_id: p.id, provider: p.provider, status: p.status,
      provider_post_id: p.provider_post_id ?? null, published_at: p.published_at ?? null,
      metrics: snapshotsAvailable ? (latestByPost[p.id] ?? null) : null,
      metrics_source: snapshotsAvailable ? "performance_snapshots (provider-reported, see source/retrieved_at per metric)" : "unavailable",
    }));
    return respond(ctx, request, v1Json(ctx, {
      data: {
        source: "publish_posts + performance_snapshots (stored application records)",
        posts_total: rows.length, by_status: byStatus, by_provider: byProvider,
        snapshots_available: snapshotsAvailable, posts: perPost,
      },
    }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error loading analytics.", 500), route);
  }
}
