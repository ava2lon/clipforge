import { NextRequest, NextResponse } from "next/server";
import { agentErrorResponse, jsonOk, noStore, parseJsonObject, requireAgentUser, UUID_RE } from "../../_shared";
import { getStudioAnalyticsReview } from "@/services/ava2lon-studio";

export async function POST(request: NextRequest) {
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  const body = (await parseJsonObject(request)) ?? {};
  let workerJobId: string | null = null;
  const jobId = typeof body.jobId === "string" ? body.jobId : null;
  if (jobId) {
    if (!UUID_RE.test(jobId)) {
      return NextResponse.json({ error: "jobId must be a Supabase job UUID." }, { status: 400, headers: noStore });
    }
    const { data: job, error: jobError } = await auth.supabase
      .from("jobs")
      .select("id, project_id, worker_node_id")
      .eq("id", jobId)
      .maybeSingle();
    if (jobError || !job?.worker_node_id) {
      return NextResponse.json({ error: "Source job not found." }, { status: 404, headers: noStore });
    }
    const { data: project, error: projectError } = await auth.supabase
      .from("projects")
      .select("id")
      .eq("id", job.project_id)
      .eq("user_id", auth.userId)
      .maybeSingle();
    if (projectError || !project) {
      return NextResponse.json({ error: "Source job not found." }, { status: 404, headers: noStore });
    }
    workerJobId = job.worker_node_id;
  }
  try {
    return jsonOk(await getStudioAnalyticsReview(auth.userId, workerJobId));
  } catch (error) {
    return agentErrorResponse(error, "Analytics review failed.");
  }
}
