import { NextResponse } from "next/server";
import { sessionUser, adminOrResponse, marketplaceErrorResponse, parseBody, unauthorized } from "../../_shared";
import { respondToReview, reportReview } from "@/lib/marketplace/service";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await sessionUser(); if (!user) return unauthorized();
  const a = adminOrResponse(); if ("response" in a) return a.response;
  const body = await parseBody(request); if (!body) return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  try {
    const { id } = await params;
    if (body.action === "respond") { if (typeof body.response !== "string") return NextResponse.json({ error: "response is required." }, { status: 400 }); const r = await respondToReview(a.admin, { userId: user.id, reviewId: decodeURIComponent(id), response: body.response }); return NextResponse.json({ review: r }, { headers: { "Cache-Control": "no-store" } }); }
    if (body.action === "report") { const r = await reportReview(a.admin, { userId: user.id, reviewId: decodeURIComponent(id) }); return NextResponse.json({ review: r }, { headers: { "Cache-Control": "no-store" } }); }
    return NextResponse.json({ error: "action must be respond or report." }, { status: 400 });
  } catch (e) { return marketplaceErrorResponse(e); }
}
