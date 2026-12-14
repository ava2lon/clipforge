import { NextResponse } from "next/server";
import { jsonError, jsonOk, requireWorkspace } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Internal member directory. External (client) accounts never see it. */
export async function GET(_request: Request, { params }: Ctx) {
  const { id } = await params;
  const ctx = await requireWorkspace(id, "members.read");
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.membership.is_external) return jsonError("Client accounts cannot view the member directory.", 403);
  const { data: members, error } = await ctx.admin
    .from("workspace_members")
    .select("id, user_id, role, is_external, client_id, created_at")
    .eq("workspace_id", id)
    .order("created_at", { ascending: true });
  if (error) return jsonError("Could not load members.", 500);
  const userIds = (members ?? []).map((m: { user_id: string }) => m.user_id);
  const { data: profiles } = userIds.length
    ? await ctx.admin.from("profiles").select("id, email").in("id", userIds)
    : { data: [] as { id: string; email: string }[] };
  const emailById = new Map((profiles ?? []).map((p: { id: string; email: string }) => [p.id, p.email]));
  return jsonOk({
    members: (members ?? []).map((m: Record<string, unknown>) => ({
      ...m,
      email: emailById.get(String(m.user_id)) ?? null,
    })),
  });
}
