import { NextResponse } from "next/server";
import { sessionUser, adminOrResponse, marketplaceErrorResponse, parseBody, unauthorized } from "../_shared";
import { registerCreator, myCreatorResources } from "@/lib/marketplace/service";
export async function GET() {
  const user = await sessionUser(); if (!user) return unauthorized();
  const a = adminOrResponse(); if ("response" in a) return a.response;
  try { const result = await myCreatorResources(a.admin, user.id); return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } }); }
  catch (e) { return marketplaceErrorResponse(e); }
}
export async function POST(request: Request) {
  const user = await sessionUser(); if (!user) return unauthorized();
  const a = adminOrResponse(); if ("response" in a) return a.response;
  const body = await parseBody(request); if (!body) return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  if (typeof body.slug !== "string" || typeof body.display_name !== "string") return NextResponse.json({ error: "slug and display_name are required." }, { status: 400 });
  try { const creator = await registerCreator(a.admin, { userId: user.id, slug: body.slug, displayName: body.display_name, bio: typeof body.bio === "string" ? body.bio : undefined }); return NextResponse.json({ creator }, { status: 201, headers: { "Cache-Control": "no-store" } }); }
  catch (e) { return marketplaceErrorResponse(e); }
}
