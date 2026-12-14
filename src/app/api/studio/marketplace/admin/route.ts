import { NextResponse } from "next/server";
import { sessionUser, adminOrResponse, marketplaceErrorResponse, parseBody, requireAdminUser } from "../_shared";
import { listModerationQueue, moderateVersion, hideReview, refundMarketplacePurchase } from "@/lib/marketplace/service";
export async function GET() {
  const user = await sessionUser(); const denied = requireAdminUser(user); if (denied) return denied;
  const a = adminOrResponse(); if ("response" in a) return a.response;
  try { const q = await listModerationQueue(a.admin); return NextResponse.json(q, { headers: { "Cache-Control": "no-store" } }); }
  catch (e) { return marketplaceErrorResponse(e); }
}
export async function POST(request: Request) {
  const user = await sessionUser(); const denied = requireAdminUser(user); if (denied) return denied;
  const a = adminOrResponse(); if ("response" in a) return a.response;
  const body = await parseBody(request); if (!body) return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  try {
    if (body.action === "approve_version" || body.action === "reject_version") {
      if (typeof body.version_id !== "string") return NextResponse.json({ error: "version_id is required." }, { status: 400 });
      const r = await moderateVersion(a.admin, { actorId: user!.id, versionId: body.version_id, action: body.action === "approve_version" ? "approve" : "reject", reason: typeof body.reason === "string" ? body.reason : undefined });
      return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
    }
    if (body.action === "hide_review") {
      if (typeof body.review_id !== "string") return NextResponse.json({ error: "review_id is required." }, { status: 400 });
      const r = await hideReview(a.admin, { actorId: user!.id, reviewId: body.review_id });
      return NextResponse.json({ review: r }, { headers: { "Cache-Control": "no-store" } });
    }
    if (body.action === "refund_purchase") {
      if (typeof body.purchase_id !== "string") return NextResponse.json({ error: "purchase_id is required." }, { status: 400 });
      const r = await refundMarketplacePurchase(a.admin, { actorId: user!.id, purchaseId: body.purchase_id, reason: typeof body.reason === "string" ? body.reason : undefined });
      return NextResponse.json({ purchase: r }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ error: "Unknown admin action." }, { status: 400 });
  } catch (e) { return marketplaceErrorResponse(e); }
}
