import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { projectId?: string; storagePath?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const projectId = body.projectId?.trim();
  const storagePath = body.storagePath?.trim();
  const expectedPrefix = projectId ? `${user.id}/${projectId}/` : "";

  if (!projectId || !storagePath || !storagePath.startsWith(expectedPrefix) || storagePath.includes("..")) {
    return NextResponse.json({ error: "Invalid project ID or storage path." }, { status: 400 });
  }

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .update({ storage_path: storagePath, status: "queued" })
    .eq("id", projectId)
    .eq("user_id", user.id)
    .select("id, storage_path")
    .maybeSingle();

  if (projectError || !project) {
    console.error("Could not attach uploaded source to project:", projectError);
    return NextResponse.json({ error: "Could not attach the uploaded video to this project." }, { status: 500 });
  }

  return NextResponse.json({ success: true, projectId: project.id, storagePath: project.storage_path });
}
