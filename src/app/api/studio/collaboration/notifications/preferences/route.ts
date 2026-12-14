import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isMigrationPendingError, jsonError, jsonOk, migrationPendingResponse, parseJsonBody, requireUser } from "@/lib/workspaces/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_PREFS = { enabled: true, channels: { in_app: true }, event_prefs: {} };

export async function GET() {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return jsonError("Notification preferences are not configured.", 503);
  }
  const { data, error } = await admin.from("notification_preferences").select("*")
    .eq("user_id", session.userId).maybeSingle();
  if (error) return isMigrationPendingError(error) ? migrationPendingResponse() : jsonError("Could not load notification preferences.", 500);
  return jsonOk({ preferences: data ?? { user_id: session.userId, ...DEFAULT_PREFS } });
}

export async function PUT(request: Request) {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const body = await parseJsonBody(request);
  if (!body) return jsonError("Request body must be valid JSON.", 400);
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return jsonError("Notification preferences are not configured.", 503);
  }
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") return jsonError("enabled must be true or false.", 400);
    patch.enabled = body.enabled;
  }
  for (const key of ["channels", "event_prefs"] as const) {
    if (body[key] !== undefined) {
      if (!body[key] || typeof body[key] !== "object" || Array.isArray(body[key])) {
        return jsonError(`${key} must be an object.`, 400);
      }
      patch[key] = body[key];
    }
  }
  const { data, error } = await admin.from("notification_preferences")
    .upsert({ user_id: session.userId, ...patch }, { onConflict: "user_id" }).select("*").single();
  if (error || !data) return jsonError("Could not save notification preferences.", 500);
  return jsonOk({ preferences: data });
}
