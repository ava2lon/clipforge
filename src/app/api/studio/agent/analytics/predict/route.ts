import { NextRequest, NextResponse } from "next/server";
import { agentErrorResponse, jsonOk, noStore, parseJsonObject, requireAgentUser } from "../../_shared";
import { buildPredictionRequest } from "@/features/analytics/analytics-adapter";
import { predictStudioAnalytics } from "@/services/ava2lon-studio";

export async function POST(request: NextRequest) {
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  const body = await parseJsonObject(request);
  if (!body) return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400, headers: noStore });
  let features: Record<string, unknown>;
  try {
    features = buildPredictionRequest({
      platform: String(body.platform ?? ""),
      durationSeconds: typeof body.duration_seconds === "number" ? body.duration_seconds : null,
      topicsText: Array.isArray(body.topics) ? body.topics.join(",") : String(body.topics ?? ""),
      publishHourLocal: typeof body.publish_hour_local === "number" ? body.publish_hour_local : null,
      expectedViews: typeof body.expected_views === "number" ? body.expected_views : null,
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid prediction request." }, { status: 400, headers: noStore });
  }
  try {
    return jsonOk(await predictStudioAnalytics(auth.userId, features));
  } catch (error) {
    return agentErrorResponse(error, "Prediction failed.");
  }
}
