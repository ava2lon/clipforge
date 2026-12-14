import { authenticateDeveloperRequest, requireProjectRole, resolveDeveloperProject, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { isUuid } from "@/lib/developer/policy";
import { getStudioClipEdit } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Export metadata for one render; download via the renders download path. */
export async function GET(request: Request, { params }: { params: Promise<{ jobId: string; editId: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/exports/{jobId}/{editId}";
  try {
    const { jobId, editId } = await params;
    if (!isUuid(jobId) || !/^[a-f0-9]{32}$/.test(editId)) return respond(ctx, request, v1Error(ctx, "validation_error", "jobId must be a UUID and editId a 32-hex edit id.", 422), route);
    const { data: job } = await ctx.admin.from("jobs").select("id, project_id, worker_node_id").eq("id", jobId).maybeSingle();
    if (!job) return respond(ctx, request, v1Error(ctx, "not_found", "Job not found.", 404), route);
    const resolved = await resolveDeveloperProject(ctx, job.project_id);
    if ("response" in resolved) return respond(ctx, request, resolved.response, route);
    if (!requireProjectRole(resolved.access, "viewer")) return respond(ctx, request, v1Error(ctx, "forbidden", "You do not have access to this job.", 403), route);
    const workerId = (job.worker_node_id as string | null) ?? jobId.replace(/-/g, "");
    const render = await getStudioClipEdit(workerId, editId).catch(() => null);
    if (!render) return respond(ctx, request, v1Error(ctx, "not_found", "Export not found.", 404), route);
    return respond(ctx, request, v1Json(ctx, { data: { export: { ...render, job_id: jobId, download_path: render.state === "COMPLETED" ? `/api/v1/renders/${jobId}/${editId}/download` : null } } }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error loading export.", 500), route);
  }
}
