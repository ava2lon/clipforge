import { NextResponse } from "next/server";
import { sessionUser, adminOrResponse, marketplaceErrorResponse, parseBody, unauthorized } from "../../../_shared";
import { createMarketplaceCheckout } from "@/lib/marketplace/service";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await sessionUser(); if (!user) return unauthorized();
  const a = adminOrResponse(); if ("response" in a) return a.response;
  const body = await parseBody(request); if (!body) return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  if ("amount" in body || "amount_minor" in body || "price" in body || "price_minor" in body || "commission_bps" in body || "currency" in body) {
    return NextResponse.json({ error: "Clients must not supply prices, amounts, currency or commission. Choose a resource only; pricing is read server-side." }, { status: 400 });
  }
  try {
    const { id } = await params; const origin = new URL(request.url).origin;
    const result = await createMarketplaceCheckout(a.admin, { userId: user.id, email: user.email ?? "", workspaceId: typeof body.workspace_id === "string" ? body.workspace_id : null, resourceId: decodeURIComponent(id), versionId: typeof body.version_id === "string" ? body.version_id : undefined, callbackUrl: `${origin}/dashboard/marketplace?checkout=return` });
    return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (e) { return marketplaceErrorResponse(e); }
}
