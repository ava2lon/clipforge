import { authenticateDeveloperRequest, recordUsage, requireProjectRole, resolveDeveloperProject, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { emitDeveloperEventBestEffort } from "@/lib/developer/events";
import { isUuid } from "@/lib/developer/policy";
import { getStudioClipEdit } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function load(ctx: any, jobId: string, editId: string) {
  if (!isUuid(jobId) || !/^[a-f0-9]{32}$/.test(editId)) return { error: v1Error(ctx, "validation_error", "jobId must be a UUID and editId a 32-hex edit id.", 422) };
  const { data: job } = await ctx.admin.from("jobs").select("id, project_id, worker_node_id").eq("id", jobId).maybeSingle();
  if (!job) return { error: v1Error(ctx, "not_found", "Job not found.", 404) };
  const resolved = await resolveDeveloperProject(ctx, job.project_id);
  if ("response" in resolved) return { error: resolved.response };
  if (!requireProjectRole(resolved.access, "viewer")) return { error: v1Error(ctx, "forbidden", "You do not have access to this job.", 403) };
  return { job, resolved, workerId: (job.worker_node_id as string | null) ?? jobId.replace(/-/g, "") };
}

export async function GET(request: Request, { params }: { params: Promise<{ jobId: string; editId: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/renders/{jobId}/{editId}";
  try {
    const { jobId, editId } = await params;
    const loaded: any = await load(ctx, jobId, editId);
    if (loaded.error) return respond(ctx, request, loaded.error, route);
    const render = await getStudioClipEdit(loaded.workerId, editId).catch(() => null);
    if (!render) return respond(ctx, request, v1Error(ctx, "not_found", "Render not found.", 404), route);
    const workspaceId = ctx.workspaceId ?? (loaded.resolved.project as any).workspace_id ?? null;
    if (render.state === "COMPLETED") {
      await emitDeveloperEventBestEffort({
        userId: ctx.userId, workspaceId, type: "render.completed", projectId: loaded.job.project_id,
        resourceType: "render", resourceId: editId, status: "COMPLETED", correlationId: ctx.correlationId,
        payload: { job_id: jobId, worker_job_id: loaded.workerId, edit_id: editId },
        dedupeKey: `render.completed:${editId}`,
      });
      await emitDeveloperEventBestEffort({
        userId: ctx.userId, workspaceId, type: "export.completed", projectId: loaded.job.project_id,
        resourceType: "export", resourceId: editId, status: "COMPLETED", correlationId: ctx.correlationId,
        payload: { job_id: jobId, worker_job_id: loaded.workerId, edit_id: editId, download_path: `/api/v1/renders/${jobId}/${editId}/download` },
        dedupeKey: `export.completed:${editId}`,
      });
    }
    if (render.state === "FAILED") {
      await emitDeveloperEventBestEffort({
        userId: ctx.userId, workspaceId, type: "render.failed", projectId: loaded.job.project_id,
        resourceType: "render", resourceId: editId, status: "FAILED", correlationId: ctx.correlationId,
        payload: { job_id: jobId, worker_job_id: loaded.workerId, edit_id: editId, failure_reason: render.failure_reason ?? null },
        dedupeKey: `render.failed:${editId}`,
      });
    }
    return respond(ctx, request, v1Json(ctx, { data: { render } }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error loading render.", 500), route);
  }
}

