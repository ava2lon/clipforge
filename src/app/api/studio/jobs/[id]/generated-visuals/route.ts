import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchAccessibleProject } from "@/lib/workspaces/access";
import { generateStudioVisual, listStudioGeneratedVisuals } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

async function authorizeJob(id: string, minimumRole: "viewer" | "editor" = "viewer"): Promise<{ workerId: string } | NextResponse> {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data: job, error: jobError } = await supabase
    .from("jobs").select("id, project_id, worker_node_id").eq("id", id).maybeSingle();
  if (jobError || !job?.worker_node_id) return NextResponse.json({ error: "Job not found." }, { status: 404 });
  const project = await fetchAccessibleProject(supabase, job.project_id, user.id, minimumRole);
  if (!project) return NextResponse.json({ error: "Job not found." }, { status: 404 });
  return { workerId: job.worker_node_id };
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  if (!/^[a-f0-9-]{36}$/.test(id)) {
    return NextResponse.json({ error: "Invalid job reference." }, { status: 400 });
  }
  const auth = await authorizeJob(id);
  if (auth instanceof NextResponse) return auth;
  try {
    const result = await listStudioGeneratedVisuals(auth.workerId);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not list generated visuals.";
    console.error("Studio generated visuals list failed:", message);
    return NextResponse.json({ error: message }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  if (!/^[a-f0-9-]{36}$/.test(id)) {
    return NextResponse.json({ error: "Invalid job reference." }, { status: 400 });
  }
  let body: { filename?: unknown; prompt?: unknown; moment_seconds?: unknown; style?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Generated visual request must be a JSON object." }, { status: 400 });
  }
  if (typeof body.filename !== "string" || !/^clip-\d{2}\.mp4$/.test(body.filename)) {
    return NextResponse.json({ error: "filename must be a clip filename from this job." }, { status: 400 });
  }
  const payload: { prompt?: string; moment_seconds?: number; style?: string } = {};
  if (body.prompt !== undefined) {
    if (typeof body.prompt !== "string" || body.prompt.length > 1000) {
      return NextResponse.json({ error: "prompt must be a string of at most 1000 characters." }, { status: 400 });
    }
    if (body.prompt.trim()) payload.prompt = body.prompt;
  }
  if (body.moment_seconds !== undefined) {
    if (typeof body.moment_seconds !== "number" || !Number.isFinite(body.moment_seconds) || body.moment_seconds < 0) {
      return NextResponse.json({ error: "moment_seconds must be a non-negative number." }, { status: 400 });
    }
    payload.moment_seconds = body.moment_seconds;
  }
  if (body.style !== undefined) {
    if (typeof body.style !== "string" || body.style.length > 120) {
      return NextResponse.json({ error: "style must be a string of at most 120 characters." }, { status: 400 });
    }
    if (body.style.trim()) payload.style = body.style;
  }
  const auth = await authorizeJob(id, "editor");
  if (auth instanceof NextResponse) return auth;
  try {
    const result = await generateStudioVisual(auth.workerId, body.filename, payload);
    return NextResponse.json(result, {
      status: 201,
      headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Visual generation failed.";
    console.error("Studio generated visual failed:", message);
    const status = /not configured/i.test(message) ? 503
      : /not found|unavailable|limit reached/i.test(message) ? 422
      : 502;
    return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
