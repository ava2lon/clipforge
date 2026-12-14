import { authenticateDeveloperRequest, requireProjectRole, resolveDeveloperProject, respond, v1Error, v1Json } from "@/lib/developer/auth";
import { emitDeveloperEventBestEffort } from "@/lib/developer/events";
import { isUuid } from "@/lib/developer/policy";
import { renderStudioClipEdit, saveStudioClipEdit, type StudioClipEditSettings } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Create a saved edit from settings and start its render (existing Studio edit pipeline). */
export async function POST(request: Request) {
  const authn = await authenticateDeveloperRequest(request);
  if ("response" in authn) return authn.response;
  const ctx = authn.ctx;
  const route = "/api/v1/renders";
  try {
    const body: any = await request.json().catch(() => null);
    if (!isUuid(body?.job_id) || !/^clip-\d{2}\.mp4$/.test(String(body?.clip_filename ?? ""))) {
      return respond(ctx, request, v1Error(ctx, "validation_error", "job_id (UUID) and clip_filename (clip-NN.mp4) are required.", 422), route);
    }
    const settings = body.settings;
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
      return respond(ctx, request, v1Error(ctx, "validation_error", "settings (object) is required — the same Studio clip edit settings used by the editor.", 422), route);
    }
    const { data: job } = await ctx.admin.from("jobs").select("id, project_id, worker_node_id").eq("id", body.job_id).maybeSingle();
    if (!job) return respond(ctx, request, v1Error(ctx, "not_found", "Job not found.", 404), route);
    const resolved = await resolveDeveloperProject(ctx, job.project_id);
    if ("response" in resolved) return respond(ctx, request, resolved.response, route);
    if (!requireProjectRole(resolved.access, "editor")) return respond(ctx, request, v1Error(ctx, "forbidden", "Editor access is required to render.", 403), route);
    const workerId = (job.worker_node_id as string | null) ?? String(body.job_id).replace(/-/g, "");
    let saved: Awaited<ReturnType<typeof saveStudioClipEdit>>;
    try {
      saved = await saveStudioClipEdit(workerId, body.clip_filename, settings as StudioClipEditSettings);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save edit.";
      return respond(ctx, request, v1Error(ctx, "validation_error", message, 422), route);
    }
    const workspaceId = ctx.workspaceId ?? (resolved.project as any).workspace_id ?? null;
    await emitDeveloperEventBestEffort({
      userId: ctx.userId, workspaceId, type: "render.started", projectId: job.project_id,
      resourceType: "render", resourceId: saved.edit_id, status: "QUEUED", correlationId: ctx.correlationId,
      payload: { job_id: body.job_id, worker_job_id: workerId, edit_id: saved.edit_id, clip_filename: body.clip_filename },
      dedupeKey: `render.started:${saved.edit_id}`,
    });
    try {
      const started = await renderStudioClipEdit(workerId, saved.edit_id);
      return respond(ctx, request, v1Json(ctx, { data: { render: started } }, 202), route);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not start render.";
      return respond(ctx, request, v1Error(ctx, "upstream_unavailable", message, 503), route);
    }
  } catch {
    return respond(ctx, request, v1Error(ctx, "internal_error", "Unexpected error starting render.", 500), route);
  }
}
