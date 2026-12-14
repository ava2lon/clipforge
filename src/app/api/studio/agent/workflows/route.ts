import { NextRequest, NextResponse } from "next/server";
import {
  agentErrorResponse,
  jsonOk,
  noStore,
  parseJsonObject,
  requireAgentUser,
  UUID_RE,
  WORKER_RE,
} from "../_shared";
import {
  createStudioAgentWorkflow,
  listStudioAgentWorkflows,
} from "@/services/ava2lon-studio";

export async function GET() {
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  try {
    const result = await listStudioAgentWorkflows(auth.userId);
    return jsonOk(result);
  } catch (error) {
    return agentErrorResponse(error, "Could not list agent workflows.");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;

  const body = await parseJsonObject(request);
  if (!body) return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400, headers: noStore });
  const name = body.name;
  const config = body.config;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 120) {
    return NextResponse.json({ error: "Workflow name is required (max 120 characters)." }, { status: 400, headers: noStore });
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    return NextResponse.json({ error: "Workflow config must be a JSON object." }, { status: 400, headers: noStore });
  }

  // Ownership defense-in-depth: when the workflow starts from an existing
  // job, verify that job belongs to the signed-in user and that the worker
  // ID matches the stored row before the backend sees the request.
  const cfg = config as Record<string, unknown>;
  const source = cfg.source as Record<string, unknown> | undefined;
  if (source && source.type === "existing_job" && typeof source.supabase_job_id === "string" && source.supabase_job_id) {
    if (!UUID_RE.test(source.supabase_job_id)) {
      return NextResponse.json({ error: "config.source.supabase_job_id must be a UUID." }, { status: 400, headers: noStore });
    }
    const { data: job, error: jobError } = await auth.supabase
      .from("jobs")
      .select("id, project_id, worker_node_id")
      .eq("id", source.supabase_job_id)
      .maybeSingle();
    if (jobError || !job) return NextResponse.json({ error: "Source job not found." }, { status: 404, headers: noStore });
    const { data: project, error: projectError } = await auth.supabase
      .from("projects")
      .select("id")
      .eq("id", job.project_id)
      .eq("user_id", auth.userId)
      .maybeSingle();
    if (projectError || !project) return NextResponse.json({ error: "Source job not found." }, { status: 404, headers: noStore });
    const worker = typeof source.worker_job_id === "string" ? source.worker_job_id : "";
    if (!WORKER_RE.test(worker)) {
      return NextResponse.json({ error: "config.source.worker_job_id must be a 32-hex worker job ID." }, { status: 400, headers: noStore });
    }
    if (job.worker_node_id && job.worker_node_id !== worker) {
      return NextResponse.json({ error: "worker_job_id does not match the selected job." }, { status: 422, headers: noStore });
    }
    if (!job.worker_node_id) {
      return NextResponse.json({ error: "The selected job has no worker linkage and cannot start a workflow." }, { status: 422, headers: noStore });
    }
  }

  try {
    const workflow = await createStudioAgentWorkflow(auth.userId, name.trim(), cfg);
    return jsonOk(workflow, 201);
  } catch (error) {
    return agentErrorResponse(error, "Could not create the agent workflow.");
  }
}
