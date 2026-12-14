import { NextResponse } from "next/server";
import { sessionUser, adminOrResponse, marketplaceErrorResponse, unauthorized } from "../../../_shared";
import { listResourceVersions } from "@/lib/marketplace/service";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await sessionUser(); if (!user) return unauthorized();
  const a = adminOrResponse(); if ("response" in a) return a.response;
  try { const { id } = await params; const versions = await listResourceVersions(a.admin, decodeURIComponent(id), { userId: user.id }); return NextResponse.json({ versions }, { headers: { "Cache-Control": "no-store" } }); }
  catch (e) { return marketplaceErrorResponse(e); }
}
