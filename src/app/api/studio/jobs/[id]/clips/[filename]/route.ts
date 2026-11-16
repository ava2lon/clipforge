import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getStudioClip } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string; filename: string }> };

export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id, filename } = await params;
  if (!/^[a-f0-9-]{36}$/.test(id) || !/^clip-\d{2}\.mp4$/.test(filename)) {
    return NextResponse.json({ error: "Invalid clip reference." }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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
    const upstream = await getStudioClip(job.worker_node_id, filename, request.headers.get("range") || undefined);
    const headers = new Headers({
      "Content-Type": "video/mp4",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `${request.nextUrl.searchParams.get("download") === "1" ? "attachment" : "inline"}; filename="${filename}"`,
    });
    for (const name of ["accept-ranges", "content-range", "content-length"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new NextResponse(upstream.body, { status: upstream.status, headers });
  } catch (error) {
    console.error("Studio clip retrieval failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not retrieve this clip." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
