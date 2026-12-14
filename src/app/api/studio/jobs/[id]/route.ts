import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchAccessibleProject } from "@/lib/workspaces/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { downloadStudioJob, getStudioJob, getStudioManifest } from "@/services/ava2lon-studio";
import { meterJobSettlement } from "@/lib/billing/service";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: job, error: jobError } = await supabase
    .from("jobs")
    .select("id, project_id, status, progress, stage, worker_node_id, artifact_path, created_at, updated_at")
    .eq("id", id)
    .maybeSingle();

  if (jobError || !job) {
    return NextResponse.json({ error: "Job not found." }, { status: 404 });
  }

  const project = await fetchAccessibleProject(supabase, job.project_id, user.id, "viewer");

  if (!project) {
    return NextResponse.json({ error: "Job not found." }, { status: 404 });
  }

  let workerNodeId = job.worker_node_id as string | null;
  if (!workerNodeId) {
    const admin = createAdminClient();
    let reservationQuery = admin
      .from("studio_usage_reservations")
      .select("worker_node_id, state")
      .eq("job_id", job.id);
    if (project.isOwner) reservationQuery = reservationQuery.eq("user_id", user.id);
    const { data: reservation, error: reservationError } = await reservationQuery.maybeSingle();

    if (reservationError) {
      console.error("Could not recover Studio worker reference from usage ledger:", reservationError);
    }
    workerNodeId = reservation?.state && reservation.state !== "RELEASED"
      ? (reservation.worker_node_id ?? job.id.replace(/-/g, ""))
      : null;
  }

  if (!workerNodeId) {
    return NextResponse.json({
      success: true,
      jobId: job.id,
      status: job.status,
      progress: job.progress,
      stage: job.stage,
      downloadUrl: null,
    }, { headers: { "Cache-Control": "private, no-store" } });
  }

  try {
    const remote = await getStudioJob(workerNodeId);
    const state = String(remote.state || "PENDING").toUpperCase();
    const status = state === "COMPLETED" ? "completed"
      : state === "FAILED" || state === "CANCELLED" ? "failed"
      : state === "PENDING" ? "queued" : "processing";
    const metrics = remote.metrics || {};
    const reportedProgress = typeof metrics.progress === "number" ? metrics.progress : undefined;
    let sourceDurationSeconds = typeof metrics.source_duration_seconds === "number" && Number.isFinite(metrics.source_duration_seconds)
      ? metrics.source_duration_seconds
      : null;
    if (status === "completed" && sourceDurationSeconds === null) {
      try {
        const manifest = await getStudioManifest(workerNodeId);
        if (Number.isFinite(manifest.source_duration_seconds) && manifest.source_duration_seconds > 0) {
          sourceDurationSeconds = manifest.source_duration_seconds;
        }
      } catch (manifestError) {
        console.error("Completed Studio job has no readable duration metric or manifest:", manifestError);
      }
    }
    const progress = status === "completed" ? 100
      : status === "failed" ? 100
      : reportedProgress ?? (status === "queued" ? 0 : Math.max(job.progress || 0, 5));
    const stage = status === "completed" ? "Clips ready"
      : status === "failed" ? (remote.failure_reason || "Studio processing failed")
      : typeof metrics.stage === "string" ? metrics.stage
      : state === "PENDING" ? "Waiting in Ava2lon Studio queue" : "Processing in Ava2lon Studio";

    let artifactPath = job.artifact_path as string | null;
    if (status === "completed" && !artifactPath && project.isOwner) {
      try {
        const artifact = await downloadStudioJob(workerNodeId);
        const bytes = await artifact.arrayBuffer();
        if (bytes.byteLength > 50_000_000) throw new Error("Generated archive exceeds the current 50 MB Supabase Free upload limit.");
        const path = `${user.id}/${job.project_id}/${job.id}.zip`;
        const { error: storageError } = await supabase.storage
          .from("generated-clips")
          .upload(path, bytes, { contentType: "application/zip", upsert: true });
        if (storageError) throw storageError;
        artifactPath = path;
      } catch (artifactError) {
        console.error("Could not persist completed Studio artifact:", artifactError);
      }
    }

    const { error: updateError } = await supabase
      .from("jobs")
      .update({ status, progress, stage, ...(sourceDurationSeconds !== null ? { source_duration_seconds: sourceDurationSeconds } : {}), ...(artifactPath ? { artifact_path: artifactPath } : {}) })
      .eq("id", job.id);

    if (updateError) {
      console.error("Failed to synchronize Studio job state:", updateError);
      return NextResponse.json(
        { error: "Studio status was retrieved, but the job record could not be synchronized. Retry shortly.", retryable: true },
        { status: 503, headers: { "Retry-After": "10", "Cache-Control": "no-store" } },
      );
    }

    // Persist terminal job state first. If settlement fails, the reservation
    // remains RESERVED and the scheduled reconciler can safely retry it.
    if ((status === "completed" || status === "failed") && project.isOwner) {
      const admin = createAdminClient();
      const { error: settlementError } = await admin.rpc("settle_clipforge_job_quota", {
        p_user_id: user.id,
        p_job_id: job.id,
        p_source_duration_seconds: sourceDurationSeconds,
        p_completed: status === "completed",
      });
      if (settlementError) {
        console.error("Could not settle ClipForge usage reservation:", settlementError);
        return NextResponse.json(
          { error: "Processing finished, but usage settlement is pending. Status will retry automatically.", retryable: true },
          { status: 503, headers: { "Retry-After": "10", "Cache-Control": "no-store" } },
        );
      }
      const { data: projectWsRow } = await admin.from("projects").select("workspace_id").eq("id", job.project_id).maybeSingle();
      await meterJobSettlement(admin, { userId: user.id, workspaceId: projectWsRow?.workspace_id ?? null, jobId: job.id, completed: status === "completed", sourceDurationSeconds });
    }

    return NextResponse.json({
      success: true,
      jobId: job.id,
      studioJobId: workerNodeId,
      status,
      progress,
      stage,
      failureReason: remote.failure_reason || null,
      downloadUrl: status === "completed" && artifactPath ? `/api/studio/jobs/${job.id}/download` : null,
      artifactPersisted: Boolean(artifactPath),
      timestamps: { created: job.created_at, synchronized: new Date().toISOString() },
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Studio job status lookup failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not retrieve Studio job status.", retryable: true },
      { status: 503, headers: { "Retry-After": "10", "Cache-Control": "no-store" } }
    );
  }
}
