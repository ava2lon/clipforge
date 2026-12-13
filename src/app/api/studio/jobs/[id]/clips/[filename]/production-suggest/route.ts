import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { suggestStudioProduction } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string; filename: string }> };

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

export async function POST(_request: NextRequest, { params }: RouteContext) {
  const { id, filename } = await params;
  if (!/^[a-f0-9-]{36}$/.test(id) || !/^clip-\d{2}\.mp4$/.test(filename)) {
    return NextResponse.json({ error: "Invalid clip reference." }, { status: 400 });
  }
  const auth = await authorizeJob(id);
  if (auth instanceof NextResponse) return auth;
  try {
    const result = await suggestStudioProduction(auth.workerId, filename);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Production suggestions failed.";
    console.error("Studio production suggestion failed:", message);
    const status = /not found|unavailable/i.test(message) ? 404 : 502;
    return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
