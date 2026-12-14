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
  const since7d = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const { data, error } = await admin.from("developer_api_usage")
    .select("api_key_id, method, route, status, created_at")
    .eq("user_id", session.userId).gte("created_at", since7d)
    .order("created_at", { ascending: false }).limit(500);
  if (error) return isMigrationPendingError(error) ? jsonError("Developer platform tables are not installed yet. Apply supabase/migrations/developer_platform_phase12.sql (after workspace_phase10.sql), then reload.", 503, { code: "DEVELOPER_MIGRATION_PENDING", migrationPending: true }) : jsonError("Could not load usage.", 500);
  const rows = data ?? [];
  const byKey: Record<string, number> = {};
  const byStatus: Record<string, number> = {};
  for (const r of rows as any[]) {
    byKey[String(r.api_key_id)] = (byKey[String(r.api_key_id)] ?? 0) + 1;
    byStatus[String(r.status)] = (byStatus[String(r.status)] ?? 0) + 1;
  }
  return jsonOk({ requests_last_7d: rows.length, by_key: byKey, by_status: byStatus, recent: rows.slice(0, 25) });
}
