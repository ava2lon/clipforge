import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  hashInviteToken, jsonError, jsonOk, logActivity, parseJsonBody, requireUser,
} from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const body = await parseJsonBody(request);
  if (!body || typeof body.token !== "string") return jsonError("An invitation token is required.", 400);
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return jsonError("Workspace service is not configured.", 503);
  }
  const { data: invite } = await admin.from("workspace_invites")
    .select("*").eq("token_hash", hashInviteToken(body.token)).maybeSingle();
  if (!invite) return jsonError("Invitation not found.", 404);
  if (invite.status !== "pending") return jsonError(`This invitation is ${invite.status}.`, 409);
  const { error } = await admin.from("workspace_invites")
    .update({ status: "declined", updated_at: new Date().toISOString() }).eq("id", invite.id);
  if (error) return jsonError("Could not decline invitation.", 500);
  await logActivity(admin, {
    workspaceId: invite.workspace_id, actorId: session.userId, eventType: "invite.declined",
    summary: "Invitation declined", metadata: { invite_id: invite.id },
  });
  return jsonOk({ declined: true });
}
