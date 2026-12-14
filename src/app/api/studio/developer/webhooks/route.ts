import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createWebhookEndpoint, DeveloperAdminError } from "@/lib/developer/admin";
import { isMigrationPendingError, jsonError, jsonOk, migrationPendingResponse, parseJsonBody, requireUser } from "@/lib/workspaces/access";
import { isUuid } from "@/lib/workspaces/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SELECT = "id, url, description, events, workspace_id, disabled_at, created_at, updated_at";

export async function GET() {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  let admin;
  try { admin = createAdminClient(); } catch { return jsonError("Developer service is not configured.", 503); }
  const { data, error } = await admin.from("webhook_endpoints").select(SELECT)
    .eq("user_id", session.userId).order("created_at", { ascending: false }).limit(100);
  if (error) return isMigrationPendingError(error) ? jsonError("Developer platform tables are not installed yet. Apply supabase/migrations/developer_platform_phase12.sql (after workspace_phase10.sql), then reload.", 503, { code: "DEVELOPER_MIGRATION_PENDING", migrationPending: true }) : jsonError("Could not load webhooks.", 500);
  return jsonOk({ webhooks: data ?? [] });
}

export async function POST(request: Request) {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const body = await parseJsonBody(request);
  if (!body || typeof body.url !== "string") return jsonError("url is required.", 400);
  const workspaceId = body.workspace_id === null || body.workspace_id === undefined ? null : String(body.workspace_id);
  if (workspaceId && !isUuid(workspaceId)) return jsonError("workspace_id must be a UUID or null.", 400);
  let admin;
  try { admin = createAdminClient(); } catch { return jsonError("Developer service is not configured.", 503); }
  try {
    const created = await createWebhookEndpoint(admin, {
      userId: session.userId, workspaceId, url: body.url,
      description: typeof body.description === "string" ? body.description : null,
      events: Array.isArray(body.events) ? body.events.map(String) : undefined,
    });
    return jsonOk({ webhook: created.endpoint, secret: created.secret, secret_shown_once: true }, 201);
  } catch (err) {
    if (err instanceof DeveloperAdminError) return jsonError(err.message, err.status);
    return jsonError("Could not create webhook endpoint.", 500);
  }
}
