import { NextRequest, NextResponse } from "next/server";
import { agentErrorResponse, jsonOk, noStore, parseJsonObject, requireAgentUser, WORKER_RE } from "../../../../_shared";
import { buildObservationInput, PREDICT_PLATFORMS } from "@/features/analytics/analytics-adapter";
import {
  addStudioExperimentObservation,
  evaluateStudioExperiment,
} from "@/services/ava2lon-studio";

type RouteContext = { params: Promise<{ experimentId: string }> };

export async function POST(request: NextRequest, { params }: RouteContext) {
  const { experimentId } = await params;
  if (!WORKER_RE.test(experimentId)) {
    return NextResponse.json({ error: "Invalid experiment reference." }, { status: 400, headers: noStore });
  }
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  const body = await parseJsonObject(request);
  if (!body) return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400, headers: noStore });
  const action = body.action;
  try {
    if (action === "evaluate") {
      return jsonOk(await evaluateStudioExperiment(auth.userId, experimentId));
    }
    if (action === "observe") {
      if (typeof body.value !== "number") {
        return NextResponse.json({ error: "value must be a number." }, { status: 400, headers: noStore });
      }
      const observation = buildObservationInput({
        variant: String(body.variant ?? ""),
        value: body.value,
        observationId: typeof body.observation_id === "string" ? body.observation_id : undefined,
      });
      const payload: Record<string, unknown> = { ...observation, source: "manual_measurement" };
      if (typeof body.platform === "string" && body.platform) {
        const platform = body.platform.toLowerCase();
        if (!(PREDICT_PLATFORMS as readonly string[]).includes(platform)) {
          return NextResponse.json({ error: "platform is not supported." }, { status: 400, headers: noStore });
        }
        payload.platform = platform;
      }
      if (typeof body.window_id === "string" && body.window_id) payload.window_id = body.window_id.slice(0, 120);
      return jsonOk(await addStudioExperimentObservation(auth.userId, experimentId, payload), 201);
    }
    return NextResponse.json({ error: "action must be observe or evaluate." }, { status: 400, headers: noStore });
  } catch (error) {
    if (error instanceof Error && /Variant label|finite number/.test(error.message)) {
      return NextResponse.json({ error: error.message }, { status: 400, headers: noStore });
    }
    return agentErrorResponse(error, "Experiment action failed.");
  }
}
