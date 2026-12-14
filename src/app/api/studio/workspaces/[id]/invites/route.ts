import { NextResponse } from "next/server";
import {
  generateInviteToken,
  hashInviteToken,
  jsonError,
  jsonOk,
  logActivity,
  notifyUsers,
  parseJsonBody,
  requireWorkspace,
} from "@/lib/workspaces/access";
import { INVITABLE_ROLES, isUuid, normalizeEmail, type WorkspaceRole } from "@/lib/workspaces/roles";
import { assertSeatCap, BillingError } from "@/lib/billing/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const CREATE_LIMIT_PER_DAY = 20;

/**
 * Create an invitation. The raw token is returned exactly once in
 * `inviteUrl`; only its SHA-256 hash is stored. There is no email-sending
 * infrastructure in the stack, so the inviter shares the link themselves.
 */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  const ctx = await requireWorkspace(id, "invites.manage");
  if (ctx instanceof NextResponse) return ctx;
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  const email = normalizeEmail(body.email);
  if (!email) return jsonError("A valid email address is required.", 400);
  const role = body.role as WorkspaceRole;
  if (!INVITABLE_ROLES.includes(role)) {
    return jsonError("Invitations cannot grant the owner role.", 400);
  }
  const isExternal = body.is_external === true;
  const clientId = typeof body.client_id === "string" ? body.client_id : null;
  if (isExternal && !clientId) return jsonError("External invitations must specify a client.", 400);
  if (clientId && !isUuid(clientId)) return jsonError("Invalid client reference.", 400);
  if (clientId) {
    const { data: client } = await ctx.admin.from("clients").select("id").eq("id", clientId).eq("workspace_id", id).maybeSingle();
    if (!client) return jsonError("Client not found in this workspace.", 404);
  }

  try { await assertSeatCap(ctx.admin, id); }
  catch (error) { if (error instanceof BillingError) return jsonError(error.message, error.status); throw error; }
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count: todayCount } = await ctx.admin.from("workspace_invites")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", id).eq("invited_by", ctx.userId).gte("created_at", since);
  if ((todayCount ?? 0) >= CREATE_LIMIT_PER_DAY) {
    return jsonError("Invitation limit reached for today. Try again tomorrow.", 429);
  }
  const { data: pending } = await ctx.admin.from("workspace_invites")
    .select("id").eq("workspace_id", id).eq("email", email).eq("status", "pending").maybeSingle();
  if (pending) return jsonError("A pending invitation already exists for this email. Resend or revoke it first.", 409);

  const token = generateInviteToken();
  const { data: invite, error } = await ctx.admin.from("workspace_invites").insert({
    workspace_id: id,
    email,
    role,
    is_external: isExternal,
    client_id: clientId,
    token_hash: hashInviteToken(token),
    invited_by: ctx.userId,
  }).select("id, email, role, status, expires_at, created_at").single();
  if (error || !invite) return jsonError("Could not create invitation.", 500);

  await logActivity(ctx.admin, {
    workspaceId: id, actorId: ctx.userId, eventType: "invite.created",
    summary: `Invitation created for ${email}`, metadata: { invite_id: invite.id, role },
  });
  const { data: profile } = await ctx.admin.from("profiles").select("id").eq("email", email).maybeSingle();
  if (profile?.id) {
    await notifyUsers(ctx.admin, [profile.id], {
      workspaceId: id, eventType: "invite.created", title: "You were invited to a workspace",
      body: "Accept the invitation link shared by the workspace admin to join.",
      dedupeKey: `invite:${invite.id}`,
    });
  }
  return jsonOk({
    invite,
    inviteUrl: `/dashboard/workspace/accept?token=${token}`,
    note: "Share this link with the invitee through your own channel. It expires in 7 days and can be used once.",
  }, 201);
}

export async function GET(_request: Request, { params }: Ctx) {
  const { id } = await params;
  const ctx = await requireWorkspace(id, "invites.manage");
  if (ctx instanceof NextResponse) return ctx;
  const { data, error } = await ctx.admin.from("workspace_invites")
    .select("id, email, role, is_external, client_id, status, expires_at, resend_count, last_sent_at, created_at, accepted_at")
    .eq("workspace_id", id).order("created_at", { ascending: false }).limit(100);
  if (error) return jsonError("Could not load invitations.", 500);
  return jsonOk({ invites: data ?? [] });
}
