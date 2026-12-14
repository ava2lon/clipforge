import { NextResponse } from "next/server";
import {
  hashInviteToken,
  isMigrationPendingError,
  jsonError,
  jsonOk,
  logActivity,
  migrationPendingResponse,
  notifyUsers,
  parseJsonBody,
  requireUser,
} from "@/lib/workspaces/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { inviteEmailMatches } from "@/lib/workspaces/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function loadInvite(token: unknown) {
  if (typeof token !== "string" || token.length < 20 || token.length > 200) return null;
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return null;
  }
  const { data, error } = await admin.from("workspace_invites")
    .select("*").eq("token_hash", hashInviteToken(token)).maybeSingle();
  if (error) {
    if (isMigrationPendingError(error)) throw new Error("WORKSPACE_MIGRATION_PENDING");
    return null;
  }
  return { admin, invite: data };
}

/**
 * Accept an invitation. The signed-in user's email must match the invited
 * email exactly (case-insensitive); a leaked link alone is not enough.
 */
export async function POST(request: Request) {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  let loaded;
  try {
    loaded = await loadInvite(body.token);
  } catch {
    return migrationPendingResponse();
  }
  if (!loaded?.invite) return jsonError("Invitation not found.", 404);
  const { admin, invite } = loaded;
  if (invite.status !== "pending") return jsonError(`This invitation is ${invite.status}.`, 409);
  if (new Date(invite.expires_at).getTime() < Date.now()) {
    await admin.from("workspace_invites").update({ status: "expired", updated_at: new Date().toISOString() }).eq("id", invite.id);
    return jsonError("This invitation has expired. Ask the workspace admin to resend it.", 410);
  }
  if (!inviteEmailMatches(invite.email, session.email)) {
    return jsonError("This invitation was issued to a different email address. Sign in with the invited email to accept.", 403);
  }
  const { data: existing } = await admin.from("workspace_members")
    .select("id").eq("workspace_id", invite.workspace_id).eq("user_id", session.userId).maybeSingle();
  if (existing) return jsonError("You are already a member of this workspace.", 409);
  const { error: memberError } = await admin.from("workspace_members").insert({
    workspace_id: invite.workspace_id,
    user_id: session.userId,
    role: invite.role,
    is_external: invite.is_external,
    client_id: invite.client_id,
    invited_by: invite.invited_by,
  });
  if (memberError) return jsonError("Could not join the workspace.", 500);
  const { error: updateError } = await admin.from("workspace_invites").update({
    status: "accepted", accepted_by: session.userId, accepted_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).eq("id", invite.id);
  if (updateError) return jsonError("Joined, but the invitation could not be marked accepted. Contact an admin.", 500);
  await logActivity(admin, {
    workspaceId: invite.workspace_id, actorId: session.userId, eventType: "invite.accepted",
    summary: "Invitation accepted", metadata: { invite_id: invite.id, role: invite.role },
  });
  await notifyUsers(admin, [invite.invited_by], {
    workspaceId: invite.workspace_id, eventType: "invite.accepted", title: "Your invitation was accepted",
    body: `${session.email ?? "A user"} joined the workspace.`,
    dedupeKey: `invite-accepted:${invite.id}`,
  });
  return jsonOk({ joined: true, workspace_id: invite.workspace_id, role: invite.role }, 201);
}
