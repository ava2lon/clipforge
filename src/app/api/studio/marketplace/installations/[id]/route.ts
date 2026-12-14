import { NextResponse } from "next/server";
import { sessionUser, adminOrResponse, marketplaceErrorResponse, parseBody, unauthorized } from "../../_shared";
import { manageInstallation } from "@/lib/marketplace/service";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await sessionUser(); if (!user) return unauthorized();
  const a = adminOrResponse(); if ("response" in a) return a.response;
  const body = await parseBody(request); if (!body) return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  const action = body.action;
  if (!["uninstall", "update", "rollback"].includes(action)) return NextResponse.json({ error: "action must be uninstall, update or rollback." }, { status: 400 });
  if (action === "rollback" && typeof body.version_id !== "string") return NextResponse.json({ error: "version_id is required for rollback." }, { status: 400 });
  try { const { id } = await params; const result = await manageInstallation(a.admin, { userId: user.id, installationId: decodeURIComponent(id), action, versionId: typeof body.version_id === "string" ? body.version_id : undefined }); return NextResponse.json({ installation: result }, { headers: { "Cache-Control": "no-store" } }); }
  catch (e) { return marketplaceErrorResponse(e); }
}
