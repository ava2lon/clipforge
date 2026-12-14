import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DeveloperAdminError, redeliverWebhookDelivery } from "@/lib/developer/admin";
import { jsonError, jsonOk, requireUser } from "@/lib/workspaces/access";
import { isUuid } from "@/lib/workspaces/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireUser();
  if (session instanceof NextResponse) return session;
  const { id } = await params;
  if (!isUuid(id)) return jsonError("A valid delivery id is required.", 400);
  let admin;
  try { admin = createAdminClient(); } catch { return jsonError("Developer service is not configured.", 503); }
  try {
    await redeliverWebhookDelivery(admin, id, session.userId);
    return jsonOk({ queued: true, delivery_id: id }, 202);
  } catch (err) {
    if (err instanceof DeveloperAdminError) return jsonError(err.message, err.status);
    return jsonError("Could not queue redelivery.", 500);
  }
}
