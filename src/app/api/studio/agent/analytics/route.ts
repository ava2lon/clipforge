import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { agentErrorResponse, jsonOk, noStore, parseJsonObject, requireAgentUser } from "../_shared";
import { buildSyncRecords, PREDICT_PLATFORMS } from "@/features/analytics/analytics-adapter";
import {
  ingestStudioAnalyticsRecords,
  listStudioAnalyticsRecords,
} from "@/services/ava2lon-studio";

export async function GET(request: NextRequest) {
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  const platform = request.nextUrl.searchParams.get("platform") || undefined;
  if (platform && !(PREDICT_PLATFORMS as readonly string[]).includes(platform)) {
    return NextResponse.json({ error: "platform must be youtube, tiktok, instagram, or facebook." }, { status: 400, headers: noStore });
  }
  try {
    return jsonOk(await listStudioAnalyticsRecords(auth.userId, platform));
  } catch (error) {
    return agentErrorResponse(error, "Could not list analytics records.");
  }
}

/**
 * Sync: read this user's published posts + latest provider snapshots
 * (Phase 5 stores) and upsert normalized records into the predictive
 * layer. No provider calls are made here and nothing is estimated:
 * posts without snapshots sync nothing.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  const body = await parseJsonObject(request).catch(() => null);
  void body;
  try {
    const admin = createAdminClient();
    const { data: posts, error: postError } = await admin
      .from("publish_posts")
      .select("id, job_id, clip_filename, provider, preset_id, timezone, published_at, provider_post_id")
      .eq("user_id", auth.userId)
      .eq("status", "published")
      .order("published_at", { ascending: false })
      .limit(200);
    if (postError) {
      return NextResponse.json({ error: "Publishing store is not available on this deployment." }, { status: 503, headers: noStore });
    }
    const published = posts ?? [];
    if (published.length === 0) {
      return jsonOk({ accepted: 0, rejected: [], total_stored: 0, synced_posts: 0, note: "No published posts to sync yet." });
    }
    const { data: snapshots, error: snapError } = await admin
      .from("performance_snapshots")
      .select("post_id, provider, metric, value, source, retrieved_at")
      .eq("user_id", auth.userId)
      .in("post_id", published.map((p: any) => p.id))
      .order("retrieved_at", { ascending: false })
      .limit(2000);
    if (snapError) {
      return NextResponse.json({ error: "Performance snapshots are not available on this deployment." }, { status: 503, headers: noStore });
    }
    const records = buildSyncRecords(published as any, (snapshots ?? []) as any);
    if (records.length === 0) {
      return jsonOk({ accepted: 0, rejected: [], total_stored: 0, synced_posts: 0, note: "Published posts exist but no provider snapshots have been retrieved yet." });
    }
    let accepted = 0;
    const rejected: Array<{ index: number; error: string }> = [];
    let totalStored = 0;
    for (let i = 0; i < records.length; i += 500) {
      const chunk = records.slice(i, i + 500);
      const result = await ingestStudioAnalyticsRecords(auth.userId, chunk as unknown as Record<string, unknown>[]);
      accepted += result.accepted;
      for (const r of result.rejected) rejected.push({ index: i + r.index, error: r.error });
      totalStored = result.total_stored;
    }
    return jsonOk({ accepted, rejected, total_stored: totalStored, synced_posts: records.length });
  } catch (error) {
    return agentErrorResponse(error, "Analytics sync failed.");
  }
}
