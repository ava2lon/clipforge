import { authenticateDeveloperRequest, requireProjectRole, resolveDeveloperProject, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { isUuid } from "@/lib/developer/policy";
import { getStudioManifest, regenerateStudioClipMetadata } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function loadJob(ctx: any, id: string, filename: string) {
  if (!isUuid(id) || !/^clip-\d{2}\.mp4$/.test(filename)) return { error: v1Error(ctx, "validation_error", "Job id must be a UUID and filename must be clip-NN.mp4.", 422) };
  const { data: job } = await ctx.admin.from("jobs").select("id, project_id, worker_node_id").eq("id", id).maybeSingle();
  if (!job) return { error: v1Error(ctx, "not_found", "Job not found.", 404) };
  const resolved = await resolveDeveloperProject(ctx, job.project_id);
  if ("response" in resolved) return { error: resolved.response };
  if (!requireProjectRole(resolved.access, "viewer")) return { error: v1Error(ctx, "forbidden", "You do not have access to this job.", 403) };
  return { job, resolved, workerId: (job.worker_node_id as string | null) ?? id.replace(/-/g, "") };
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string; filename: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/jobs/{id}/clips/{filename}/metadata";
  try {
    const { id, filename } = await params;
    const loaded: any = await loadJob(ctx, id, filename);
    if (loaded.error) return respond(ctx, request, loaded.error, route);
    try {
      const manifest = await getStudioManifest(loaded.workerId);
      const clip = manifest.clips.find((c) => c.name === filename);
      if (!clip) return respond(ctx, request, v1Error(ctx, "not_found", "Clip not found in this job.", 404), route);
      return respond(ctx, request, v1Json(ctx, { data: { clip } }), route);
    } catch {
      return respond(ctx, request, v1Error(ctx, "conflict", "Clip metadata is not available yet.", 409), route);
    }
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error loading clip metadata.", 500), route);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string; filename: string }> }) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/jobs/{id}/clips/{filename}/metadata";
  try {
    const { id, filename } = await params;
    const loaded: any = await loadJob(ctx, id, filename);
    if (loaded.error) return respond(ctx, request, loaded.error, route);
    if (!requireProjectRole(loaded.resolved.access, "editor")) return respond(ctx, request, v1Error(ctx, "forbidden", "Editor access is required to regenerate metadata.", 403), route);
    const body: any = await request.json().catch(() => ({}));
    const result = await regenerateStudioClipMetadata(loaded.workerId, filename, {
      preset_id: typeof body?.preset_id === "string" ? body.preset_id : undefined,
      tone: typeof body?.tone === "string" ? body.tone : undefined,
      title_override: typeof body?.title_override === "string" ? body.title_override : undefined,
      description_override: typeof body?.description_override === "string" ? body.description_override : undefined,
    });
    return respond(ctx, request, v1Json(ctx, { data: { metadata: result } }), route);
  } catch {
    return respond(ctx, request, v1Error(ctx, "upstream_unavailable", "Metadata regeneration failed.", 503), route);
  }
}
