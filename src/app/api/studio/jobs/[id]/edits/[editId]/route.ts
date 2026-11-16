import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getStudioClipEdit, renderStudioClipEdit } from "@/services/ava2lon-studio";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string; editId: string }> };

type OwnerAccess = { job: { worker_node_id: string } } | { error: NextResponse };

async function authorizeOwner(id: string): Promise<OwnerAccess> {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const { data: job, error: jobError } = await supabase
    .from("jobs").select("id, project_id, worker_node_id").eq("id", id).maybeSingle();
  if (jobError || !job?.worker_node_id) return { error: NextResponse.json({ error: "Edit not found." }, { status: 404 }) };
  const { data: project, error: projectError } = await supabase
    .from("projects").select("id").eq("id", job.project_id).eq("user_id", user.id).maybeSingle();
  if (projectError || !project) return { error: NextResponse.json({ error: "Edit not found." }, { status: 404 }) };
  return { job };
}

export async function GET(_request: Request, { params }: RouteContext) {
  const { id, editId } = await params;
  if (!/^[a-f0-9-]{36}$/.test(id) || !/^[a-f0-9]{32}$/.test(editId)) {
    return NextResponse.json({ error: "Invalid edit reference." }, { status: 400 });
  }
  const access = await authorizeOwner(id);
  if ("error" in access) return access.error;
  try {
    const status = await getStudioClipEdit(access.job.worker_node_id, editId);
    return NextResponse.json(status, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Studio edit status failed:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not retrieve edit status." }, { status: 502 });
  }
}

export async function POST(_request: Request, { params }: RouteContext) {
  const { id, editId } = await params;
  if (!/^[a-f0-9-]{36}$/.test(id) || !/^[a-f0-9]{32}$/.test(editId)) {
    return NextResponse.json({ error: "Invalid edit reference." }, { status: 400 });
  }
  const access = await authorizeOwner(id);
  if ("error" in access) return access.error;
  try {
    const status = await renderStudioClipEdit(access.job.worker_node_id, editId);
    return NextResponse.json(status, { status: 202, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Studio edit render submission failed:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not start edited export." }, { status: 502 });
  }
}
