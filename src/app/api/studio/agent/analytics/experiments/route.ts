import { NextRequest, NextResponse } from "next/server";
import { agentErrorResponse, jsonOk, noStore, parseJsonObject, requireAgentUser } from "../../_shared";
import { PREDICT_PLATFORMS } from "@/features/analytics/analytics-adapter";
import { createStudioExperiment } from "@/services/ava2lon-studio";

const METRICS = [
  "views", "impressions", "watch_time_seconds", "avg_view_duration_seconds",
  "retention_rate", "completion_rate", "likes", "comments", "shares",
  "saves", "audience_size", "follower_growth", "ctr", "engagement_rate",
];

function optString(value: unknown, field: string, max: number): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > max) throw new Error(`${field} must be a string of at most ${max} characters.`);
  return value;
}

export async function POST(request: NextRequest) {
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  const body = await parseJsonObject(request);
  if (!body) return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400, headers: noStore });
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const hypothesis = typeof body.hypothesis === "string" ? body.hypothesis.trim() : "";
  const metric = String(body.metric ?? "").toLowerCase();
  const platform = String(body.platform ?? "").toLowerCase();
  const variants = Array.isArray(body.variants) ? body.variants.map((v) => String(v).trim()).filter(Boolean) : [];
  const minSample = body.min_sample_per_variant;
  if (!name || name.length > 120) return NextResponse.json({ error: "Experiment name is required (max 120 characters)." }, { status: 400, headers: noStore });
  if (!hypothesis || hypothesis.length > 500) return NextResponse.json({ error: "Hypothesis is required (max 500 characters)." }, { status: 400, headers: noStore });
  if (!METRICS.includes(metric)) return NextResponse.json({ error: "metric is not a supported canonical metric." }, { status: 400, headers: noStore });
  if (!(PREDICT_PLATFORMS as readonly string[]).includes(platform)) return NextResponse.json({ error: "platform is not supported." }, { status: 400, headers: noStore });
  if (variants.length !== 2 || new Set(variants).size !== 2) return NextResponse.json({ error: "Exactly two distinct variant labels are required." }, { status: 400, headers: noStore });
  if (typeof minSample !== "number" || !Number.isInteger(minSample) || minSample < 5 || minSample > 10000) {
    return NextResponse.json({ error: "min_sample_per_variant must be an integer between 5 and 10000." }, { status: 400, headers: noStore });
  }
  let windowId: string | null;
  try {
    windowId = optString(body.window_id, "window_id", 120);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid window_id." }, { status: 400, headers: noStore });
  }
  try {
    const experiment = await createStudioExperiment(auth.userId, {
      name, hypothesis, metric, platform, variants,
      min_sample_per_variant: minSample,
      ...(windowId ? { window_id: windowId } : {}),
    });
    return jsonOk(experiment, 201);
  } catch (error) {
    return agentErrorResponse(error, "Could not create the experiment.");
  }
}
