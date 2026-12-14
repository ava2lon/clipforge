import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createDeveloperKey, DeveloperAdminError } from "@/lib/developer/admin";
import { isMigrationPendingError, jsonError, jsonOk, migrationPendingResponse, parseJsonBody, requireUser } from "@/lib/workspaces/access";
import { isUuid } from "@/lib/workspaces/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Session-authenticated key management (never via API key). */
export async function GET() {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  let admin;
  try { admin = createAdminClient(); } catch { return jsonError("Developer service is not configured.", 503); }
  const { data, error } = await admin.from("developer_api_keys")
    .select("id, name, key_prefix, scopes, workspace_id, expires_at, revoked_at, last_used_at, created_at")
    .eq("user_id", session.userId).order("created_at", { ascending: false }).limit(100);
  if (error) return isMigrationPendingError(error) ? jsonError("Developer platform tables are not installed yet. Apply supabase/migrations/developer_platform_phase12.sql (after workspace_phase10.sql), then reload.", 503, { code: "DEVELOPER_MIGRATION_PENDING", migrationPending: true }) : jsonError("Could not load API keys.", 500);
  return jsonOk({ keys: data ?? [] });
}

export async function POST(request: Request) {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  if (typeof body.name !== "string" || !body.name.trim()) return jsonError("name is required.", 400);
  const workspaceId = body.workspace_id === null || body.workspace_id === undefined ? null : String(body.workspace_id);
  if (workspaceId && !isUuid(workspaceId)) return jsonError("workspace_id must be a UUID or null.", 400);
  const scopes = Array.isArray(body.scopes) ? body.scopes.map(String) : undefined;
  const expiresAt = typeof body.expires_at === "string" && body.expires_at ? body.expires_at : null;
  if (expiresAt && Number.isNaN(Date.parse(expiresAt))) return jsonError("expires_at must be an ISO timestamp.", 400);
  let admin;
  try { admin = createAdminClient(); } catch { return jsonError("Developer service is not configured.", 503); }
  try {
    const created = await createDeveloperKey(admin, { userId: session.userId, workspaceId, name: body.name, scopes, expiresAt });
    return jsonOk({ key: created.key, secret: created.secret, secret_shown_once: true }, 201);
  } catch (err) {
    if (err instanceof DeveloperAdminError) {
      return jsonError(err.message, err.status);
    }
    return jsonError("Could not create API key.", 500);
  }
}
