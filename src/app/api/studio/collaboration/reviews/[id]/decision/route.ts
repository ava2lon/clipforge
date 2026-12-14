import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  fetchProjectRow, jsonError, jsonOk, logActivity, notifyUsers, parseJsonBody,
  projectAccessForUser, requireUser,
} from "@/lib/workspaces/access";
import { isUuid, roleRank } from "@/lib/workspaces/roles";
import { emitDeveloperEventBestEffort } from "@/lib/developer/events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const DECISIONS = ["approved", "rejected", "changes_requested"] as const;

/**
 * Record a review decision. Approvals are recorded with `publishes: false`:
 * approving a deliverable never authorizes public publishing by itself.
 */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  if (!isUuid(id)) return jsonError("Invalid review reference.", 400);
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  const decision = body.decision;
  if (typeof decision !== "string" || !(DECISIONS as readonly string[]).includes(decision)) {
    return jsonError("decision must be approved, rejected, or changes_requested.", 400);
  }
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return jsonError("Workspace service is not configured.", 503);
  }
  const { data: review } = await admin.from("review_requests").select("*").eq("id", id).maybeSingle();
  if (!review) return jsonError("Review request not found.", 404);
  if (review.status !== "pending") return jsonError(`This review is already ${review.status}.`, 409);

  const project = await fetchProjectRow(admin, review.project_id);
  const access = project ? await projectAccessForUser(admin, project, session.userId) : null;
  const isAssignee = review.assignee_id === session.userId;
  const isWorkspaceAdmin = Boolean(access && roleRank(access.effectiveRole) >= roleRank("admin"));
  const isProjectOwner = Boolean(project && project.user_id === session.userId);
  if (!isAssignee && !isWorkspaceAdmin && !isProjectOwner) {
    return jsonError("Only the assigned reviewer, a workspace admin, or the project owner can decide this review.", 403);
  }
  if (isAssignee && access && roleRank(access.effectiveRole) < roleRank("reviewer") && !isWorkspaceAdmin && !isProjectOwner) {
    return jsonError("Your role cannot submit review decisions.", 403);
  }
  const note = typeof body.note === "string" ? body.note.slice(0, 2000) : null;
  const { data: updated, error } = await admin.from("review_requests").update({
    status: decision,
    decision_by: session.userId,
    decision_at: new Date().toISOString(),
    decision_note: note,
    updated_at: new Date().toISOString(),
  }).eq("id", id).select("*").single();
  if (error || !updated) return jsonError("Could not record the decision.", 500);
  await logActivity(admin, {
    workspaceId: review.workspace_id, projectId: review.project_id, actorId: session.userId,
    eventType: `review.${decision}`, summary: `Review ${decision}`,
    metadata: { review_id: id, note },
  });
  await notifyUsers(admin, [review.requested_by], {
    workspaceId: review.workspace_id, projectId: review.project_id, eventType: `review.${decision}`,
    title: `Review ${decision}`,
    body: note ?? undefined,
    dedupeKey: `review-decision:${id}:${decision}`,
  });
  await emitDeveloperEventBestEffort({
    userId: String(review.requested_by), workspaceId: review.workspace_id, type: "approval.completed",
    projectId: review.project_id, resourceType: "review_request", resourceId: id, status: decision,
    payload: { review_id: id, decision, deliverable_kind: review.deliverable_kind ?? null, version: review.version ?? null },
    dedupeKey: `approval.completed:${id}:${decision}`,
  });
  return jsonOk({ review: updated, publishes: false });
}
