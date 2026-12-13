import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { regenerateStudioClipMetadata } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string; filename: string }> };

const TONES = ["informative", "entertaining", "motivational", "neutral"];

export async function POST(request: NextRequest, { params }: RouteContext) {
  const { id, filename } = await params;
  if (!/^[a-f0-9-]{36}$/.test(id) || !/^clip-\d{2}\.mp4$/.test(filename)) {
    return NextResponse.json({ error: "Invalid clip reference." }, { status: 400 });
  }
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: { preset_id?: unknown; tone?: unknown; title_override?: unknown; description_override?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Metadata request must be a JSON object." }, { status: 400 });
  }
  const payload: { preset_id?: string; tone?: string; title_override?: string; description_override?: string } = {};
  if (body.preset_id !== undefined) {
    if (typeof body.preset_id !== "string" || body.preset_id.length > 40) {
      return NextResponse.json({ error: "preset_id must be a string of at most 40 characters." }, { status: 400 });
    }
    payload.preset_id = body.preset_id;
  }
  if (body.tone !== undefined) {
    if (typeof body.tone !== "string" || !TONES.includes(body.tone)) {
      return NextResponse.json({ error: "tone must be informative, entertaining, motivational, or neutral." }, { status: 400 });
    }
    payload.tone = body.tone;
  }
  if (body.title_override !== undefined) {
    if (typeof body.title_override !== "string" || body.title_override.length > 100) {
      return NextResponse.json({ error: "title_override must be a string of at most 100 characters." }, { status: 400 });
    }
    payload.title_override = body.title_override;
  }
  if (body.description_override !== undefined) {
    if (typeof body.description_override !== "string" || body.description_override.length > 600) {
      return NextResponse.json({ error: "description_override must be a string of at most 600 characters." }, { status: 400 });
    }
    payload.description_override = body.description_override;
  }

  const { data: job, error: jobError } = await supabase
    .from("jobs")
    .select("id, project_id, worker_node_id")
    .eq("id", id)
    .maybeSingle();
  if (jobError || !job?.worker_node_id) {
    return NextResponse.json({ error: "Clip not found." }, { status: 404 });
  }
  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id")
    .eq("id", job.project_id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (projectError || !project) {
    return NextResponse.json({ error: "Clip not found." }, { status: 404 });
  }

  try {
    const result = await regenerateStudioClipMetadata(job.worker_node_id, filename, payload);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Metadata regeneration failed.";
    const isValidation = /invalid|not present in the transcript|exceeds|unknown export preset|unsupported/i.test(message);
    console.error("Studio metadata regeneration failed:", message);
    return NextResponse.json(
      { error: message },
      { status: isValidation ? 422 : 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
