import { NextRequest, NextResponse } from "next/server";
import { agentErrorResponse, jsonOk, noStore, requireAgentUser, WORKFLOW_ID_RE } from "../../_shared";
import { getStudioAgentWorkflow } from "@/services/ava2lon-studio";

type RouteContext = { params: Promise<{ workflowId: string }> };

export async function GET(_request: NextRequest, { params }: RouteContext) {
  const { workflowId } = await params;
  if (!WORKFLOW_ID_RE.test(workflowId)) {
    return NextResponse.json({ error: "Invalid workflow reference." }, { status: 400, headers: noStore });
  }
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  try {
    return jsonOk(await getStudioAgentWorkflow(auth.userId, workflowId));
  } catch (error) {
    return agentErrorResponse(error, "Could not load the agent workflow.");
  }
}
