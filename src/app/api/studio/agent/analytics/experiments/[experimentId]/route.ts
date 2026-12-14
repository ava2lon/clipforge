import { NextRequest, NextResponse } from "next/server";
import { agentErrorResponse, jsonOk, noStore, requireAgentUser, WORKER_RE } from "../../../_shared";
import { getStudioExperiment } from "@/services/ava2lon-studio";

type RouteContext = { params: Promise<{ experimentId: string }> };

export async function GET(_request: NextRequest, { params }: RouteContext) {
  const { experimentId } = await params;
  if (!WORKER_RE.test(experimentId)) {
    return NextResponse.json({ error: "Invalid experiment reference." }, { status: 400, headers: noStore });
  }
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  try {
    return jsonOk(await getStudioExperiment(auth.userId, experimentId));
  } catch (error) {
    return agentErrorResponse(error, "Could not load the experiment.");
  }
}
