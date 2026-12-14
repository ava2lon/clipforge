import { authenticateDeveloperRequest, requireProjectRole, resolveDeveloperProject, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { isUuid } from "@/lib/developer/policy";
import { getStudioManifest } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  try {
    const { id } = await params;
    if (!isUuid(id)) return respond(ctx, request, v1Error(ctx, "validation_error", "Job id must be a UUID.", 422), "/api/v1/jobs/{id}/clips");
    const { data: job } = await ctx.admin.from("jobs").select("id, project_id, status, worker_node_id").eq("id", id).maybeSingle();
    if (!job) return respond(ctx, request, v1Error(ctx, "not_found", "Job not found.", 404), "/api/v1/jobs/{id}/clips");
    const resolved = await resolveDeveloperProject(ctx, job.project_id);
    if ("response" in resolved) return respond(ctx, request, resolved.response, "/api/v1/jobs/{id}/clips");
    if (!requireProjectRole(resolved.access, "viewer")) return respond(ctx, request, v1Error(ctx, "forbidden", "You do not have access to this job.", 403), "/api/v1/jobs/{id}/clips");
    const workerId = (job.worker_node_id as string | null) ?? id.replace(/-/g, "");
    try {
      const manifest = await getStudioManifest(workerId);
      return respond(ctx, request, v1Json(ctx, { data: { job_id: id, source_duration_seconds: manifest.source_duration_seconds, clips: manifest.clips, analysis: manifest.analysis ?? null } }), "/api/v1/jobs/{id}/clips");
    } catch {
      return respond(ctx, request, v1Error(ctx, "conflict", "Clips are not available yet (job may still be processing or may have failed).", 409), "/api/v1/jobs/{id}/clips");
    }
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error loading clips.", 500), "/api/v1/jobs/{id}/clips");
  }
}
