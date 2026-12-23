import "server-only";

/**
 * Publishing service (Phase 5): post lifecycle, token freshness, provider
 * dispatch, idempotent claims, insights ingestion. Server-side only —
 * uses the Supabase service-role client; tokens never leave this module.
 * Publishing claims are atomic status-guarded updates, so the cron tick
 * and an immediate user publish cannot double-post the same row.
 */
import { createAdminClient } from "@/lib/supabase/admin";
import { getStudioClip, getStudioManifest } from "@/services/ava2lon-studio";
import { getExportPreset } from "@/features/editor/export-presets";
import { emitDeveloperEventBestEffort } from "@/lib/developer/events";
import {
  ProviderApiError,
  getPublishingProvider,
  removePublishingMedia,
  signPublishingMedia,
} from "./providers";
import {
  canTransition,
  isRetryablePublishFailure,
  type PublishFailureCategory,
  type PublishPostStatus,
  type PublishingProvider,
} from "./types";

const MAX_PUBLISH_ATTEMPTS = 3;

export class PublishError extends Error {
  readonly category: PublishFailureCategory;
  constructor(message: string, category: PublishFailureCategory) {
    super(message);
    this.name = "PublishError";
    this.category = category;
  }
}

type Row = Record<string, any>;

async function resolveWorkerJobId(admin: ReturnType<typeof createAdminClient>, jobUuid: string): Promise<string> {
  const { data: job } = await admin
    .from("jobs")
    .select("worker_node_id")
    .eq("id", jobUuid)
    .maybeSingle();
  if (job?.worker_node_id) return String(job.worker_node_id);
  const { data: reservation } = await admin
    .from("studio_usage_reservations")
    .select("worker_node_id")
    .eq("job_id", jobUuid)
    .maybeSingle();
  if (reservation?.worker_node_id) return String(reservation.worker_node_id);
  return jobUuid.replace(/-/g, "");
}

export async function getFreshAccessToken(
  userId: string,
  provider: PublishingProvider,
): Promise<string> {
  const admin = createAdminClient();
  const { data: connection, error } = await admin
    .from("oauth_integrations")
    .select("*")
    .eq("user_id", userId)
    .eq("provider", provider)
    .maybeSingle();
  if (error || !connection) {
    throw new PublishError("No connected account for this provider. Connect the account first.", "needs_reauth");
  }
  if (connection.status === "needs_reauth" || connection.is_active === false) {
    throw new PublishError("This connection needs to be reauthorized before publishing.", "needs_reauth");
  }
  const expiresAt = connection.token_expires_at ? new Date(connection.token_expires_at).getTime() : null;
  const expiringSoon = expiresAt != null && expiresAt - Date.now() < 5 * 60 * 1000;
  if (!expiringSoon) return String(connection.access_token);
  if (!connection.refresh_token) {
    throw new PublishError("Access token expired and no refresh token is stored. Reconnect the account.", "needs_reauth");
  }
  try {
    const client = getPublishingProvider(provider);
    const refreshed = await client.refreshAccessToken(String(connection.refresh_token));
    await admin
      .from("oauth_integrations")
      .update({
        access_token: refreshed.accessToken,
        refresh_token: refreshed.refreshToken ?? connection.refresh_token,
        token_expires_at: refreshed.expiresAt,
        status: "connected",
        is_active: true,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", userId)
      .eq("provider", provider);
    return refreshed.accessToken;
  } catch (err) {
    await admin
      .from("oauth_integrations")
      .update({ status: "needs_reauth", is_active: false, updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("provider", provider);
    throw new PublishError("Token refresh failed; reconnect the account to continue.", "needs_reauth");
  }
}

async function transitionPost(
  postId: string,
  from: PublishPostStatus[],
  patch: Row,
): Promise<boolean> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("publish_posts")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", postId)
    .in("status", from)
    .select("id");
  return !error && Array.isArray(data) && data.length === 1;
}

function categorizeError(err: unknown): { category: PublishFailureCategory; message: string } {
  if (err instanceof PublishError) return { category: err.category, message: err.message };
  if (err instanceof ProviderApiError) return { category: err.category, message: err.message };
  const name = (err as { name?: string })?.name ?? "";
  if (name === "ProviderNotConfiguredError") return { category: "provider_not_configured", message: (err as Error).message };
  if (name === "ProviderCapabilityError") return { category: "permanent", message: (err as Error).message };
  // Uncategorized errors (including lost provider responses) may or may not
  // have reached the provider: never auto-retry them blindly.
  return { category: "unknown_outcome", message: err instanceof Error ? err.message : "Unexpected publishing error." };
}

/** Claim a post (atomic) and publish it. Returns the resulting status. */
export async function publishPostById(postId: string): Promise<PublishPostStatus> {
  const admin = createAdminClient();
  const { data: post, error } = await admin.from("publish_posts").select("*").eq("id", postId).maybeSingle();
  if (error || !post) throw new PublishError("Publish post not found.", "permanent");
  const attempt = Number(post.attempt_count ?? 0);
  if (attempt >= MAX_PUBLISH_ATTEMPTS) {
    throw new PublishError("This post reached the maximum publish attempts.", "permanent");
  }
  const fromStatuses = (["draft", "scheduled", "queued", "failed"] as PublishPostStatus[]).filter((s) =>
    canTransition(s, "publishing"),
  );
  const claimed = await transitionPost(postId, fromStatuses, {
    status: "publishing",
    attempt_count: attempt + 1,
    failure_category: null,
    failure_reason: null,
  });
  if (!claimed) {
    throw new PublishError("This post is already being published or cannot be published from its current status.", "permanent");
  }
  const provider = post.provider as PublishingProvider;
  const client = getPublishingProvider(provider);
  const caps = client.capabilities();
  const isMetaProvider = provider === "instagram" || provider === "facebook";
  let mediaUrl: string | undefined;
  try {
    if (!caps.publishingSupported) {
      throw new PublishError(caps.unavailableReason ?? `${provider} publishing is not available.`, "provider_not_configured");
    }
    const preset = post.preset_id ? getExportPreset(String(post.preset_id)) : undefined;
    const workerJobId = await resolveWorkerJobId(admin, String(post.job_id));
    if (preset) {
      const manifest = await getStudioManifest(workerJobId);
      const clip = (manifest.clips ?? []).find((c: any) => c.name === post.clip_filename);
      if (!clip) throw new PublishError("Clip is not part of the source job manifest.", "invalid_media");
      const duration = Number(clip.duration ?? 0);
      if (preset.maxDurationSeconds != null && duration > preset.maxDurationSeconds) {
        throw new PublishError(
          `Clip duration ${duration.toFixed(1)}s exceeds the ${preset.label} preset maximum of ${preset.maxDurationSeconds}s.`,
          "invalid_media",
        );
      }
    }
    const accessToken = await getFreshAccessToken(String(post.user_id), provider);
    const clipResponse = await getStudioClip(workerJobId, String(post.clip_filename));
    if (!clipResponse.ok) {
      throw new PublishError(`Clip file could not be loaded from the renderer (HTTP ${clipResponse.status}).`, "provider_error");
    }
    const video = Buffer.from(await clipResponse.arrayBuffer());
    if (video.byteLength === 0) throw new PublishError("Clip file is empty.", "invalid_media");
    if (preset?.maxFileBytes != null && video.byteLength > preset.maxFileBytes) {
      throw new PublishError("Clip file exceeds the preset maximum file size.", "invalid_media");
    }

    // Meta platforms require a publicly reachable media URL. Rendered clips live
    // in private storage, so issue a short-lived signed delivery URL and remove
    // the temporary artifact once the publish attempt reaches a terminal state.
    let mediaUrl: string | undefined;
    if (isMetaProvider) {
      mediaUrl = await signPublishingMedia(String(post.user_id), String(post.job_id), String(post.clip_filename), video);
    }

    let mediaInput: any = {
      accessToken,
      title: String(post.caption ?? "").slice(0, 100) || "ClipForge clip",
      description: String(post.caption ?? ""),
      hashtags: Array.isArray(post.hashtags) ? post.hashtags : [],
      privacyStatus: "private",
    };
    if (isMetaProvider) {
      mediaInput.videoUrl = mediaUrl;
    } else {
      mediaInput.video = video;
    }

    const result = await client.publishVideo(mediaInput);
    const finished = await transitionPost(postId, ["publishing"], {
      status: "published",
      provider_post_id: result.providerPostId,
      published_at: new Date().toISOString(),
    });
    if (!finished) throw new PublishError("Post state changed unexpectedly while publishing.", "unknown_outcome");
    await emitDeveloperEventBestEffort({
      userId: String(post.user_id), type: "publishing.completed", projectId: null,
      resourceType: "publish_post", resourceId: postId, status: "published",
      payload: { post_id: postId, provider: String(post.provider), provider_post_id: result.providerPostId, job_id: String(post.job_id) },
      dedupeKey: `publishing.published:${postId}`,
    });
    if (isMetaProvider && mediaUrl) await removePublishingMedia(String(post.user_id), String(post.job_id), String(post.clip_filename));
    return "published";
  } catch (err) {
    if (isMetaProvider && mediaUrl) await removePublishingMedia(String(post.user_id), String(post.job_id), String(post.clip_filename));
    const { category, message } = categorizeError(err);
    await transitionPost(postId, ["publishing"], {
      status: "failed",
      failure_category: category,
      failure_reason: message.slice(0, 1000),
    });
    await emitDeveloperEventBestEffort({
      userId: String(post.user_id), type: "publishing.failed", projectId: null,
      resourceType: "publish_post", resourceId: postId, status: "failed",
      payload: { post_id: postId, provider: String(post.provider), job_id: String(post.job_id), failure_category: category },
      dedupeKey: `publishing.failed:${postId}:${attempt + 1}`,
    });
    return "failed";
  }
}

export async function cancelPostById(postId: string): Promise<boolean> {
  const admin = createAdminClient();
  const { data: post } = await admin.from("publish_posts").select("status").eq("id", postId).maybeSingle();
  if (!post) return false;
  return transitionPost(postId, ["draft", "scheduled", "queued"], { status: "cancelled" });
}

export async function retryPostById(postId: string, confirmUnknownOutcome = false): Promise<PublishPostStatus> {
  const admin = createAdminClient();
  const { data: post } = await admin.from("publish_posts").select("*").eq("id", postId).maybeSingle();
  if (!post) throw new PublishError("Publish post not found.", "permanent");
  if (post.status !== "failed") throw new PublishError("Only failed posts can be retried.", "permanent");
  const category = String(post.failure_category ?? "");
  const retryable = isRetryablePublishFailure(category);
  if (!retryable && !(confirmUnknownOutcome && category === "unknown_outcome")) {
    throw new PublishError(
      "This failure is not safely retryable. If you are certain the provider did not receive the post, retry with confirmation.",
      "permanent",
    );
  }
  return publishPostById(postId);
}

/** Cron tick: publish due scheduled posts, bounded per invocation. */
export async function processDueScheduledPosts(limit = 5): Promise<{ published: number; failed: number; skipped: number }> {
  const admin = createAdminClient();
  const nowIso = new Date().toISOString();
  const { data: due } = await admin
    .from("publish_posts")
    .select("id")
    .in("status", ["scheduled", "queued"])
    .lte("scheduled_at", nowIso)
    .order("scheduled_at", { ascending: true })
    .limit(limit);
  let published = 0, failed = 0, skipped = 0;
  for (const row of due ?? []) {
    try {
      const status = await publishPostById(String(row.id));
      if (status === "published") published += 1; else failed += 1;
    } catch {
      skipped += 1;
    }
  }
  return { published, failed, skipped };
}

/** Refresh insights snapshots for recently published posts, bounded. */
export async function refreshInsightsBatch(limit = 10): Promise<{ refreshed: number; posts: number }> {
  const admin = createAdminClient();
  const since = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
  const { data: posts } = await admin
    .from("publish_posts")
    .select("*")
    .eq("status", "published")
    .not("provider_post_id", "is", null)
    .limit(limit * 2);
  let refreshedRows = 0;
  let refreshedPosts = 0;
  for (const post of posts ?? []) {
    if (refreshedPosts >= limit) break;
    const { data: recent } = await admin
      .from("performance_snapshots")
      .select("id")
      .eq("post_id", post.id)
      .gte("retrieved_at", since)
      .limit(1);
    if (recent && recent.length > 0) continue;
    const provider = post.provider as PublishingProvider;
    const client = getPublishingProvider(provider);
    if (!client.capabilities().insightsSupported) continue;
    try {
      const accessToken = await getFreshAccessToken(String(post.user_id), provider);
      const snapshots = await client.fetchInsights(accessToken, String(post.provider_post_id));
      if (snapshots.length === 0) continue;
      const { error } = await admin.from("performance_snapshots").insert(
        snapshots.map((s) => ({
          post_id: post.id,
          user_id: post.user_id,
          provider,
          metric: s.metric,
          value: s.value,
          source: s.source,
          retrieved_at: s.retrievedAt,
        })),
      );
      if (!error) {
        refreshedRows += snapshots.length;
        refreshedPosts += 1;
        await emitDeveloperEventBestEffort({
          userId: String(post.user_id), type: "analytics.updated", projectId: null,
          resourceType: "publish_post", resourceId: String(post.id), status: "updated",
          payload: { post_id: String(post.id), provider: String(post.provider), metrics: snapshots.map((s: any) => ({ metric: s.metric, value: s.value, source: s.source, retrieved_at: s.retrievedAt })) },
          dedupeKey: `analytics.updated:${post.id}:${snapshots[0]?.retrievedAt ?? "batch"}`,
        });
      }
    } catch {
      // Insights failures never alter published status; next tick retries.
      continue;
    }
  }
  return { refreshed: refreshedRows, posts: refreshedPosts };
}
