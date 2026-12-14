import { NextResponse } from "next/server";
import { sessionUser, adminOrResponse, marketplaceErrorResponse, queryParam, unauthorized } from "../_shared";
import { listInstallations } from "@/lib/marketplace/service";
export async function GET(request: Request) {
  const user = await sessionUser(); if (!user) return unauthorized();
  const a = adminOrResponse(); if ("response" in a) return a.response;
  try { const installations = await listInstallations(a.admin, { userId: user.id, workspaceId: queryParam(request, "workspace_id") }); return NextResponse.json({ installations }, { headers: { "Cache-Control": "no-store" } }); }
  catch (e) { return marketplaceErrorResponse(e); }
}
