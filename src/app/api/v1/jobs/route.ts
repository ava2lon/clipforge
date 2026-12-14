import { authenticateDeveloperRequest, requireProjectRole, resolveDeveloperProject, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { DeveloperJobError, submitDeveloperJob } from "@/lib/developer/jobs";
import { pageMeta, parsePagination, isUuid } from "@/lib/developer/policy";
import { getMembership, isMigrationPendingError } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try {
    const url = new URL(request.url);
    const { limit, offset } = parsePagination(url.searchParams);
    const projectId = url.searchParams.get("project_id");
    let projectIds: string[] | null = null;
    if (projectId) {
      if (!isUuid(projectId)) return respond(ctx, request, v1Error(ctx, "validation_error", "project_id must be a UUID.", 422), "/api/v1/jobs");
      const resolved = await resolveDeveloperProject(ctx, projectId);
      if ("response" in resolved) return respond(ctx, request, resolved.response, "/api/v1/jobs");
      projectIds = [projectId];
    } else if (ctx.workspaceId) {
      const { data: projects } = await ctx.admin.from("projects").select("id").eq("workspace_id", ctx.workspaceId).limit(500);
      projectIds = (projects ?? []).map((p: any) => p.id);
    } else {
      const { data: projects } = await ctx.admin.from("projects").select("id").eq("user_id", ctx.userId).limit(500);
      projectIds = (projects ?? []).map((p: any) => p.id);
    }
    if (!projectIds?.length) return respond(ctx, request, v1Json(ctx, { data: { jobs: [] }, meta: pageMeta(limit, offset, 0) }), "/api/v1/jobs");
    const { data, count, error } = await ctx.admin.from("jobs")
      .select("id, project_id, status, progress, stage, worker_node_id, artifact_path, created_at, updated_at", { count: "exact" })
      .in("project_id", projectIds).order("created_at", { ascending: false }).range(offset, offset + limit - 1);
    if (error) {
      if (isMigrationPendingError(error)) return respond(ctx, request, v1Error(ctx, "migration_pending", "Job store is unavailable.", 503, { migration_pending: true }), "/api/v1/jobs");
      return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Could not list jobs.", 503), "/api/v1/jobs");
    }
    const jobs = (data ?? []).map((j: any) => ({ id: j.id, project_id: j.project_id, status: j.status, progress: j.progress, stage: j.stage, worker_job_id: j.worker_node_id ?? null, artifact_persisted: Boolean(j.artifact_path), created_at: j.created_at, updated_at: j.updated_at }));
    return respond(ctx, request, v1Json(ctx, { data: { jobs }, meta: pageMeta(limit, offset, count ?? null) }), "/api/v1/jobs");
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error listing jobs.", 500), "/api/v1/jobs");
  }
}

export async function POST(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try {
    const body: any = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return respond(ctx, request, v1Error(ctx, "validation_error", "Request body must be valid JSON.", 422), "/api/v1/jobs");
    if (!isUuid(body.project_id)) return respond(ctx, request, v1Error(ctx, "validation_error", "project_id (UUID) is required.", 422), "/api/v1/jobs");
    const resolved = await resolveDeveloperProject(ctx, body.project_id);
    if ("response" in resolved) return respond(ctx, request, resolved.response, "/api/v1/jobs");
    if (!requireProjectRole(resolved.access, "editor")) {
      return respond(ctx, request, v1Error(ctx, "forbidden", "Editor access is required to submit jobs.", 403), "/api/v1/jobs");
    }
    const idempotencyKey = request.headers.get("idempotency-key")?.trim() || null;
    if (idempotencyKey && idempotencyKey.length > 512) return respond(ctx, request, v1Error(ctx, "validation_error", "Idempotency-Key must be 512 characters or fewer.", 422), "/api/v1/jobs");
    const result = await submitDeveloperJob(ctx, resolved.project, {
      mediaUrl: body.media_url, storagePath: body.storage_path, clipPrompt: body.clip_prompt,
      aspectRatio: body.aspect_ratio, captionStyle: body.caption_style, captionPosition: body.caption_position,
      audioCleanup: body.audio_cleanup, audience: body.audience, tone: body.tone,
      targetDurationSeconds: body.target_duration_seconds, minClipSeconds: body.min_clip_seconds,
      maxClipSeconds: body.max_clip_seconds, maxClips: body.max_clips,
    }, idempotencyKey);
    return respond(ctx, request, v1Json(ctx, {
      data: {
        job: { id: result.jobId, project_id: body.project_id, status: result.status, worker_job_id: result.workerJobId },
        idempotent_replay: result.idempotentReplay,
      },
    }, result.idempotentReplay ? 200 : 202, result.idempotentReplay ? {} : { Location: `/api/v1/jobs/${result.jobId}` }), "/api/v1/jobs");
  } catch (err) {
    if (err instanceof DeveloperJobError) {
      const code = err.code === "quota_exceeded" ? "quota_exceeded" : err.code;
      return respond(ctx, request, v1Error(ctx, code as never, err.message, err.status), "/api/v1/jobs");
    }
    console.error("Developer job submission failed:", err instanceof Error ? err.message : String(err));
    return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Job submission failed. Retry with the same Idempotency-Key.", 503), "/api/v1/jobs");
  }
}
