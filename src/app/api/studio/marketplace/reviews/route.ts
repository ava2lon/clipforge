import { NextResponse } from "next/server";
import { sessionUser, adminOrResponse, marketplaceErrorResponse, parseBody, unauthorized } from "../_shared";
import { upsertReview } from "@/lib/marketplace/service";
export async function POST(request: Request) {
  const user = await sessionUser(); if (!user) return unauthorized();
  const a = adminOrResponse(); if ("response" in a) return a.response;
  const body = await parseBody(request); if (!body) return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  if (typeof body.resource_id !== "string" || !Number.isInteger(body.rating)) return NextResponse.json({ error: "resource_id and integer rating are required." }, { status: 400 });
  try { const result = await upsertReview(a.admin, { userId: user.id, resourceId: body.resource_id, rating: body.rating, body: typeof body.body === "string" ? body.body : undefined }); return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } }); }
  catch (e) { return marketplaceErrorResponse(e); }
}
