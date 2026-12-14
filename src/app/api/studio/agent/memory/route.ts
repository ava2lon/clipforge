import { NextRequest, NextResponse } from "next/server";
import { agentErrorResponse, jsonOk, noStore, parseJsonObject, requireAgentUser } from "../_shared";
import {
  deleteStudioAgentMemory,
  getStudioAgentMemory,
  updateStudioAgentMemory,
} from "@/services/ava2lon-studio";

export async function GET() {
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  try {
    return jsonOk(await getStudioAgentMemory(auth.userId));
  } catch (error) {
    return agentErrorResponse(error, "Could not load agent memory.");
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  const body = await parseJsonObject(request);
  if (!body) return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400, headers: noStore });
  const preferences = body.preferences;
  if (!preferences || typeof preferences !== "object" || Array.isArray(preferences)) {
    return NextResponse.json({ error: "preferences must be a JSON object." }, { status: 400, headers: noStore });
  }
  if (Object.keys(preferences as Record<string, unknown>).length > 64) {
    return NextResponse.json({ error: "Too many preference fields." }, { status: 400, headers: noStore });
  }
  try {
    return jsonOk(await updateStudioAgentMemory(auth.userId, preferences as Record<string, unknown>));
  } catch (error) {
    return agentErrorResponse(error, "Could not save agent memory.");
  }
}

export async function DELETE() {
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  try {
    return jsonOk(await deleteStudioAgentMemory(auth.userId));
  } catch (error) {
    return agentErrorResponse(error, "Could not delete agent memory.");
  }
}
