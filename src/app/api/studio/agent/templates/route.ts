import { NextResponse } from "next/server";
import { agentErrorResponse, jsonOk, requireAgentUser } from "../_shared";
import { getStudioAgentTemplates } from "@/services/ava2lon-studio";

export async function GET() {
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  try {
    return jsonOk(await getStudioAgentTemplates());
  } catch (error) {
    return agentErrorResponse(error, "Could not load workflow templates.");
  }
}
