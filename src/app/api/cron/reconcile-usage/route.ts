import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStudioJob, getStudioManifest } from "@/services/ava2lon-studio";
import { meterJobSettlement } from "@/lib/billing/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isAuthorized(request: NextRequest): boolean {
  const expected = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization") || "";
  const prefix = "Bearer ";
  if (!expected || !authorization.startsWith(prefix)) return false;
  const supplied = authorization.slice(prefix.length);
  if (!supplied) return false;
  const expectedBytes = Buffer.from(expected, "utf8");
  const suppliedBytes = Buffer.from(supplied, "utf8");
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

async function reconcileUsage(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: reservations, error: queryError } = await admin
    .from("studio_usage_reservations")
    .select("job_id, user_id, worker_node_id, jobs!inner(id, project_id, worker_node_id, status)")
    .eq("state", "RESERVED");

  if (queryError) {
    console.error("Usage reconciliation could not load active reservations:", queryError);
    return NextResponse.json({ error: "Could not load active usage reservations." }, { status: 503 });
  }

  let settled = 0;
  let skipped = 0;
  let errors = 0;

  for (const reservation of reservations || []) {
    const joined = reservation.jobs;
    const job = Array.isArray(joined) ? joined[0] : joined;
    const derivedWorkerId = reservation.job_id.replace(/-/g, "");
    const workerNodeId = reservation.worker_node_id || job?.worker_node_id || derivedWorkerId;
    if (!reservation.job_id || !workerNodeId) {
      skipped += 1;
      continue;
    }

    try {
      let remote: Awaited<ReturnType<typeof getStudioJob>>;
      try {
        remote = await getStudioJob(workerNodeId);
      } catch (lookupError) {
        const message = lookupError instanceof Error ? lookupError.message : String(lookupError);
        const deterministicWorkerId =
          reservation.worker_node_id === derivedWorkerId || job?.worker_node_id === derivedWorkerId;
        if (/HTTP 404\b/.test(message) && deterministicWorkerId) {
          // A deterministic ID with no backend record means the submit never
          // committed or the worker lost its durable job record. No processing
          // can be billed, so mark failed and release the reservation.
          const { error: updateError } = await admin
            .from("jobs")
            .update({
              status: "failed",
              progress: 100,
              stage: "Studio job not found during reconciliation",
              error: "Studio did not retain the submitted job record; resubmit the source.",
            })
            .eq("id", reservation.job_id);
          if (updateError) throw updateError;

          const { error: settlementError } = await admin.rpc("settle_clipforge_job_quota", {
            p_user_id: reservation.user_id,
            p_job_id: reservation.job_id,
            p_source_duration_seconds: null,
            p_completed: false,
          });
          if (settlementError) throw settlementError;
          await meterJobSettlement(admin, { userId: reservation.user_id, workspaceId: (job as any)?.workspace_id ?? null, jobId: reservation.job_id, completed: false, sourceDurationSeconds: null }).catch(() => undefined);
          settled += 1;
          continue;
        }
        throw lookupError;
      }
      const state = String(remote.state || "PENDING").toUpperCase();
      const completed = state === "COMPLETED";
      const failed = state === "FAILED" || state === "CANCELLED";
      if (!completed && !failed) {
        skipped += 1;
        continue;
      }

      const metrics = remote.metrics || {};
      let sourceDurationSeconds =
        typeof metrics.source_duration_seconds === "number" && Number.isFinite(metrics.source_duration_seconds)
          ? metrics.source_duration_seconds
          : null;

      if (completed && sourceDurationSeconds === null) {
        try {
          const manifest = await getStudioManifest(workerNodeId);
          if (Number.isFinite(manifest.source_duration_seconds) && manifest.source_duration_seconds > 0) {
            sourceDurationSeconds = manifest.source_duration_seconds;
          }
        } catch (manifestError) {
          console.warn("Usage reconciliation could not read completed job manifest:", manifestError);
        }
      }

      if (completed && sourceDurationSeconds === null) {
        skipped += 1;
        continue;
      }

      const nextStatus = completed ? "completed" : "failed";
      const { error: updateError } = await admin
        .from("jobs")
        .update({
          status: nextStatus,
          progress: 100,
          stage: completed ? "Clips ready" : (remote.failure_reason || "Studio processing failed"),
          error: completed ? null : (remote.failure_reason || "Studio processing failed"),
          ...(sourceDurationSeconds !== null ? { source_duration_seconds: sourceDurationSeconds } : {}),
        })
        .eq("id", reservation.job_id);
      if (updateError) throw updateError;

      // Keep the reservation active until the terminal state is durable. If
      // settlement fails, the next cron run can retry without losing the job.
      const { error: settlementError } = await admin.rpc("settle_clipforge_job_quota", {
        p_user_id: reservation.user_id,
        p_job_id: reservation.job_id,
        p_source_duration_seconds: sourceDurationSeconds,
        p_completed: completed,
      });
      if (settlementError) throw settlementError;
      await meterJobSettlement(admin, { userId: reservation.user_id, workspaceId: (job as any)?.workspace_id ?? null, jobId: reservation.job_id, completed, sourceDurationSeconds }).catch(() => undefined);

      settled += 1;
    } catch (error) {
      errors += 1;
      console.error("Usage reconciliation failed for a job:", reservation.job_id, error);
    }
  }

  return NextResponse.json(
    { success: errors === 0, scanned: reservations?.length || 0, settled, skipped, errors },
    { status: errors > 0 ? 503 : 200, headers: { "Cache-Control": "no-store" } },
  );
}

// Vercel Cron invokes scheduled routes with GET. POST remains available for
// authenticated operational replays using the same dedicated cron secret.
export async function GET(request: NextRequest) {
  return reconcileUsage(request);
}

export async function POST(request: NextRequest) {
  return reconcileUsage(request);
}
