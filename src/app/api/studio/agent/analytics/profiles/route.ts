import { NextRequest, NextResponse } from "next/server";
import { agentErrorResponse, jsonOk, noStore, parseJsonObject, requireAgentUser } from "../../_shared";
import {
  applyStudioOptimizationProfile,
  listStudioOptimizationProfiles,
  proposeStudioOptimizationProfile,
  rollbackStudioOptimizationProfile,
} from "@/services/ava2lon-studio";

export async function GET() {
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  try {
    return jsonOk(await listStudioOptimizationProfiles(auth.userId));
  } catch (error) {
    return agentErrorResponse(error, "Could not list optimization profiles.");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAgentUser();
  if (auth instanceof NextResponse) return auth;
  const body = await parseJsonObject(request);
  if (!body) return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400, headers: noStore });
  const action = body.action;
  try {
    if (action === "propose") return jsonOk(await proposeStudioOptimizationProfile(auth.userId), 201);
    if (action === "rollback") return jsonOk(await rollbackStudioOptimizationProfile(auth.userId));
    if (action === "apply") {
      const version = body.version;
      if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
        return NextResponse.json({ error: "version must be a positive integer." }, { status: 400, headers: noStore });
      }
      return jsonOk(await applyStudioOptimizationProfile(auth.userId, version));
    }
    return NextResponse.json({ error: "action must be propose, apply, or rollback." }, { status: 400, headers: noStore });
  } catch (error) {
    return agentErrorResponse(error, "Optimization profile action failed.");
  }
}
