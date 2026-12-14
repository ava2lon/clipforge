import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PredictivePanel } from "@/features/analytics/predictive-panel";

/**
 * Phase 5 analytics: renders only provider-returned snapshots stored by the
 * publishing cron. A metric with no snapshot row is shown as unavailable,
 * never as zero. Every figure carries its source and retrieval timestamp.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface SnapshotRow {
  post_id: string;
  provider: string;
  metric: string;
  value: number;
  source: string;
  retrieved_at: string;
}

async function evaluateFeedback(records: Record<string, unknown>[]): Promise<any | null> {
  const baseUrl = (process.env.AVA2LON_STUDIO_URL || "https://ava2lon-studio.hf.space").replace(/\/$/, "");
  const apiKey = process.env.AVA2LON_STUDIO_API_KEY;
  if (!apiKey || records.length === 0) return null;
  try {
    const response = await fetch(`${baseUrl}/feedback/evaluate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": apiKey },
      body: JSON.stringify({ records }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

export default async function AnalyticsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  let postsById = new Map<string, any>();
  let latestByPost = new Map<string, Map<string, SnapshotRow>>();
  let feedback: any = null;
  let storeAvailable = true;

  if (user) {
    try {
      const admin = createAdminClient();
      const { data: posts, error: postError } = await admin
        .from("publish_posts")
        .select("*")
        .eq("user_id", user.id)
        .eq("status", "published")
        .order("published_at", { ascending: false })
        .limit(50);
      if (postError) {
        storeAvailable = false;
      } else {
        postsById = new Map((posts ?? []).map((p: any) => [p.id, p]));
        if (postsById.size > 0) {
          const { data: snapshots } = await admin
            .from("performance_snapshots")
            .select("post_id, provider, metric, value, source, retrieved_at")
            .eq("user_id", user.id)
            .in("post_id", [...postsById.keys()])
            .order("retrieved_at", { ascending: false });
          for (const row of (snapshots ?? []) as SnapshotRow[]) {
            let byMetric = latestByPost.get(row.post_id);
            if (!byMetric) {
              byMetric = new Map();
              latestByPost.set(row.post_id, byMetric);
            }
            if (!byMetric.has(row.metric)) byMetric.set(row.metric, row);
          }

          // Feedback overlay: verified snapshots -> backend evaluation.
          const now = Date.now();
          const feedbackRecords: Record<string, unknown>[] = [];
          for (const [postId, byMetric] of latestByPost) {
            const post = postsById.get(postId);
            if (!post?.published_at) continue;
            const numeric = (m: string) => {
              const v = byMetric.get(m)?.value;
              return typeof v === "number" ? v : undefined;
            };
            feedbackRecords.push({
              clip_key: `${post.job_id}/${post.clip_filename}`,
              platform: post.provider,
              views: numeric("views"),
              likes: numeric("likes"),
              comments: numeric("comments"),
              shares: numeric("shares"),
              audience_size: numeric("audience_size"),
              post_age_days: Math.max(0, (now - new Date(post.published_at).getTime()) / 86_400_000),
            });
          }
          feedback = await evaluateFeedback(feedbackRecords);
        }
      }
    } catch {
      storeAvailable = false;
    }
  }

  const publishedPosts = [...postsById.values()];
  const totals = new Map<string, number>();
  for (const byMetric of latestByPost.values()) {
    for (const [metric, row] of byMetric) {
      totals.set(metric, (totals.get(metric) ?? 0) + Number(row.value));
    }
  }
  const adjustments: { clipKey: string; data: any }[] = feedback?.adjustments
    ? Object.entries(feedback.adjustments).map(([clipKey, data]) => ({ clipKey, data }))
    : [];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 px-1">
          <h1 className="font-mono text-xl font-black uppercase tracking-tight text-neutral-100">Analytics</h1>
          <p className="text-xs font-medium text-neutral-400">
            Performance from connected publishing providers. Missing metrics are shown as unavailable, never as zero.
          </p>
        </div>
        <Badge variant="outline" className="border-neutral-700 text-neutral-400">
          {publishedPosts.length > 0 ? `${publishedPosts.length} published post${publishedPosts.length === 1 ? "" : "s"}` : "No provider data"}
        </Badge>
      </header>

      {!storeAvailable && (
        <Card className="border-amber-500/20 bg-amber-500/5">
          <CardContent className="p-5 text-sm text-amber-200">
            The publishing analytics store is not available on this deployment yet. No performance figures are shown.
          </CardContent>
        </Card>
      )}

      {storeAvailable && publishedPosts.length === 0 && (
        <Card className="border-amber-500/20 bg-amber-500/5">
          <CardContent className="flex items-start gap-3 p-5">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-amber-200">No provider analytics yet</p>
              <p className="text-xs leading-relaxed text-neutral-400">
                Publish a clip from <Link href="/dashboard/publishing" className="underline">Publishing</Link> with a
                configured provider, then snapshots will appear here with their source and retrieval time.
                Nothing is estimated in the meantime.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {totals.size > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[...totals.entries()].map(([metric, total]) => (
            <Card key={metric} className="border-neutral-800 bg-neutral-950/40">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs capitalize text-neutral-400">{metric} (latest snapshots)</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold text-neutral-100">{total.toLocaleString()}</p>
                <p className="text-[11px] text-neutral-500">Sum of latest available provider snapshots — not a platform account total.</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {publishedPosts.map((post: any) => {
        const byMetric = latestByPost.get(post.id);
        return (
          <Card key={post.id} className="border-neutral-800 bg-neutral-950/40">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-sm capitalize text-neutral-100">{post.provider}</CardTitle>
                <Badge variant="outline">{post.clip_filename}</Badge>
                {post.published_at && (
                  <span className="text-[11px] text-neutral-500">
                    published {new Date(post.published_at).toLocaleString()}
                  </span>
                )}
              </div>
              <CardDescription className="line-clamp-2 text-xs">{post.caption || "(no caption)"}</CardDescription>
            </CardHeader>
            <CardContent>
              {byMetric && byMetric.size > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {[...byMetric.values()].map((row) => (
                    <span
                      key={row.metric}
                      title={`${row.source} · retrieved ${new Date(row.retrieved_at).toLocaleString()}`}
                      className="rounded-md border border-neutral-800 bg-neutral-900/60 px-2.5 py-1.5 text-xs text-neutral-200"
                    >
                      <span className="capitalize text-neutral-400">{row.metric}:</span>{" "}
                      <strong>{Number(row.value).toLocaleString()}</strong>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-neutral-500">
                  No metrics returned by {post.provider} yet — shown as unavailable, not zero.
                </p>
              )}
            </CardContent>
          </Card>
        );
      })}

      {feedback && adjustments.length > 0 && (
        <Card className="border-neutral-800 bg-neutral-950/40">
          <CardHeader>
            <CardTitle className="text-sm text-neutral-100">Observed performance feedback</CardTitle>
            <CardDescription className="text-xs">
              Separate from the Phase 1 AI score. Adjustments apply only above the minimum mature-post threshold
              ({feedback.config?.min_posts_per_platform} per platform) and are bounded overlays — AI weights never change automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {adjustments.map(({ clipKey, data }) => (
              <div key={clipKey} className="rounded-md border border-neutral-800 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-neutral-200">{clipKey}</span>
                  <Badge variant={data.adjustment > 0 ? "secondary" : data.adjustment < 0 ? "destructive" : "outline"}>
                    {data.adjustment > 0 ? "+" : ""}{data.adjustment} adjustment
                  </Badge>
                  {data.observed_performance_index != null && (
                    <span className="text-[11px] text-neutral-500">observed index {data.observed_performance_index}/100</span>
                  )}
                </div>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-neutral-500">
                  {(data.explanations ?? []).map((text: string, i: number) => <li key={i}>{text}</li>)}
                </ul>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <PredictivePanel />
    </div>
  );
}
