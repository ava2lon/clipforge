import { NextResponse } from "next/server";
import { sessionUser, adminOrResponse, marketplaceErrorResponse, queryParam, unauthorized } from "../_shared";
import { getInstalledPayloads } from "@/lib/marketplace/service";
export async function GET(request: Request) {
  const user = await sessionUser(); if (!user) return unauthorized();
  const a = adminOrResponse(); if ("response" in a) return a.response;
  try {
    const cats = queryParam(request, "categories"); const categories = cats ? cats.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
    const installed = await getInstalledPayloads(a.admin, { userId: user.id, workspaceId: queryParam(request, "workspace_id"), categories });
    return NextResponse.json({ installed }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return marketplaceErrorResponse(e); }
}
