import { NextResponse } from "next/server";
import { jsonError, jsonOk, requireWorkspace } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Workspace usage attribution over the existing per-user quota system.
 * Billing itself is unchanged and per-user; this endpoint only aggregates
 * which members' reservations were consumed by this workspace's projects.
 */
export async function GET(_request: Request, { params }: Ctx) {
  const { id } = await params;
  const ctx = await requireWorkspace(id, "usage.read");
  if (ctx instanceof NextResponse) return ctx;
  const { data: projects } = await ctx.admin.from("projects").select("id").eq("workspace_id", id).limit(500);
  const projectIds = (projects ?? []).map((p: { id: string }) => p.id);
  if (projectIds.length === 0) {
    return jsonOk({ project_count: 0, job_count: 0, billed_minutes: 0, reserved_minutes: 0, by_user: [] });
  }
  const { data: jobs } = await ctx.admin.from("jobs")
    .select("id, created_by").in("project_id", projectIds).limit(1000);
  const jobIds = (jobs ?? []).map((j: { id: string }) => j.id);
  const creatorByJob = new Map((jobs ?? []).map((j: { id: string; created_by: string | null }) => [j.id, j.created_by]));
  let billed = 0;
  let reserved = 0;
  const byUser = new Map<string, { user_id: string; jobs: number; billed_minutes: number; reserved_minutes: number }>();
  const ensure = (userId: string | null) => {
    const key = userId ?? "unattributed";
    if (!byUser.has(key)) byUser.set(key, { user_id: key, jobs: 0, billed_minutes: 0, reserved_minutes: 0 });
    return byUser.get(key)!;
  };
  for (const job of jobs ?? []) ensure(job.created_by).jobs += 1;
  if (jobIds.length) {
    const { data: reservations } = await ctx.admin.from("studio_usage_reservations")
      .select("job_id, reserved_minutes, billed_minutes, state").in("job_id", jobIds).limit(1000);
    for (const row of reservations ?? []) {
      const entry = ensure(creatorByJob.get(row.job_id) ?? null);
      entry.billed_minutes += Number(row.billed_minutes ?? 0);
      if (row.state === "RESERVED") entry.reserved_minutes += Number(row.reserved_minutes ?? 0);
      billed += Number(row.billed_minutes ?? 0);
      if (row.state === "RESERVED") reserved += Number(row.reserved_minutes ?? 0);
    }
  }
  return jsonOk({
    project_count: projectIds.length,
    job_count: jobIds.length,
    billed_minutes: billed,
    reserved_minutes: reserved,
    by_user: [...byUser.values()].sort((a, b) => b.billed_minutes - a.billed_minutes),
    note: "Attribution over existing per-user quota reservations; billing is unchanged.",
  });
}
