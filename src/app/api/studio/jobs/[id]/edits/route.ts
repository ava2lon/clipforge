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
  if (jobError || !job?.worker_node_id) return NextResponse.json({ error: "Job not found." }, { status: 404 });

  const { data: project, error: projectError } = await supabase
    .from("projects").select("id").eq("id", job.project_id).eq("user_id", user.id).maybeSingle();
  if (projectError || !project) return NextResponse.json({ error: "Job not found." }, { status: 404 });

  try {
    const result = await listStudioClipEdits(job.worker_node_id);
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Saved Studio edits retrieval failed:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not retrieve saved edits." }, { status: 502 });
  }
}
