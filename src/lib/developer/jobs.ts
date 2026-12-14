import "server-only";

/**
 * Developer job submission + status synchronisation (Phase 12).
 *
 * Mirrors the canonical UI path in /api/studio/jobs: deterministic worker ID
 * from the Supabase job UUID, quota reservation against the submitting user
 * before worker submission, ambiguous-acceptance recovery via the
 * deterministic ID, and terminal-state persistence + quota settlement on
 * owner polls (the usage reconciler cron remains the backstop, exactly as
 * for UI-submitted jobs). This is orchestration glue only — all processing
 * stays in the existing worker pipeline.
 */
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ProjectRow } from "@/lib/workspaces/access";
import { downloadStudioJob, getStudioJob, getStudioManifest, submitAutoClipJob } from "@/services/ava2lon-studio";
import type { DeveloperContext } from "./auth";
import { emitDeveloperEventBestEffort } from "./events";
import { deterministicUuid, sha256Hex } from "./crypto";
import { assertCanSubmitJob, meterJobSettlement, BillingError, recordUsageEvent } from "@/lib/billing/service";

type Admin = ReturnType<typeof createAdminClient>;
const SOURCE_BUCKET = "source-ingestion-buffers";
const SOURCE_URL_TTL_SECONDS = 6 * 60 * 60;

export class DeveloperJobError extends Error {
  readonly status: number;
  readonly code: "validation_error" | "quota_exceeded" | "upstream_unavailable" | "conflict" | "not_found";
  constructor(message: string, status: number, code: DeveloperJobError["code"]) {
    super(message); this.status = status; this.code = code;
  }
}

export type DeveloperJobInput = {
  mediaUrl?: string;
  storagePath?: string;
  clipPrompt?: string;
  aspectRatio?: string;
  captionStyle?: string;
  captionPosition?: string;
  audioCleanup?: boolean;
  audience?: string;
  tone?: string;
  targetDurationSeconds?: number;
  minClipSeconds?: number;
  maxClipSeconds?: number;
  maxClips?: number;
};

export function validateDeveloperJobInput(body: DeveloperJobInput): void {
  if (body.mediaUrl !== undefined && typeof body.mediaUrl !== "string") throw new DeveloperJobError("media_url must be a string.", 422, "validation_error");
  if (body.mediaUrl && body.mediaUrl.length > 2048) throw new DeveloperJobError("media_url must be 2,048 characters or fewer.", 422, "validation_error");
  if (body.mediaUrl) {
    try {
      const parsed = new URL(body.mediaUrl);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash) {
        throw new DeveloperJobError("media_url must be HTTPS without credentials or fragments.", 422, "validation_error");
      }
    } catch (err) {
      if (err instanceof DeveloperJobError) throw err;
      throw new DeveloperJobError("media_url must be a valid HTTPS URL.", 422, "validation_error");
    }
  }
  if (body.clipPrompt && body.clipPrompt.length > 500) throw new DeveloperJobError("clip_prompt must be 500 characters or fewer.", 422, "validation_error");
  if (body.aspectRatio !== undefined && !["9:16", "1:1", "16:9"].includes(body.aspectRatio)) throw new DeveloperJobError("aspect_ratio must be 9:16, 1:1, or 16:9.", 422, "validation_error");
  if (body.captionStyle !== undefined && !["karaoke", "bold", "minimal"].includes(body.captionStyle)) throw new DeveloperJobError("caption_style must be karaoke, bold, or minimal.", 422, "validation_error");
  if (body.captionPosition !== undefined && !["top", "center", "bottom"].includes(body.captionPosition)) throw new DeveloperJobError("caption_position must be top, center, or bottom.", 422, "validation_error");
  if (body.audience !== undefined && !["entrepreneurs", "business_professionals", "students", "creators", "technology", "entertainment"].includes(body.audience)) throw new DeveloperJobError("audience is not supported.", 422, "validation_error");
  if (body.tone !== undefined && !["informative", "entertaining", "motivational", "neutral"].includes(body.tone)) throw new DeveloperJobError("tone is not supported.", 422, "validation_error");
  for (const [field, value] of [["target_duration_seconds", body.targetDurationSeconds], ["min_clip_seconds", body.minClipSeconds], ["max_clip_seconds", body.maxClipSeconds]] as const) {
    if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 600)) {
      throw new DeveloperJobError(`${field} must be between 0 and 600 seconds.`, 422, "validation_error");
    }
  }
  if (body.minClipSeconds !== undefined && body.maxClipSeconds !== undefined && body.minClipSeconds >= body.maxClipSeconds) {
    throw new DeveloperJobError("min_clip_seconds must be less than max_clip_seconds.", 422, "validation_error");
  }
  if (body.maxClips !== undefined && (!Number.isInteger(body.maxClips) || body.maxClips < 1 || body.maxClips > 20)) {
    throw new DeveloperJobError("max_clips must be between 1 and 20.", 422, "validation_error");
  }
}

async function resolveSourceUrl(ctx: DeveloperContext, project: ProjectRow, body: DeveloperJobInput): Promise<string> {
  if (body.mediaUrl) return body.mediaUrl;
  let storagePath = body.storagePath?.trim() || (((project as any).storage_path as string | null) ?? "");
  if (!storagePath) throw new DeveloperJobError("This project has no uploaded source video; provide media_url or storage_path, or upload via POST /api/v1/sources/upload-url and create the job with its storage_path.", 422, "validation_error");
  if (storagePath.includes("..") || storagePath.includes("\\")) throw new DeveloperJobError("Invalid storage_path.", 422, "validation_error");
  const ownerPrefix = `${ctx.userId}/${project.id}/`;
  const workspacePrefix = project.workspace_id ? `workspaces/${project.workspace_id}/` : null;
  const isProjectSource = storagePath === ((project as any).storage_path ?? null);
  if (!isProjectSource && !storagePath.startsWith(ownerPrefix) && !(workspacePrefix && storagePath.startsWith(workspacePrefix))) {
    throw new DeveloperJobError("storage_path does not belong to this project.", 422, "validation_error");
  }
  const { data: signed, error } = await ctx.admin.storage.from(SOURCE_BUCKET).createSignedUrl(storagePath, SOURCE_URL_TTL_SECONDS);
  if (error || !signed?.signedUrl) throw new DeveloperJobError("Could not create a temporary source-video URL.", 503, "upstream_unavailable");
  return signed.signedUrl;
}

export async function submitDeveloperJob(
  ctx: DeveloperContext,
  project: ProjectRow,
  body: DeveloperJobInput,
  idempotencyKey: string | null,
): Promise<{ jobId: string; workerJobId: string | null; status: string; idempotentReplay: boolean }> {
  validateDeveloperJobInput(body);
  const admin = ctx.admin;
  const jobId = idempotencyKey
    ? deterministicUuid(`clipforge-dev-job:${ctx.userId}:${sha256Hex(idempotencyKey)}`)
    : randomUUID();

  const { data: existing, error: existingError } = await admin.from("jobs")
    .select("id, project_id, status, worker_node_id").eq("id", jobId).maybeSingle();
  if (existingError) throw new DeveloperJobError("Could not verify the submission request. Retry safely with the same Idempotency-Key.", 503, "upstream_unavailable");
  if (existing) {
    if (existing.project_id !== project.id) throw new DeveloperJobError("This Idempotency-Key is already associated with another project.", 409, "conflict");
    return { jobId: existing.id, workerJobId: existing.worker_node_id ?? null, status: String(existing.status ?? "processing"), idempotentReplay: true };
  }

  try { await assertCanSubmitJob(admin, { userId: ctx.userId, workspaceId: (project as any).workspace_id ?? ctx.workspaceId ?? null }); }
  catch (error) {
    if (error instanceof BillingError) throw new DeveloperJobError(error.message, error.status, error.status === 402 ? "quota_exceeded" : error.status === 409 ? "conflict" : "validation_error");
    throw error;
  }
  const sourceUrl = await resolveSourceUrl(ctx, project, body);

  const { data: job, error: insertError } = await admin.from("jobs").insert({
    id: jobId, project_id: project.id, status: "queued", progress: 0,
    stage: "Submitting source to Ava2lon Studio", eta_seconds: null, worker_node_id: null,
  }).select("id").single();
  if (insertError || !job) {
    if (insertError?.code === "23505") {
      const { data: replayed } = await admin.from("jobs").select("id, project_id, status, worker_node_id").eq("id", jobId).maybeSingle();
      if (replayed && replayed.project_id === project.id) {
        return { jobId: replayed.id, workerJobId: replayed.worker_node_id ?? null, status: String(replayed.status ?? "processing"), idempotentReplay: true };
      }
      if (replayed) throw new DeveloperJobError("This Idempotency-Key is already associated with another project.", 409, "conflict");
    }
    throw new DeveloperJobError("Could not create a job record. Retry with the same Idempotency-Key.", 500, "upstream_unavailable");
  }

  if (idempotencyKey) {
    await admin.from("developer_idempotency_keys").insert({
      user_id: ctx.userId, workspace_id: ctx.workspaceId,
      idempotency_key_hash: sha256Hex(idempotencyKey), endpoint: "POST /api/v1/jobs",
      resource_type: "job", resource_id: jobId,
    }).then(undefined, () => undefined);
  }

  let reservedMinutes: number | null = null;
  let reservationError: string | null = null;
  try {
    const reservation = await admin.rpc("reserve_clipforge_job_quota", { p_user_id: ctx.userId, p_job_id: jobId });
    reservationError = reservation.error?.message ?? null;
    if (!reservationError && typeof reservation.data === "number") reservedMinutes = reservation.data;
    else if (!reservationError) reservationError = "Quota reservation returned no allocation.";
  } catch (err) {
    reservationError = err instanceof Error ? err.message : "Quota reservation request failed.";
  }
  if (reservationError || reservedMinutes === null) {
    try {
      await admin.rpc("settle_clipforge_job_quota", { p_user_id: ctx.userId, p_job_id: jobId, p_source_duration_seconds: null, p_completed: false });
    } catch { /* idempotent release; reconciler backstops */ }
    await admin.from("jobs").delete().eq("id", jobId);
    if (reservationError?.includes("USAGE_QUOTA_EXCEEDED")) {
      throw new DeveloperJobError("Your processing allocation is exhausted.", 402, "quota_exceeded");
    }
    throw new DeveloperJobError("Could not reserve processing quota. Please retry.", 503, "upstream_unavailable");
  }

  const expectedWorkerId = jobId.replace(/-/g, "");
  try {
    await admin.from("studio_usage_reservations")
      .update({ worker_node_id: expectedWorkerId, updated_at: new Date().toISOString() })
      .eq("job_id", jobId).eq("user_id", ctx.userId).eq("state", "RESERVED");
  } catch { /* prelink is a recovery aid; deterministic ID still applies */ }

  await recordUsageEvent(admin, { userId: ctx.userId, workspaceId: project.workspace_id ?? ctx.workspaceId ?? null, jobId, kind: "processing_reserved", minutes: reservedMinutes ?? 0, dedupeKey: `reserve:${jobId}` });
  const workspaceId = ctx.workspaceId ?? project.workspace_id ?? null;
  try {
    const studioJob = await submitAutoClipJob(
      sourceUrl, body.clipPrompt?.trim() || undefined, body.aspectRatio ?? "9:16",
      (body.captionStyle ?? "karaoke") as "karaoke" | "bold" | "minimal",
      (body.captionPosition ?? "bottom") as "top" | "center" | "bottom",
      body.audioCleanup ?? true, "none", 0.5, [],
      reservedMinutes > 0 ? reservedMinutes * 60 : undefined,
      expectedWorkerId,
      {
        targetDurationSeconds: body.targetDurationSeconds, minClipSeconds: body.minClipSeconds,
        maxClipSeconds: body.maxClipSeconds, maxClips: body.maxClips,
        audience: body.audience as never, tone: body.tone as never,
      },
    );
    await admin.from("studio_usage_reservations")
      .update({ worker_node_id: studioJob.job_id, updated_at: new Date().toISOString() })
      .eq("job_id", jobId).eq("user_id", ctx.userId).eq("state", "RESERVED");
    await admin.from("jobs").update({ worker_node_id: studioJob.job_id, status: "processing", progress: 5, stage: "Queued in Ava2lon Studio" }).eq("id", jobId);
    await emitDeveloperEventBestEffort({
      userId: ctx.userId, workspaceId, type: "source.received", projectId: project.id,
      resourceType: "job", resourceId: jobId, status: "processing", correlationId: ctx.correlationId,
      payload: { job_id: jobId, worker_job_id: studioJob.job_id }, dedupeKey: `source:${jobId}`,
    });
    await emitDeveloperEventBestEffort({
      userId: ctx.userId, workspaceId, type: "job.created", projectId: project.id,
      resourceType: "job", resourceId: jobId, status: "processing", correlationId: ctx.correlationId,
      payload: { job_id: jobId, worker_job_id: studioJob.job_id }, dedupeKey: `job.created:${jobId}`,
    });
    return { jobId, workerJobId: studioJob.job_id, status: "processing", idempotentReplay: false };
  } catch (error) {
    // Ambiguous acceptance: recover via the deterministic worker ID before
    // ever releasing the reservation (mirrors the UI submission path).
    try {
      const recovered = await getStudioJob(expectedWorkerId);
      await admin.from("studio_usage_reservations")
        .update({ worker_node_id: recovered.job_id, updated_at: new Date().toISOString() })
        .eq("job_id", jobId).eq("user_id", ctx.userId);
      await admin.from("jobs").update({ worker_node_id: recovered.job_id }).eq("id", jobId);
      const state = String(recovered.state || "PENDING").toUpperCase();
      await emitDeveloperEventBestEffort({
        userId: ctx.userId, workspaceId, type: "job.created", projectId: project.id,
        resourceType: "job", resourceId: jobId, status: "processing", correlationId: ctx.correlationId,
        payload: { job_id: jobId, worker_job_id: recovered.job_id, recovered: true }, dedupeKey: `job.created:${jobId}`,
      });
      return {
        jobId, workerJobId: recovered.job_id,
        status: state === "COMPLETED" ? "completed" : state === "FAILED" || state === "CANCELLED" ? "failed" : "processing",
        idempotentReplay: false,
      };
    } catch (recoveryError) {
      const message = recoveryError instanceof Error ? recoveryError.message : String(recoveryError);
      const statusMatch = message.match(/HTTP (\d{3})/);
      const httpStatus = statusMatch ? Number(statusMatch[1]) : null;
      const definitiveNoJob =
        (httpStatus !== null && httpStatus >= 400 && httpStatus < 500 && ![408, 409, 425, 429].includes(httpStatus)) ||
        /API_KEY is not configured|URL must use HTTPS/.test(message);
      if (!definitiveNoJob) {
        // Still ambiguous: keep the reservation; status sync/reconciler repair.
        return { jobId, workerJobId: expectedWorkerId, status: "processing", idempotentReplay: false };
      }
      console.error("Studio definitively did not create the developer-submitted job:", message);
    }
    try {
      await admin.rpc("settle_clipforge_job_quota", { p_user_id: ctx.userId, p_job_id: jobId, p_source_duration_seconds: null, p_completed: false });
    } catch { /* reconciler backstops */ }
    await admin.from("jobs").update({ status: "failed", progress: 100, stage: "Ava2lon Studio submission failed" }).eq("id", jobId);
    throw new DeveloperJobError(error instanceof Error ? error.message : "Studio submission failed.", 502, "upstream_unavailable");
  }
}

/** Sync one job row from the worker (owner-only artifact persistence +
 *  settlement, mirroring the UI poll; terminal events are deduped). */
export async function syncDeveloperJob(
  ctx: DeveloperContext,
  project: ProjectRow,
  job: Record<string, any>,
  isOwner: boolean,
): Promise<Record<string, any>> {
  const admin = ctx.admin;
  let workerNodeId: string | null = job.worker_node_id ?? null;
  if (!workerNodeId) {
    let query = admin.from("studio_usage_reservations").select("worker_node_id, state").eq("job_id", job.id);
    if (isOwner) query = query.eq("user_id", ctx.userId);
    const { data: reservation } = await query.maybeSingle();
    workerNodeId = reservation?.state && reservation.state !== "RELEASED"
      ? (reservation.worker_node_id ?? String(job.id).replace(/-/g, ""))
      : null;
  }
  const base: Record<string, any> = {
    id: job.id, project_id: job.project_id, status: job.status, progress: job.progress,
    stage: job.stage, worker_job_id: workerNodeId, artifact_persisted: Boolean(job.artifact_path),
    created_at: job.created_at, updated_at: job.updated_at,
  };
  if (!workerNodeId) return base;
  let remote: Awaited<ReturnType<typeof getStudioJob>>;
  try { remote = await getStudioJob(workerNodeId); }
  catch { return { ...base, worker_state: "unreachable" }; }

  const state = String(remote.state || "PENDING").toUpperCase();
  const status = state === "COMPLETED" ? "completed" : state === "FAILED" || state === "CANCELLED" ? "failed" : state === "PENDING" ? "queued" : "processing";
  const metrics = remote.metrics || {};
  let sourceDurationSeconds = typeof metrics.source_duration_seconds === "number" && Number.isFinite(metrics.source_duration_seconds) ? metrics.source_duration_seconds : null;
  if (status === "completed" && sourceDurationSeconds === null) {
    try {
      const manifest = await getStudioManifest(workerNodeId);
      if (Number.isFinite(manifest.source_duration_seconds) && manifest.source_duration_seconds > 0) sourceDurationSeconds = manifest.source_duration_seconds;
    } catch { /* settlement waits for a readable duration; reconciler retries */ }
  }
  const reportedProgress = typeof metrics.progress === "number" ? metrics.progress : undefined;
  const progress = status === "completed" || status === "failed" ? 100 : reportedProgress ?? (status === "queued" ? 0 : Math.max(job.progress || 0, 5));
  const stage = status === "completed" ? "Clips ready"
    : status === "failed" ? (remote.failure_reason || "Studio processing failed")
    : typeof metrics.stage === "string" ? metrics.stage
    : state === "PENDING" ? "Waiting in Ava2lon Studio queue" : "Processing in Ava2lon Studio";

  const workspaceId = ctx.workspaceId ?? project.workspace_id ?? null;
  if (status === "processing" || status === "queued") {
    await emitDeveloperEventBestEffort({
      userId: ctx.userId, workspaceId, type: "job.started", projectId: project.id,
      resourceType: "job", resourceId: job.id, status,
      correlationId: ctx.correlationId,
      payload: { job_id: job.id, worker_job_id: workerNodeId },
      dedupeKey: `job.started:${job.id}`,
    });
  }
  if (status === "completed" || status === "failed") {
    await emitDeveloperEventBestEffort({
      userId: ctx.userId, workspaceId, type: status === "completed" ? "job.completed" : "job.failed",
      projectId: project.id, resourceType: "job", resourceId: job.id, status,
      correlationId: ctx.correlationId,
      payload: { job_id: job.id, worker_job_id: workerNodeId, failure_reason: status === "failed" ? (remote.failure_reason ?? null) : undefined },
      dedupeKey: `job.${status}:${job.id}`,
    });
    if (status === "completed") {
      await emitDeveloperEventBestEffort({
        userId: ctx.userId, workspaceId, type: "clips.generated", projectId: project.id,
        resourceType: "job", resourceId: job.id, status,
        correlationId: ctx.correlationId,
        payload: { job_id: job.id, worker_job_id: workerNodeId },
        dedupeKey: `clips.generated:${job.id}`,
      });
    }
  }

  if (isOwner) {
    let artifactPath: string | null = job.artifact_path ?? null;
    if (status === "completed" && !artifactPath) {
      try {
        const artifact = await downloadStudioJob(workerNodeId);
        const bytes = await artifact.arrayBuffer();
        if (bytes.byteLength > 50_000_000) throw new Error("Generated archive exceeds the 50 MB persistence limit.");
        const path = `${ctx.userId}/${job.project_id}/${job.id}.zip`;
        const { error: storageError } = await admin.storage.from("generated-clips").upload(path, bytes, { contentType: "application/zip", upsert: true });
        if (storageError) throw storageError;
        artifactPath = path;
      } catch (err) {
        console.error("Could not persist completed developer job artifact:", err instanceof Error ? err.message : String(err));
      }
    }
    const { error: updateError } = await admin.from("jobs").update({
      status, progress, stage,
      ...(sourceDurationSeconds !== null ? { source_duration_seconds: sourceDurationSeconds } : {}),
      ...(artifactPath ? { artifact_path: artifactPath } : {}),
    }).eq("id", job.id);
    if (updateError) {
      return { ...base, status, progress, stage, worker_state: state, sync_pending: true };
    }
    if (status === "completed" || status === "failed") {
      const { error: settlementError } = await admin.rpc("settle_clipforge_job_quota", {
        p_user_id: ctx.userId, p_job_id: job.id,
        p_source_duration_seconds: sourceDurationSeconds, p_completed: status === "completed",
      });
      if (settlementError) {
        return { ...base, status, progress, stage, worker_state: state, settlement_pending: true, artifact_persisted: Boolean(artifactPath) };
      }
      await meterJobSettlement(admin, { userId: ctx.userId, workspaceId: (job as any).workspace_id ?? ctx.workspaceId ?? null, jobId: job.id, completed: status === "completed", sourceDurationSeconds });
    }
    return { ...base, status, progress, stage, worker_state: state, artifact_persisted: Boolean(artifactPath) };
  }
  return { ...base, status, progress, stage, worker_state: state };
}
