import { NextResponse } from "next/server";
import { fetchProjectRow, jsonError, jsonOk, projectAccessForUser, requireWorkspace } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx) {
  const { id } = await params;
  const ctx = await requireWorkspace(id, "activity.read");
  if (ctx instanceof NextResponse) return ctx;
  const url = new URL(request.url);
  const projectFilter = url.searchParams.get("project_id");
  let query = ctx.admin.from("project_activity").select("*").eq("workspace_id", id)
    .order("created_at", { ascending: false }).limit(100);
  if (projectFilter) query = query.eq("project_id", projectFilter);
  const { data, error } = await query;
  if (error) return jsonError("Could not load activity.", 500);
  // External/client readers only see activity for projects they can access.
  const rows = (data ?? []) as Record<string, unknown>[];
  if (!ctx.membership.is_external) return jsonOk({ activity: rows });
  const cache = new Map<string, boolean>();
  const visible: Record<string, unknown>[] = [];
  for (const row of rows) {
    const pid = typeof row.project_id === "string" ? row.project_id : null;
    if (!pid) continue;
    if (!cache.has(pid)) {
      const project = await fetchProjectRow(ctx.admin, pid);
      cache.set(pid, project ? Boolean(await projectAccessForUser(ctx.admin, project, ctx.userId)) : false);
    }
    if (cache.get(pid)) visible.push(row);
  }
  return jsonOk({ activity: visible });
}
