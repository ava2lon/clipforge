import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { downloadStudioJob } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: job, error: jobError } = await supabase
    .from("jobs")
    .select("id, project_id, worker_node_id, artifact_path")
    .eq("id", id)
    .maybeSingle();

  if (jobError || !job?.worker_node_id) {
    return NextResponse.json({ error: "Job not found." }, { status: 404 });
  }

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id")
    .eq("id", job.project_id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (projectError || !project) {
    return NextResponse.json({ error: "Job not found." }, { status: 404 });
  }

  if (job.artifact_path) {
    const { data: signed, error: signingError } = await supabase.storage
      .from("generated-clips")
      .createSignedUrl(job.artifact_path, 60);
    if (signingError || !signed?.signedUrl) {
      console.error("Could not sign generated clip artifact:", signingError);
      return NextResponse.json({ error: "Generated clips are stored but could not be accessed." }, { status: 500 });
    }
    return NextResponse.redirect(signed.signedUrl, { status: 302 });
  }

  try {
    const artifact = await downloadStudioJob(job.worker_node_id);
    const headers = new Headers({
      "Content-Type": artifact.headers.get("content-type") || "application/octet-stream",
      "Content-Disposition": artifact.headers.get("content-disposition") || 'attachment; filename="clipforge-clips.zip"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    const length = artifact.headers.get("content-length");
    if (length) headers.set("Content-Length", length);

    return new NextResponse(artifact.body, { status: 200, headers });
  } catch (error) {
    console.error("Studio artifact download failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Artifact download failed." },
      { status: 502 }
    );
  }
}
