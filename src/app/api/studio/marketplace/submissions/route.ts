import { NextResponse } from "next/server";
import { sessionUser, adminOrResponse, marketplaceErrorResponse, parseBody, unauthorized } from "../_shared";
import { submitResource, submitVersion, withdrawResource } from "@/lib/marketplace/service";
export async function POST(request: Request) {
  const user = await sessionUser(); if (!user) return unauthorized();
  const a = adminOrResponse(); if ("response" in a) return a.response;
  const body = await parseBody(request); if (!body) return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  try {
    if (body.action === "resource") {
      const r = await submitResource(a.admin, { userId: user.id, slug: String(body.slug ?? ""), name: String(body.name ?? ""), description: String(body.description ?? ""), category: String(body.category ?? ""), tags: Array.isArray(body.tags) ? body.tags.map(String) : [], pricingModel: String(body.pricing_model ?? ""), priceMinor: body.price_minor ?? null, currency: typeof body.currency === "string" ? body.currency : undefined, license: String(body.license ?? ""), attestation: body.attestation === true });
      return NextResponse.json({ resource: r }, { status: 201, headers: { "Cache-Control": "no-store" } });
    }
    if (body.action === "version") {
      if (typeof body.resource_id !== "string" || typeof body.version !== "string" || !("payload" in body)) return NextResponse.json({ error: "resource_id, version and payload are required." }, { status: 400 });
      const r = await submitVersion(a.admin, { userId: user.id, resourceId: body.resource_id, version: body.version, payload: body.payload, changelog: typeof body.changelog === "string" ? body.changelog : undefined });
      return NextResponse.json({ version: r }, { status: 201, headers: { "Cache-Control": "no-store" } });
    }
    if (body.action === "withdraw") {
      if (typeof body.resource_id !== "string") return NextResponse.json({ error: "resource_id is required." }, { status: 400 });
      const r = await withdrawResource(a.admin, { userId: user.id, resourceId: body.resource_id });
      return NextResponse.json({ resource: r }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ error: "action must be resource, version or withdraw." }, { status: 400 });
  } catch (e) { return marketplaceErrorResponse(e); }
}
