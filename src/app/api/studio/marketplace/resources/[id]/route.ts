import { NextResponse } from "next/server";
import { sessionUser, adminOrResponse, marketplaceErrorResponse, queryParam, unauthorized } from "../../_shared";
import { getResourceDetail } from "@/lib/marketplace/service";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await sessionUser(); if (!user) return unauthorized();
  const a = adminOrResponse(); if ("response" in a) return a.response;
  try {
    const { id } = await params;
    const result = await getResourceDetail(a.admin, decodeURIComponent(id), { userId: user.id, workspaceId: queryParam(request, "workspace_id") });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return marketplaceErrorResponse(e); }
}
