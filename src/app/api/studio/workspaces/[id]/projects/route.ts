import { NextResponse } from "next/server";
import { jsonError, jsonOk, projectAccessForUser, requireWorkspace, type ProjectRow } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Projects in this workspace that the caller may actually access. */
export async function GET(_request: Request, { params }: Ctx) {
  const { id } = await params;
  const ctx = await requireWorkspace(id, "projects.read");
  if (ctx instanceof NextResponse) return ctx;
  const { data: projects, error } = await ctx.admin.from("projects")
    .select("id, user_id, title, status, duration, client_id, access_restricted, created_at, updated_at")
    .eq("workspace_id", id).order("created_at", { ascending: false }).limit(200);
  if (error) return jsonError("Could not load workspace projects.", 500);
  const visible: Record<string, unknown>[] = [];
  for (const project of (projects ?? []) as unknown as ProjectRow[]) {
    const access = await projectAccessForUser(ctx.admin, project, ctx.userId);
    if (access) {
      visible.push({ ...(project as Record<string, unknown>), effective_role: access.effectiveRole, is_owner: access.isOwner });
    }
  }
  return jsonOk({ projects: visible });
}
