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

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function loadProjectAccess(projectId: unknown) {
  if (!isUuid(projectId)) return null;
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return null;
  }
  const project = await fetchProjectRow(admin, projectId);
  return { admin, project };
}

export async function GET(request: Request) {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const projectId = new URL(request.url).searchParams.get("project_id");
  const loaded = await loadProjectAccess(projectId);
  if (!loaded?.project) return jsonError("Project not found.", 404);
  const { admin, project } = loaded;
  const access = await projectAccessForUser(admin, project, session.userId);
  if (!access) return jsonError("You do not have access to this project.", 403);
  const { data, error } = await admin.from("studio_comments")
    .select("*").eq("project_id", project.id).order("created_at", { ascending: true }).limit(200);
  if (error) return isMigrationPendingError(error) ? migrationPendingResponse() : jsonError("Could not load comments.", 500);
  return jsonOk({ comments: data ?? [] });
}

export async function POST(request: Request) {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  const loaded = await loadProjectAccess(body.project_id);
  if (!loaded?.project) return jsonError("Project not found.", 404);
  const { admin, project } = loaded;
  const access = await projectAccessForUser(admin, project, session.userId);
  if (!access) return jsonError("You do not have access to this project.", 403);
  if (roleRank(access.effectiveRole) < roleRank("reviewer")) {
    return jsonError("Viewers cannot comment. Ask an editor or reviewer role.", 403);
  }
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!text || text.length > 2000) return jsonError("Comment must be 1-2000 characters.", 400);
  const timestamp = body.timestamp_seconds === undefined || body.timestamp_seconds === null
    ? null
    : Number(body.timestamp_seconds);
  if (timestamp !== null && (!Number.isFinite(timestamp) || timestamp < 0)) {
    return jsonError("timestamp_seconds must be a non-negative number.", 400);
  }
  const clipName = typeof body.clip_name === "string" && body.clip_name.length <= 120 ? body.clip_name : null;
  const jobId = isUuid(body.job_id) ? body.job_id : null;
  const { data, error } = await admin.from("studio_comments").insert({
    workspace_id: project.workspace_id,
    project_id: project.id,
    job_id: jobId,
    clip_name: clipName,
    timestamp_seconds: timestamp,
    author_id: session.userId,
    body: text,
  }).select("*").single();
  if (error || !data) {
    return isMigrationPendingError(error) ? migrationPendingResponse() : jsonError("Could not post comment.", 500);
  }
  await logActivity(admin, {
    workspaceId: project.workspace_id, projectId: project.id, actorId: session.userId,
    eventType: "comment.created", summary: "Comment added",
    metadata: { comment_id: data.id, clip_name: clipName, timestamp_seconds: timestamp },
  });
  const { data: collaborators } = await admin.from("project_collaborators")
    .select("user_id").eq("project_id", project.id);
  const recipients = [project.user_id, ...((collaborators ?? []).map((c: { user_id: string }) => c.user_id))]
    .filter((id) => id !== session.userId);
  await notifyUsers(admin, recipients, {
    workspaceId: project.workspace_id, projectId: project.id, eventType: "comment.created",
    title: "New comment on a project you follow",
    body: text.slice(0, 140),
    dedupeKey: `comment:${data.id}`,
  });
  return jsonOk({ comment: data }, 201);
}
