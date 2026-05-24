import { NextResponse } from "next/server";
import type { ClipJobRequest } from "@/services/ai-gateway";

export async function POST(request: Request) {
  const body = (await request.json()) as Partial<ClipJobRequest>;

  if (!body.projectId) {
    return NextResponse.json({ error: "projectId is required." }, { status: 400 });
  }

  return NextResponse.json({
    id: `job_${crypto.randomUUID()}`,
    project_id: body.projectId,
    status: "queued",
    progress: 0,
    stage: "Queued for AI worker",
    eta_seconds: 600
  });
}
