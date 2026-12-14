import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isMigrationPendingError, jsonError, jsonOk, migrationPendingResponse, requireUser } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  let admin;
  try { admin = createAdminClient(); } catch { return jsonError("Developer service is not configured.", 503); }
  const { data, error } = await admin.from("webhook_deliveries")
    .select("id, endpoint_id, event_id, event_type, status, attempts, next_attempt_at, last_status_code, last_error, created_at, updated_at")
    .eq("user_id", session.userId).order("created_at", { ascending: false }).limit(50);
  if (error) return isMigrationPendingError(error) ? jsonError("Developer platform tables are not installed yet. Apply supabase/migrations/developer_platform_phase12.sql (after workspace_phase10.sql), then reload.", 503, { code: "DEVELOPER_MIGRATION_PENDING", migrationPending: true }) : jsonError("Could not load deliveries.", 500);
  return jsonOk({ deliveries: data ?? [] });
}
