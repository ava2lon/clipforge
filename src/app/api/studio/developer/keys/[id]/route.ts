import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DeveloperAdminError, revokeDeveloperKey, rotateDeveloperKey } from "@/lib/developer/admin";
import { jsonError, jsonOk, parseJsonBody, requireUser } from "@/lib/workspaces/access";
import { isUuid } from "@/lib/workspaces/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const { id } = await params;
  if (!isUuid(id)) return jsonError("A valid key id is required.", 400);
  let admin;
  try { admin = createAdminClient(); } catch { return jsonError("Developer service is not configured.", 503); }
  try {
    await revokeDeveloperKey(admin, id, session.userId);
    return jsonOk({ revoked: true, id });
  } catch (err) {
    if (err instanceof DeveloperAdminError) return jsonError(err.message, err.status);
    return jsonError("Could not revoke API key.", 500);
  }
}

/** Rotate: revoke old key immediately, return a fresh secret once. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const { id } = await params;
  if (!isUuid(id)) return jsonError("A valid key id is required.", 400);
  const body = await parseJsonBody(request).catch(() => null);
  if (body && body.action !== undefined && body.action !== "rotate") return jsonError("action must be rotate.", 400);
  let admin;
  try { admin = createAdminClient(); } catch { return jsonError("Developer service is not configured.", 503); }
  try {
    const rotated = await rotateDeveloperKey(admin, id, session.userId);
    return jsonOk({ key: rotated.key, secret: rotated.secret, secret_shown_once: true });
  } catch (err) {
    if (err instanceof DeveloperAdminError) return jsonError(err.message, err.status);
    return jsonError("Could not rotate API key.", 500);
  }
}
