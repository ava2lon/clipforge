import { NextRequest, NextResponse } from "next/server";
import {
  agentErrorResponse,
  CLIP_FILENAME_RE,
  jsonOk,
  noStore,
  parseJsonObject,
  requireAgentUser,
  WORKFLOW_ID_RE,
} from "../../../_shared";
import {
  agentWorkflowAction,
  approveStudioAgentWorkflow,
  regenerateStudioAgentClip,
} from "@/services/ava2lon-studio";

type RouteContext = { params: Promise<{ workflowId: string }> };
const ACTIONS = ["start", "pause", "resume", "cancel", "approve", "regenerate-clip"] as const;

function validClipList(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 10) return null;
  if (!value.every((v): v is string => typeof v === "string" && CLIP_FILENAME_RE.test(v))) return null;
  return value;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  const { workflowId } = await params;
  if (!WORKFLOW_ID_RE.test(workflowId)) {
    return NextResponse.json({ error: "Invalid workflow reference." }, { status: 400, headers: noStore });
  }
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;

  const body = await parseJsonObject(request);
  if (!body) return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400, headers: noStore });
  const action = body.action;
  if (typeof action !== "string" || !(ACTIONS as readonly string[]).includes(action)) {
    return NextResponse.json({ error: "action must be start, pause, resume, cancel, approve, or regenerate-clip." }, { status: 400, headers: noStore });
  }

  try {
    if (action === "approve") {
      const approved = validClipList(body.approved);
      const rejected = validClipList(body.rejected);
      if (!approved || !rejected) {
        return NextResponse.json({ error: "approved/rejected must be lists of clip filenames." }, { status: 400, headers: noStore });
      }
      return jsonOk(await approveStudioAgentWorkflow(auth.userId, workflowId, approved, rejected));
    }
    if (action === "regenerate-clip") {
      const filename = body.filename;
      if (typeof filename !== "string" || !CLIP_FILENAME_RE.test(filename)) {
        return NextResponse.json({ error: "filename must be a clip filename such as clip-01.mp4." }, { status: 400, headers: noStore });
      }
      return jsonOk(await regenerateStudioAgentClip(auth.userId, workflowId, filename));
    }
    return jsonOk(await agentWorkflowAction(auth.userId, workflowId, action as "start" | "pause" | "resume" | "cancel"));
  } catch (error) {
    return agentErrorResponse(error, "Agent workflow action failed.");
  }
}
