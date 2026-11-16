import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { listStudioClipEdits } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  if (!/^[a-f0-9-]{36}$/.test(id)) {
    return NextResponse.json({ error: "Invalid job reference." }, { status: 400 });
  }
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: job, error: jobError } = await supabase
    .from("jobs").select("id, project_id, worker_node_id").eq("id", id).maybeSingle();
  if (jobError || !job) return NextResponse.json({ error: "Job not found." }, { status: 404 });
  const { data: project, error: projectError } = await supabase
    .from("projects").select("id").eq("id", job.project_id).eq("user_id", user.id).maybeSingle();
  if (projectError || !project) return NextResponse.json({ error: "Job not found." }, { status: 404 });

  const { data: edits, error } = await supabase.from("studio_clip_edits")
    .select("edit_id, job_id, clip_name, settings, state, failure_reason, artifact_path, created_at, updated_at")
    .eq("job_id", job.id).order("updated_at", { ascending: false });
  if (error || !edits?.length) {
    if (error) console.warn("Durable editor metadata unavailable; reading retained Studio edit state:", error);
    try {
      const legacy = job.worker_node_id ? await listStudioClipEdits(job.worker_node_id) : { job_id: id, edits: [] };
      return NextResponse.json({
        job_id: id,
        edits: (legacy.edits || []).map((item) => ({
          ...item,
          artifactPersisted: false,
          persistenceWarning: "This edit is still in temporary Studio storage.",
          downloadUrl: item.state === "COMPLETED" ? `/api/studio/jobs/${id}/edits/${item.edit_id}/download` : null,
        })),
      }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (fallbackError) {
      console.error("Retained Studio edit retrieval failed:", fallbackError);
      return NextResponse.json({ error: "Could not retrieve saved editor versions." }, { status: 502 });
    }
  }
  return NextResponse.json({
    job_id: id,
    edits: (edits || []).map((item) => ({
      ...item,
      artifactPersisted: Boolean(item.artifact_path),
      downloadUrl: item.state === "COMPLETED" ? `/api/studio/jobs/${id}/edits/${item.edit_id}/download` : null,
    })),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
