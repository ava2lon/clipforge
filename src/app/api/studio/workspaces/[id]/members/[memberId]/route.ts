import { NextResponse } from "next/server";
import {
  jsonError, jsonOk, logActivity, notifyUsers, parseJsonBody, requireWorkspace,
} from "@/lib/workspaces/access";
import { canGrantRole, canManageMember, isUuid, isWorkspaceRole } from "@/lib/workspaces/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; memberId: string }> };

async function loadMember(ctx: Awaited<ReturnType<typeof requireWorkspace>>, workspaceId: string, memberId: string) {
  if (ctx instanceof NextResponse) return ctx;
  const { data, error } = await ctx.admin
    .from("workspace_members").select("*")
    .eq("workspace_id", workspaceId).eq("user_id", memberId).maybeSingle();
  if (error || !data) return jsonError("Member not found.", 404);
  return data as Record<string, unknown>;
}

async function ownerCount(ctx: Extract<Awaited<ReturnType<typeof requireWorkspace>>, { admin: unknown }>, workspaceId: string): Promise<number> {
  const { count } = await ctx.admin.from("workspace_members")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId).eq("role", "owner");
  return count ?? 0;
}

export async function PATCH(request: Request, { params }: Ctx) {
  const { id, memberId } = await params;
  if (!isUuid(memberId)) return jsonError("Invalid member reference.", 400);
  const ctx = await requireWorkspace(id, "members.manage");
  if (ctx instanceof NextResponse) return ctx;
  const member = await loadMember(ctx, id, memberId);
  if (member instanceof NextResponse) return member;
  if (!canManageMember(ctx.membership.role, member.role)) {
    return jsonError("Your role cannot manage this member.", 403);
  }
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  const patch: Record<string, unknown> = {};
  if (body.role !== undefined) {
    if (!isWorkspaceRole(body.role)) return jsonError("Invalid role.", 400);
    if (body.role !== member.role && !canGrantRole(ctx.membership.role, body.role)) {
      return jsonError("Your role cannot grant this role. Ownership transfers require the current owner.", 403);
    }
    if (member.role === "owner" && body.role !== "owner" && (await ownerCount(ctx, id)) <= 1) {
      return jsonError("A workspace must always have at least one owner.", 409);
    }
    patch.role = body.role;
  }
  if (body.is_external !== undefined) {
    if (typeof body.is_external !== "boolean") return jsonError("is_external must be true or false.", 400);
    if (member.role === "owner" && body.is_external) return jsonError("The workspace owner cannot be an external account.", 400);
    patch.is_external = body.is_external;
  }
  if (body.client_id !== undefined) {
    patch.client_id = body.client_id === null ? null : body.client_id;
    if (body.client_id !== null && !isUuid(body.client_id)) return jsonError("Invalid client reference.", 400);
  }
  if (patch.is_external === true && !patch.client_id && !member.client_id) {
    return jsonError("External members must be linked to a client.", 400);
  }
  if (Object.keys(patch).length === 0) return jsonError("Nothing to update.", 400);
  patch.updated_at = new Date().toISOString();
  const { data, error } = await ctx.admin.from("workspace_members").update(patch)
    .eq("workspace_id", id).eq("user_id", memberId).select("*").single();
  if (error || !data) return jsonError("Could not update member.", 500);
  await logActivity(ctx.admin, {
    workspaceId: id, actorId: ctx.userId, eventType: "member.updated",
    summary: "Member role or access changed", metadata: { user_id: memberId, fields: Object.keys(patch) },
  });
  await notifyUsers(ctx.admin, [memberId], {
    workspaceId: id, eventType: "member.updated", title: "Your workspace role changed",
    body: "An admin updated your access. Reload the workspace to see current permissions.",
    dedupeKey: `member-updated:${id}:${memberId}:${Date.now()}`,
  });
  return jsonOk({ member: data });
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const { id, memberId } = await params;
  if (!isUuid(memberId)) return jsonError("Invalid member reference.", 400);
  const ctx = await requireWorkspace(id, "members.manage");
  if (ctx instanceof NextResponse) return ctx;
  const member = await loadMember(ctx, id, memberId);
  if (member instanceof NextResponse) return member;
  if (!canManageMember(ctx.membership.role, member.role)) {
    return jsonError("Your role cannot remove this member.", 403);
  }
  if (member.role === "owner" && (await ownerCount(ctx, id)) <= 1) {
    return jsonError("A workspace must always have at least one owner.", 409);
  }
  const { error } = await ctx.admin.from("workspace_members")
    .delete().eq("workspace_id", id).eq("user_id", memberId);
  if (error) return jsonError("Could not remove member.", 500);
  await logActivity(ctx.admin, {
    workspaceId: id, actorId: ctx.userId, eventType: "member.removed",
    summary: "Member removed from workspace", metadata: { user_id: memberId },
  });
  await notifyUsers(ctx.admin, [memberId], {
    workspaceId: id, eventType: "member.removed", title: "You were removed from a workspace",
    dedupeKey: `member-removed:${id}:${memberId}:${Date.now()}`,
  });
  return jsonOk({ removed: true });
}
