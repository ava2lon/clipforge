import { authenticateDeveloperRequest, recordUsage, requireProjectRole, resolveDeveloperProject, v1Error } from "@/lib/developer/auth";
import { isUuid } from "@/lib/developer/policy";
import { getStudioClip } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Stream one rendered clip (Range passthrough supported by the worker proxy). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; filename: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/jobs/{id}/clips/{filename}";
  try {
    const { id, filename } = await params;
    if (!isUuid(id) || !/^clip-\d{2}\.mp4$/.test(filename)) {
      return recordUsage(ctx, v1Error(ctx, "validation_error", "Job id must be a UUID and filename must be clip-NN.mp4.", 422), route);
    }
    const { data: job } = await ctx.admin.from("jobs").select("id, project_id, worker_node_id").eq("id", id).maybeSingle();
    if (!job) return recordUsage(ctx, v1Error(ctx, "not_found", "Job not found.", 404), route);
    const resolved = await resolveDeveloperProject(ctx, job.project_id);
    if ("response" in resolved) return recordUsage(ctx, resolved.response, route);
    if (!requireProjectRole(resolved.access, "viewer")) return recordUsage(ctx, v1Error(ctx, "forbidden", "You do not have access to this job.", 403), route);
    const workerId = (job.worker_node_id as string | null) ?? id.replace(/-/g, "");
    const range = request.headers.get("range") ?? undefined;
    const clip = await getStudioClip(workerId, filename, range, request.signal);
    const headers = new Headers({
      "Content-Type": "video/mp4",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Correlation-ID": ctx.correlationId,
    });
    for (const name of ["content-length", "content-range", "accept-ranges"]) {
      const v = clip.headers.get(name);
      if (v) headers.set(name, v);
    }
    const response = new Response(clip.body, { status: clip.status, headers });
    return recordUsage(ctx, response as never, route);
  } catch {
    return recordUsage(ctx, v1Error(ctx, "conflict", "Clip is not available.", 409), route);
  }
}
