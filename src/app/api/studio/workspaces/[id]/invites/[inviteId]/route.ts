import { NextResponse } from "next/server";
import {
  generateInviteToken,
  hashInviteToken,
  jsonError,
  jsonOk,
  logActivity,
  notifyUsers,
  requireWorkspace,
} from "@/lib/workspaces/access";
import { isUuid } from "@/lib/workspaces/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; inviteId: string }> };

const RESEND_LIMIT_PER_HOUR = 3;

export async function DELETE(_request: Request, { params }: Ctx) {
  const { id, inviteId } = await params;
  if (!isUuid(inviteId)) return jsonError("Invalid invitation reference.", 400);
  const ctx = await requireWorkspace(id, "invites.manage");
  if (ctx instanceof NextResponse) return ctx;
  const { data: invite } = await ctx.admin.from("workspace_invites")
    .select("id, status").eq("workspace_id", id).eq("id", inviteId).maybeSingle();
  if (!invite) return jsonError("Invitation not found.", 404);
  if (invite.status !== "pending") return jsonError("Only pending invitations can be revoked.", 409);
  const { error } = await ctx.admin.from("workspace_invites")
    .update({ status: "revoked", updated_at: new Date().toISOString() }).eq("id", inviteId);
  if (error) return jsonError("Could not revoke invitation.", 500);
  await logActivity(ctx.admin, {
    workspaceId: id, actorId: ctx.userId, eventType: "invite.revoked",
    summary: "Invitation revoked", metadata: { invite_id: inviteId },
  });
  return jsonOk({ revoked: true });
}

/** Resend an invitation: issues a fresh token and resets the 7-day expiry. */
export async function POST(_request: Request, { params }: Ctx) {
  const { id, inviteId } = await params;
  if (!isUuid(inviteId)) return jsonError("Invalid invitation reference.", 400);
  const ctx = await requireWorkspace(id, "invites.manage");
  if (ctx instanceof NextResponse) return ctx;
  const { data: invite } = await ctx.admin.from("workspace_invites")
    .select("*").eq("workspace_id", id).eq("id", inviteId).maybeSingle();
  if (!invite) return jsonError("Invitation not found.", 404);
  if (invite.status === "accepted" || invite.status === "declined" || invite.status === "revoked") {
    return jsonError("This invitation can no longer be used.", 409);
  }
  const lastSent = new Date(invite.last_sent_at).getTime();
  const recent = await ctx.admin.from("workspace_invites")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", id).eq("invited_by", ctx.userId)
    .gte("last_sent_at", new Date(Date.now() - 60 * 60 * 1000).toISOString());
  if (Date.now() - lastSent < 60 * 60 * 1000 && (recent.count ?? 0) >= RESEND_LIMIT_PER_HOUR) {
    return jsonError("Resend limit reached for this hour. Try again later.", 429);
  }
  const token = generateInviteToken();
  const now = new Date();
  const { data: updated, error } = await ctx.admin.from("workspace_invites").update({
    token_hash: hashInviteToken(token),
    status: "pending",
    expires_at: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    resend_count: (invite.resend_count ?? 0) + 1,
    last_sent_at: now.toISOString(),
    updated_at: now.toISOString(),
  }).eq("id", inviteId)
    .select("id, email, role, status, expires_at, resend_count").single();
  if (error || !updated) return jsonError("Could not resend invitation.", 500);
  await logActivity(ctx.admin, {
    workspaceId: id, actorId: ctx.userId, eventType: "invite.resent",
    summary: `Invitation resent to ${invite.email}`, metadata: { invite_id: inviteId },
  });
  const { data: profile } = await ctx.admin.from("profiles").select("id").eq("email", invite.email).maybeSingle();
  if (profile?.id) {
    await notifyUsers(ctx.admin, [profile.id], {
      workspaceId: id, eventType: "invite.resent", title: "A workspace invitation was resent",
      dedupeKey: `invite-resent:${inviteId}:${updated.resend_count}`,
    });
  }
  return jsonOk({
    invite: updated,
    inviteUrl: `/dashboard/workspace/accept?token=${token}`,
    note: "The previous link no longer works. Share this new link; it expires in 7 days.",
  });
}
