import { authenticateDeveloperRequest, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { pageMeta, parsePagination, isUuid } from "@/lib/developer/policy";
import { getExportPreset } from "@/features/editor/export-presets";
import { getPublishingProvider } from "@/lib/publishing/providers";
import { isValidTimeZone, zonedTimeToUtcIso } from "@/lib/publishing/timezone";
import { PUBLISHING_PROVIDERS, buildIdempotencyKey, type PublishingProvider } from "@/lib/publishing/types";
import { isMigrationPendingError } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/publishing/posts";
  try {
    const url = new URL(request.url);
    const { limit, offset } = parsePagination(url.searchParams);
    const { data, count, error } = await ctx.admin.from("publish_posts")
      .select("*", { count: "exact" }).eq("user_id", ctx.userId)
      .order("created_at", { ascending: false }).range(offset, offset + limit - 1);
    if (error) {
      if (isMigrationPendingError(error)) return respond(ctx, request, v1Error(ctx, "migration_pending", "Publishing store is not installed (apply publishing_phase5.sql).", 503, { migration_pending: true }), route);
      return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Could not list publishing posts.", 503), route);
    }
    return respond(ctx, request, v1Json(ctx, { data: { posts: data ?? [] }, meta: pageMeta(limit, offset, count ?? null) }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error listing posts.", 500), route);
  }
}

/** Create a draft or scheduled publish post. Never publishes immediately:
 *  use POST /publishing/posts/{id} with action=publish explicitly. */
export async function POST(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/publishing/posts";
  try {
    const body: any = await request.json().catch(() => null);
    const jobId = String(body?.job_id ?? "");
    const clipFilename = String(body?.clip_filename ?? "");
    if (!isUuid(jobId)) return respond(ctx, request, v1Error(ctx, "validation_error", "job_id must be a ClipForge job UUID.", 422), route);
    if (!/^clip-\d{2}\.mp4$/.test(clipFilename)) return respond(ctx, request, v1Error(ctx, "validation_error", "clip_filename must be clip-NN.mp4.", 422), route);
    const providerRaw = String(body?.provider ?? "");
    if (!(PUBLISHING_PROVIDERS as readonly string[]).includes(providerRaw)) {
      return respond(ctx, request, v1Error(ctx, "validation_error", `provider must be one of ${PUBLISHING_PROVIDERS.join(", ")}.`, 422), route);
    }
    const provider = providerRaw as PublishingProvider;
    const presetId = typeof body?.preset_id === "string" && body.preset_id ? body.preset_id : null;
    if (presetId && !getExportPreset(presetId)) return respond(ctx, request, v1Error(ctx, "validation_error", "Unknown export preset.", 422), route);
    const mode = body?.mode === "schedule" ? "schedule" : "draft";
    const timezone = String(body?.timezone ?? "UTC");
    if (!isValidTimeZone(timezone)) return respond(ctx, request, v1Error(ctx, "validation_error", "timezone must be an IANA zone such as Africa/Lagos.", 422), route);
    let scheduledAtUtcIso: string | null = null;
    if (mode === "schedule") {
      if (!body?.scheduled_at_local) return respond(ctx, request, v1Error(ctx, "validation_error", "scheduled_at_local is required when mode=schedule.", 422), route);
      try { scheduledAtUtcIso = zonedTimeToUtcIso(String(body.scheduled_at_local), timezone); }
      catch { return respond(ctx, request, v1Error(ctx, "validation_error", "scheduled_at_local must be YYYY-MM-DDTHH:mm.", 422), route); }
      if (new Date(scheduledAtUtcIso).getTime() <= Date.now()) return respond(ctx, request, v1Error(ctx, "validation_error", "scheduled_at_local must be in the future.", 422), route);
    }
    const caption = String(body?.caption ?? "").slice(0, 2200);
    const hashtags: string[] = Array.isArray(body?.hashtags) ? body.hashtags.map((t: unknown) => String(t).trim()).filter(Boolean).slice(0, 30) : [];

    const { data: job } = await ctx.admin.from("jobs").select("id, status, project_id").eq("id", jobId).maybeSingle();
    if (!job) return respond(ctx, request, v1Error(ctx, "not_found", "Job not found.", 404), route);
    const { data: project } = await ctx.admin.from("projects").select("user_id").eq("id", job.project_id).maybeSingle();
    if (!project || project.user_id !== ctx.userId) return respond(ctx, request, v1Error(ctx, "forbidden", "Job does not belong to the API key owner.", 403), route);
    if (String(job.status ?? "").toLowerCase() !== "completed") {
      return respond(ctx, request, v1Error(ctx, "conflict", "Only completed jobs can be published.", 409), route);
    }
    const caps = getPublishingProvider(provider).capabilities();
    if (!caps.oauthConfigured) return respond(ctx, request, v1Error(ctx, "upstream_unavailable", caps.unavailableReason ?? "Provider is not configured.", 503), route);
    const { data: connection } = await ctx.admin.from("oauth_integrations").select("status, is_active")
      .eq("user_id", ctx.userId).eq("provider", provider).maybeSingle();
    if (!connection || connection.is_active === false || connection.status === "needs_reauth") {
      return respond(ctx, request, v1Error(ctx, "conflict", "Connect this provider account before creating a publish post.", 409), route);
    }
    const idempotencyKey = buildIdempotencyKey({ userId: ctx.userId, jobId, clipFilename, provider, presetId, scheduledAtUtcIso });
    const { data: existing } = await ctx.admin.from("publish_posts").select("*").eq("idempotency_key", idempotencyKey).maybeSingle();
    if (existing) return respond(ctx, request, v1Json(ctx, { data: { post: existing, deduplicated: true } }), route);
    const { data: inserted, error: insertError } = await ctx.admin.from("publish_posts").insert({
      user_id: ctx.userId, job_id: jobId, clip_filename: clipFilename, provider, preset_id: presetId,
      caption, hashtags, status: mode === "schedule" ? "scheduled" : "draft",
      scheduled_at: scheduledAtUtcIso, timezone, idempotency_key: idempotencyKey,
    }).select("*").single();
    if (insertError) {
      if (String(insertError.code) === "23505") {
        const { data: raced } = await ctx.admin.from("publish_posts").select("*").eq("idempotency_key", idempotencyKey).maybeSingle();
        if (raced) return respond(ctx, request, v1Json(ctx, { data: { post: raced, deduplicated: true } }), route);
      }
      if (isMigrationPendingError(insertError)) return respond(ctx, request, v1Error(ctx, "migration_pending", "Publishing store is not installed.", 503, { migration_pending: true }), route);
      return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Could not create publish post.", 503), route);
    }
    return respond(ctx, request, v1Json(ctx, { data: { post: inserted } }, 201), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error creating publish post.", 500), route);
  }
}
