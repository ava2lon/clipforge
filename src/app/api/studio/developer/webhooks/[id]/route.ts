import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DeveloperAdminError, queueTestEvent, rotateWebhookSecret } from "@/lib/developer/admin";
import { jsonError, jsonOk, parseJsonBody, requireUser } from "@/lib/workspaces/access";
import { isUuid } from "@/lib/workspaces/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const { id } = await params;
  if (!isUuid(id)) return jsonError("A valid webhook id is required.", 400);
  let admin;
  try { admin = createAdminClient(); } catch { return jsonError("Developer service is not configured.", 503); }
  const { data, error } = await admin.from("webhook_endpoints")
    .update({ disabled_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", id).eq("user_id", session.userId).is("disabled_at", null).select("id").maybeSingle();
  if (error) return jsonError("Could not disable webhook.", 500);
  if (!data) return jsonError("Webhook endpoint not found.", 404);
  return jsonOk({ disabled: true, id });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const { id } = await params;
  if (!isUuid(id)) return jsonError("A valid webhook id is required.", 400);
  const body = await parseJsonBody(request).catch(() => null);
  const action = String(body?.action ?? "");
  let admin;
  try { admin = createAdminClient(); } catch { return jsonError("Developer service is not configured.", 503); }
  try {
    if (action === "rotate_secret") {
      const rotated = await rotateWebhookSecret(admin, id, session.userId);
      return jsonOk({ webhook: rotated.endpoint, secret: rotated.secret, secret_shown_once: true, previous_secret_valid_hours: 24 });
    }
    if (action === "test") {
      const queued = await queueTestEvent(admin, id, session.userId);
      return jsonOk({ queued: true, ...queued, note: "Delivery is asynchronous (cron worker tick)." }, 202);
    }
    return jsonError("action must be rotate_secret or test.", 400);
  } catch (err) {
    if (err instanceof DeveloperAdminError) return jsonError(err.message, err.status);
    return jsonError("Webhook action failed.", 500);
  }
}
