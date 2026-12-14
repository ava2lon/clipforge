import { authenticateDeveloperRequest, requireProjectRole, resolveDeveloperProject, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { isUuid } from "@/lib/developer/policy";
import { listStudioClipEdits } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** List saved edits/exports for one job (worker state is the source of truth). */
export async function GET(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/exports";
  try {
    const jobId = new URL(request.url).searchParams.get("job_id");
    if (!jobId || !isUuid(jobId)) return respond(ctx, request, v1Error(ctx, "validation_error", "job_id (UUID) is required.", 422), route);
    const { data: job } = await ctx.admin.from("jobs").select("id, project_id, worker_node_id").eq("id", jobId).maybeSingle();
    if (!job) return respond(ctx, request, v1Error(ctx, "not_found", "Job not found.", 404), route);
    const resolved = await resolveDeveloperProject(ctx, job.project_id);
    if ("response" in resolved) return respond(ctx, request, resolved.response, route);
    if (!requireProjectRole(resolved.access, "viewer")) return respond(ctx, request, v1Error(ctx, "forbidden", "You do not have access to this job.", 403), route);
    const workerId = (job.worker_node_id as string | null) ?? jobId.replace(/-/g, "");
    const listed = await listStudioClipEdits(workerId).catch(() => null);
    if (!listed) return respond(ctx, request, v1Error(ctx, "conflict", "Exports are not available for this job yet.", 409), route);
    const exportsList = (listed.edits ?? []).map((e: any) => ({
      edit_id: e.edit_id, clip_name: e.clip_name, state: e.state,
      download_path: e.state === "COMPLETED" ? `/api/v1/renders/${jobId}/${e.edit_id}/download` : null,
    }));
    return respond(ctx, request, v1Json(ctx, { data: { job_id: jobId, exports: exportsList } }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error listing exports.", 500), route);
  }
}
