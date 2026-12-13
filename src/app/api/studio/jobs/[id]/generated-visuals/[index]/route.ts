import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { downloadStudioGeneratedVisual } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string; index: string }> };

async function authorizeJob(id: string): Promise<{ workerId: string } | NextResponse> {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data: job, error: jobError } = await supabase
    .from("jobs").select("id, project_id, worker_node_id").eq("id", id).maybeSingle();
  if (jobError || !job?.worker_node_id) return NextResponse.json({ error: "Job not found." }, { status: 404 });
  const { data: project, error: projectError } = await supabase
    .from("projects").select("id").eq("id", job.project_id).eq("user_id", user.id).maybeSingle();
  if (projectError || !project) return NextResponse.json({ error: "Job not found." }, { status: 404 });
  return { workerId: job.worker_node_id };
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id, index } = await params;
  if (!/^[a-f0-9-]{36}$/.test(id) || !/^\d{1,3}$/.test(index)) {
    return NextResponse.json({ error: "Invalid generated visual reference." }, { status: 400 });
  }
  const visualIndex = Number.parseInt(index, 10);
  const auth = await authorizeJob(id);
  if (auth instanceof NextResponse) return auth;
  try {
    const upstream = await downloadStudioGeneratedVisual(auth.workerId, visualIndex, request.signal);
    const headers = new Headers({
      "Content-Type": "image/png",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `inline; filename="visual-${visualIndex}.png"`,
    });
    const length = upstream.headers.get("content-length");
    if (length) headers.set("Content-Length", length);
    return new NextResponse(upstream.body, { status: upstream.status, headers });
  } catch (error) {
    console.error("Studio generated visual retrieval failed.");
    return NextResponse.json(
      { error: "Could not retrieve this generated visual. Please retry." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
