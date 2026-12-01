import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { downloadStudioClipEdit, getStudioClipEdit, renderStudioClipEdit } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string; editId: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { id, editId } = await params;
  if (!/^[a-f0-9-]{36}$/.test(id) || !/^[a-f0-9]{32}$/.test(editId)) {
    return NextResponse.json({ error: "Invalid edit reference." }, { status: 400 });
  }
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: job, error: jobError } = await supabase
    .from("jobs").select("id, project_id, worker_node_id").eq("id", id).maybeSingle();
  if (jobError || !job?.worker_node_id) return NextResponse.json({ error: "Edit not found." }, { status: 404 });
  const { data: project, error: projectError } = await supabase
    .from("projects").select("id").eq("id", job.project_id).eq("user_id", user.id).maybeSingle();
  if (projectError || !project) return NextResponse.json({ error: "Edit not found." }, { status: 404 });

  try {
    const status = await getStudioClipEdit(job.worker_node_id, editId);
    const { data: saved, error: savedError } = await supabase.from("studio_clip_edits")
      .select("clip_name, settings, artifact_path")
      .eq("job_id", job.id).eq("edit_id", editId).maybeSingle();

    let artifactPath = saved?.artifact_path || null;
    let persistenceWarning: string | null = savedError
      ? "Durable editor metadata could not be read from Supabase; download this render before backend retention expires."
      : null;
    if (!savedError && status.state === "COMPLETED" && !artifactPath) {
      try {
        const artifact = await downloadStudioClipEdit(job.worker_node_id, editId);
        const declaredLength = Number(artifact.headers.get("content-length") || 0);
        const maxBytes = 50_000_000;
        if (declaredLength > maxBytes) {
          persistenceWarning = "The rendered MP4 exceeds the current 50 MB storage upload limit; it remains available through the temporary Studio download.";
        } else {
          const bytes = await artifact.arrayBuffer();
          if (bytes.byteLength > maxBytes) {
            persistenceWarning = "The rendered MP4 exceeds the current 50 MB storage upload limit; it remains available through the temporary Studio download.";
          } else {
            const path = `${user.id}/${job.project_id}/${job.id}/edits/${editId}.mp4`;
            const { error: uploadError } = await supabase.storage.from("generated-clips")
              .upload(path, bytes, { contentType: "video/mp4", upsert: true });
            if (uploadError) throw uploadError;
            artifactPath = path;
          }
        }
      } catch (storageError) {
        console.error("Could not persist edited Studio artifact:", storageError);
        persistenceWarning = "The edit rendered successfully but could not be copied to durable storage. Download it before the Studio retention window expires.";
      }
    }

    const { error: persistError } = savedError ? { error: savedError } : await supabase.from("studio_clip_edits").upsert({
      job_id: job.id,
      edit_id: editId,
      project_id: job.project_id,
      user_id: user.id,
      clip_name: saved?.clip_name || status.clip_name || "clip-00.mp4",
      settings: saved?.settings || {},
      state: status.state,
      failure_reason: status.failure_reason || null,
      artifact_path: artifactPath,
      updated_at: new Date().toISOString(),
    }, { onConflict: "job_id,edit_id" });
    if (persistError) console.error("Could not synchronize durable edit metadata:", persistError);

    return NextResponse.json({
      ...status,
      artifactPersisted: Boolean(artifactPath),
      downloadUrl: status.state === "COMPLETED" ? `/api/studio/jobs/${id}/edits/${editId}/download` : null,
      persistenceWarning,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Studio edit status failed:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not retrieve edit status." }, { status: 502 });
  }
}

export async function POST(_request: Request, { params }: RouteContext) {
  const { id, editId } = await params;
  if (!/^[a-f0-9-]{36}$/.test(id) || !/^[a-f0-9]{32}$/.test(editId)) {
    return NextResponse.json({ error: "Invalid edit reference." }, { status: 400 });
  }
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data: job, error: jobError } = await supabase
    .from("jobs").select("id, project_id, worker_node_id").eq("id", id).maybeSingle();
  if (jobError || !job?.worker_node_id) return NextResponse.json({ error: "Edit not found." }, { status: 404 });
  const { data: project, error: projectError } = await supabase
    .from("projects").select("id").eq("id", job.project_id).eq("user_id", user.id).maybeSingle();
  if (projectError || !project) return NextResponse.json({ error: "Edit not found." }, { status: 404 });
  try {
    const status = await renderStudioClipEdit(job.worker_node_id, editId);
    await supabase.from("studio_clip_edits").update({
      state: status.state, failure_reason: status.failure_reason || null, updated_at: new Date().toISOString(),
    }).eq("job_id", job.id).eq("edit_id", editId);
    return NextResponse.json(status, { status: 202, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Studio edit render submission failed:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not start edited export." }, { status: 502 });
  }
}
