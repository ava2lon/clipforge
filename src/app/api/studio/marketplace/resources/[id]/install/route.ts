import { NextResponse } from "next/server";
import { sessionUser, adminOrResponse, marketplaceErrorResponse, parseBody, unauthorized } from "../../../_shared";
import { installResource } from "@/lib/marketplace/service";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await sessionUser(); if (!user) return unauthorized();
  const a = adminOrResponse(); if ("response" in a) return a.response;
  const body = await parseBody(request); if (!body) return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  try {
    const { id } = await params;
    const result = await installResource(a.admin, { userId: user.id, workspaceId: typeof body.workspace_id === "string" ? body.workspace_id : null, resourceId: decodeURIComponent(id), versionId: typeof body.version_id === "string" ? body.version_id : undefined });
    return NextResponse.json({ installation: result }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (e) { return marketplaceErrorResponse(e); }
}
