import { authenticateDeveloperRequest, recordUsage, requireProjectRole, resolveDeveloperProject, v1Error } from "@/lib/developer/auth";
import { isUuid } from "@/lib/developer/policy";
import { downloadStudioClipEdit } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Download a completed render (API-key authenticated binary proxy). */
export async function GET(request: Request, { params }: { params: Promise<{ jobId: string; editId: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/renders/{jobId}/{editId}/download";
  try {
    const { jobId, editId } = await params;
    if (!isUuid(jobId) || !/^[a-f0-9]{32}$/.test(editId)) return recordUsage(ctx, v1Error(ctx, "validation_error", "jobId must be a UUID and editId a 32-hex edit id.", 422), route);
    const { data: job } = await ctx.admin.from("jobs").select("id, project_id, worker_node_id").eq("id", jobId).maybeSingle();
    if (!job) return recordUsage(ctx, v1Error(ctx, "not_found", "Job not found.", 404), route);
    const resolved = await resolveDeveloperProject(ctx, job.project_id);
    if ("response" in resolved) return recordUsage(ctx, resolved.response, route);
    if (!requireProjectRole(resolved.access, "viewer")) return recordUsage(ctx, v1Error(ctx, "forbidden", "You do not have access to this job.", 403), route);
    const workerId = (job.worker_node_id as string | null) ?? jobId.replace(/-/g, "");
    const binary = await downloadStudioClipEdit(workerId, editId, request.signal);
    const headers = new Headers({
      "Content-Type": "video/mp4",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Correlation-ID": ctx.correlationId,
      "Content-Disposition": `attachment; filename="clipforge-${editId.slice(0, 8)}.mp4"`,
    });
    return recordUsage(ctx, new Response(binary.body, { status: binary.status, headers }) as never, route);
  } catch {
    return recordUsage(ctx, v1Error(ctx, "conflict", "Rendered export is not ready.", 409), route);
  }
}
