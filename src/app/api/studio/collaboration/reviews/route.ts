import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  fetchProjectRow,
  isMigrationPendingError,
  jsonError,
  jsonOk,
  logActivity,
  migrationPendingResponse,
  notifyUsers,
  parseJsonBody,
  projectAccessForUser,
  requireUser,
} from "@/lib/workspaces/access";
import { isUuid, roleRank } from "@/lib/workspaces/roles";
import { emitDeveloperEventBestEffort } from "@/lib/developer/events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KINDS = ["clip", "edit", "export", "publish_prep"] as const;

export async function GET() {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return jsonError("Workspace service is not configured.", 503);
  }
  const { data: mine, error } = await admin.from("review_requests").select("*")
    .or(`assignee_id.eq.${session.userId},requested_by.eq.${session.userId}`)
    .order("created_at", { ascending: false }).limit(100);
  if (error) return isMigrationPendingError(error) ? migrationPendingResponse() : jsonError("Could not load review requests.", 500);
  const { data: ownedProjects } = await admin.from("projects").select("id").eq("user_id", session.userId);
  const ownedIds = (ownedProjects ?? []).map((p: { id: string }) => p.id);
  let owned: Record<string, unknown>[] = [];
  if (ownedIds.length) {
    const { data } = await admin.from("review_requests").select("*")
      .in("project_id", ownedIds).order("created_at", { ascending: false }).limit(100);
    owned = data ?? [];
  }
  const byId = new Map<string, Record<string, unknown>>();
  for (const row of [...(mine ?? []), ...owned]) byId.set(String(row.id), row);
  return jsonOk({ reviews: [...byId.values()] });
}

export async function POST(request: Request) {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  if (!isUuid(body.project_id)) return jsonError("A valid project_id is required.", 400);
  const kind = typeof body.deliverable_kind === "string" && (KINDS as readonly string[]).includes(body.deliverable_kind)
    ? body.deliverable_kind : "clip";
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return jsonError("Workspace service is not configured.", 503);
  }
  const project = await fetchProjectRow(admin, body.project_id);
  if (!project) return jsonError("Project not found.", 404);
  const access = await projectAccessForUser(admin, project, session.userId);
  if (!access) return jsonError("You do not have access to this project.", 403);
  if (roleRank(access.effectiveRole) < roleRank("editor")) {
    return jsonError("Only editors can submit work for review.", 403);
  }
  const assigneeId = isUuid(body.assignee_id) ? body.assignee_id : null;
  if (assigneeId && project.workspace_id) {
    const { data: member } = await admin.from("workspace_members").select("user_id")
      .eq("workspace_id", project.workspace_id).eq("user_id", assigneeId).maybeSingle();
    if (!member) return jsonError("The assignee is not a member of this workspace.", 404);
  }
  const clipName = typeof body.clip_name === "string" && body.clip_name.length <= 120 ? body.clip_name : null;
  const deliverableRef = typeof body.deliverable_ref === "string" && body.deliverable_ref.length <= 200 ? body.deliverable_ref : null;
  const { data: previous } = await admin.from("review_requests").select("version")
    .eq("project_id", project.id).eq("deliverable_kind", kind)
    .order("version", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await admin.from("review_requests").insert({
    workspace_id: project.workspace_id,
    project_id: project.id,
    job_id: isUuid(body.job_id) ? body.job_id : null,
    clip_name: clipName,
    deliverable_kind: kind,
    deliverable_ref: deliverableRef,
    version: (previous?.version ?? 0) + 1,
    requested_by: session.userId,
    assignee_id: assigneeId,
  }).select("*").single();
  if (error || !data) {
    if (error?.code === "23505") return jsonError("A pending review already exists for this deliverable.", 409);
    return isMigrationPendingError(error) ? migrationPendingResponse() : jsonError("Could not create review request.", 500);
  }
  await logActivity(admin, {
    workspaceId: project.workspace_id, projectId: project.id, actorId: session.userId,
    eventType: "review.requested", summary: "Deliverable submitted for review",
    metadata: { review_id: data.id, deliverable_kind: kind, version: data.version },
  });
  if (assigneeId) {
    await notifyUsers(admin, [assigneeId], {
      workspaceId: project.workspace_id, projectId: project.id, eventType: "review.requested",
      title: "A deliverable is waiting for your review",
      dedupeKey: `review:${data.id}`,
    });
  }
  await emitDeveloperEventBestEffort({
    userId: session.userId, workspaceId: project.workspace_id, type: "approval.required",
    projectId: project.id, resourceType: "review_request", resourceId: String(data.id), status: "pending",
    payload: { review_id: String(data.id), deliverable_kind: kind, version: data.version, assignee_id: assigneeId },
    dedupeKey: `approval.required:${data.id}`,
  });
  return jsonOk({ review: data }, 201);
}
