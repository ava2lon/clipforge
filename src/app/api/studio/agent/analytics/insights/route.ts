import { NextResponse } from "next/server";
import { agentErrorResponse, jsonOk, requireAgentUser } from "../../_shared";
import { getStudioAnalyticsInsights } from "@/services/ava2lon-studio";

export async function POST() {
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  try {
    return jsonOk(await getStudioAnalyticsInsights(auth.userId));
  } catch (error) {
    return agentErrorResponse(error, "Could not load analytics insights.");
  }
}
