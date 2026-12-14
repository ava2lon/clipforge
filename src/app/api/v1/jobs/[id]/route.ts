import { authenticateDeveloperRequest, requireProjectRole, resolveDeveloperProject, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { syncDeveloperJob } from "@/lib/developer/jobs";
import { isUuid } from "@/lib/developer/policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try {
    const { id } = await params;
    if (!isUuid(id)) return respond(ctx, request, v1Error(ctx, "validation_error", "Job id must be a UUID.", 422), "/api/v1/jobs/{id}");
    const { data: job, error } = await ctx.admin.from("jobs")
      .select("id, project_id, status, progress, stage, worker_node_id, artifact_path, created_at, updated_at").eq("id", id).maybeSingle();
    if (error || !job) return respond(ctx, request, v1Error(ctx, "not_found", "Job not found.", 404), "/api/v1/jobs/{id}");
    const resolved = await resolveDeveloperProject(ctx, job.project_id);
    if ("response" in resolved) return respond(ctx, request, resolved.response, "/api/v1/jobs/{id}");
    if (!requireProjectRole(resolved.access, "viewer")) return respond(ctx, request, v1Error(ctx, "forbidden", "You do not have access to this job.", 403), "/api/v1/jobs/{id}");
    const synced = await syncDeveloperJob(ctx, resolved.project, job as any, resolved.access.isOwner);
    return respond(ctx, request, v1Json(ctx, { data: { job: synced } }), "/api/v1/jobs/{id}");
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error loading job.", 500), "/api/v1/jobs/{id}");
  }
}
