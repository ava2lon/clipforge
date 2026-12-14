import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isMigrationPendingError, jsonError, jsonOk, migrationPendingResponse, parseJsonBody, requireUser } from "@/lib/workspaces/access";
import { isUuid } from "@/lib/workspaces/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return jsonError("Notification service is not configured.", 503);
  }
  const { data, error } = await admin.from("notifications").select("*")
    .eq("user_id", session.userId).order("created_at", { ascending: false }).limit(50);
  if (error) return isMigrationPendingError(error) ? migrationPendingResponse() : jsonError("Could not load notifications.", 500);
  const unread = (data ?? []).filter((n: { is_read: boolean }) => !n.is_read).length;
  return jsonOk({ notifications: data ?? [], unread_count: unread });
}

export async function PATCH(request: Request) {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return jsonError("Notification service is not configured.", 503);
  }
  if (body.all === true) {
    const { error } = await admin.from("notifications").update({ is_read: true })
      .eq("user_id", session.userId).eq("is_read", false);
    if (error) return jsonError("Could not mark notifications read.", 500);
    return jsonOk({ updated: true });
  }
  if (!isUuid(body.id)) return jsonError("A valid notification id (or all:true) is required.", 400);
  const { error } = await admin.from("notifications").update({ is_read: body.is_read !== false })
    .eq("user_id", session.userId).eq("id", body.id);
  if (error) return jsonError("Could not update notification.", 500);
  return jsonOk({ updated: true });
}
