import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ jobId: string; filename: string }> };

/**
 * Short-lived, ownership-gated media delivery for private rendered clips.
 *
 * Used by social publishing providers that require a publicly reachable media
 * URL (Meta file_url uploads) and by any caller that needs time-boxed access
 * to a user-owned artifact without making the bucket permanently public.
 *
 * - Verifies the requesting user owns the job's project.
 * * Issues a Supabase signed URL valid for 10 minutes (never permanent).
 * * Never returns storage credentials or the underlying object path.
 */
export async function GET(_request: Request, { params }: RouteContext) {
  const { jobId, filename } = await params;
  if (!/^[a-f0-9-]{36}$/.test(jobId)) {
    return NextResponse.json({ error: "Invalid job reference." }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const { data: job, error: jobError } = await supabase
    .from("jobs")
    .select("id, project_id")
    .eq("id", jobId)
    .maybeSingle();
  if (jobError || !job) return NextResponse.json({ error: "Media not found." }, { status: 404 });

  const { data: project } = await supabase
    .from("projects")
    .select("user_id")
    .eq("id", job.project_id)
    .maybeSingle();
  if (!project || project.user_id !== user.id) {
    return NextResponse.json({ error: "Media not found." }, { status: 404 });
  }

  const path = `publishing/${user.id}/${jobId}/${encodeURIComponent(filename)}`;
  const admin = createAdminClient();
  const { data: signed, error: signingError } = await admin.storage
    .from("generated-clips")
    .createSignedUrl(path, 600, { download: filename });

  if (signingError || !signed?.signedUrl) {
    console.error("Could not sign media for delivery:", signingError);
    return NextResponse.json({ error: "Media is staged but could not be delivered." }, { status: 500 });
  }

  return NextResponse.redirect(signed.signedUrl, { status: 302 });
}
