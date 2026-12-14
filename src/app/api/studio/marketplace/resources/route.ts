import { NextResponse } from "next/server";
import { sessionUser, adminOrResponse, marketplaceErrorResponse, queryParam, unauthorized } from "../_shared";
import { listResources } from "@/lib/marketplace/service";
export async function GET(request: Request) {
  const user = await sessionUser(); if (!user) return unauthorized();
  const a = adminOrResponse(); if ("response" in a) return a.response;
  try {
    const limitRaw = Number(queryParam(request, "limit") ?? 100); const offsetRaw = Number(queryParam(request, "offset") ?? 0);
    const result = await listResources(a.admin, {
      search: queryParam(request, "search") ?? undefined, category: queryParam(request, "category") ?? undefined,
      tag: queryParam(request, "tag") ?? undefined, pricing: queryParam(request, "pricing") ?? undefined,
      sort: queryParam(request, "sort") ?? undefined, featuredOnly: queryParam(request, "featured") === "true",
      limit: Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, Math.trunc(limitRaw))) : 100,
      offset: Number.isFinite(offsetRaw) ? Math.max(0, Math.trunc(offsetRaw)) : 0,
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return marketplaceErrorResponse(e); }
}
