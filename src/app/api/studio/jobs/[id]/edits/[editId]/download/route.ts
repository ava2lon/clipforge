import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { downloadStudioClipEdit } from "@/services/ava2lon-studio";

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
    const artifact = await downloadStudioClipEdit(job.worker_node_id, editId);
    const headers = new Headers({
      "Content-Type": "video/mp4",
      "Content-Disposition": `${new URL(_request.url).searchParams.get("preview") === "1" ? "inline" : "attachment"}; filename="clipforge-edited-${editId.slice(0, 8)}.mp4"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    const length = artifact.headers.get("content-length");
    if (length) headers.set("Content-Length", length);
    return new NextResponse(artifact.body, { status: 200, headers });
  } catch (error) {
    console.error("Edited clip download failed:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Edited export is not ready." }, { status: 502 });
  }
}
